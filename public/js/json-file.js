// JSON-Datei eines Boards: Sie enthält die Elemente, nicht alles, was dazugehört. Was fehlt, steht nach dem Export und nach dem Import dabei.
import { T } from './i18n.js';
import { h, modal, attachmentsOf } from './util.js';

const lines = {
  docs: (n) => (n === 1 ? T('1 Dokument: Sein Inhalt ließ sich nicht laden') : T`${n} Dokumente: Ihr Inhalt ließ sich nicht laden`),
  files: (n) => (n === 1 ? T('Inhalt von 1 Dateianhang') : T`Inhalt von ${n} Dateianhängen`),
  attachments: (n) => (n === 1 ? T('1 Bild oder Sprachnachricht in Kommentaren') : T`${n} Bilder oder Sprachnachrichten in Kommentaren`),
  speakerNotes: (n) => (n === 1 ? T('Sprechernotizen zu 1 Frame') : T`Sprechernotizen zu ${n} Frames`),
  notesUnknown: () => T('Sprechernotizen (ihre Zahl ließ sich gerade nicht abrufen)'),
  boardNotes: () => T('Notizen zum Board'),
  startView: () => T('Startansicht'),
  comments: (n) => (n === 1 ? T('1 Kommentar') : T`${n} Kommentare`),
  images: (n) => (n === 1 ? T('1 Bild, das die Prüfung nicht bestanden hat') : T`${n} Bilder, die die Prüfung nicht bestanden haben`),
  invalid: (n) => (n === 1 ? T('1 ungültiges Element oder eines mit doppelter Kennung') : T`${n} ungültige Elemente oder solche mit doppelter Kennung`),
  tooLarge: (n) => (n === 1 ? T('1 Element mit zu langem Text, zu vielen Punkten oder einer Lage weit außerhalb') : T`${n} Elemente mit zu langem Text, zu vielen Punkten oder einer Lage weit außerhalb`),
  config: (n) => (n === 1 ? T('1 Kartenfeld, eine Ebene oder ein Label: ungültig, gekürzt oder über der Höchstzahl') : T`${n} Kartenfelder, Ebenen oder Labels: ungültig, gekürzt oder über der Höchstzahl`),
};

/** Was eine Datei mit diesen Elementen nicht enthält */
export const gapsOf = (elements) => ({
  files: elements.reduce((n, e) => n + (e.type === 'file' && e.fileId ? 1 : attachmentsOf(e).length), 0),
  attachments: elements.reduce((n, e) => n + (e.type === 'comment' && Array.isArray(e.thread) ? e.thread.reduce((m, x) => m + (x.images?.length || 0) + (x.voice ? 1 : 0), 0) : 0), 0),
});

/** Herkunft einer Datei, damit Links auf Elemente nach dem Import dorthin zeigen, wo sie liegen. Die Kennung des Boards steht nur darin, wenn ein
 *  solcher Link sie ohnehin nennt: Bei einem Board mit Link-Freigabe ist sie der Zugang. Leer: Es gibt keinen. */
export const sourceOf = (data, boardId) => (JSON.stringify(data).includes(`/board/${boardId}#el=`) ? boardId : '');

/** Zahlen je Art → vollständige Zeilen, ohne die leeren */
export const gapLines = (gaps) => Object.keys(lines).filter((k) => gaps[k]).map((k) => lines[k](gaps[k]));

/** Zeigt die Lücken und wartet, bis der Dialog zu ist. Ohne Lücken geschieht nichts; liefert, ob es welche gab. */
export async function showGaps(title, intro, gaps) {
  const list = gapLines(gaps);
  if (!list.length) return false;
  await new Promise((done) => {
    const m = modal(title, h('div', { class: 'form import-notes' }, h('p', {}, intro), h('ul', {}, list.map((x) => h('li', {}, x))),
      h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn primary', onclick: () => m.close() }, T('Schließen')))), { onClose: done });
  });
  return true;
}
