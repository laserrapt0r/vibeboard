// Inhalte von Dokumenten für Wege, auf denen ein Element dieses Board verlässt: Einfügen in ein anderes Board, JSON-Datei, eigene Vorlage. Der
// Browser kennt sonst nur Titel und Vorschau. Kopien auf demselben Board brauchen das nicht: Dort nimmt der Server den Inhalt der Vorlage (docRef).
import { T } from './i18n.js';
import { api, toast } from './util.js';

const REF = /^([\w-]{1,64})\/([\w-]{1,64})$/;
const AT_ONCE = 4;
const source = (el) => (el.type === 'doc' && !el.body ? REF.exec(el.docRef || '') : null);

/** Gibt es Dokumente, deren Inhalt auf einem anderen Board liegt? */
export const foreignDocs = (els, boardId) => els.some((el) => source(el) && source(el)[1] !== boardId);

const tell = (lost) => toast(lost === 1 ? T('Der Inhalt eines Dokuments ließ sich nicht laden. Es fehlt deshalb.') : T`Der Inhalt von ${lost} Dokumenten ließ sich nicht laden. Sie fehlen deshalb.`, 7000);

/** Elemente mit den Inhalten ihrer Dokumente. Was sich nicht holen lässt, fehlt danach. here: Board, dessen Dokumente so bleiben. onLost(Anzahl): meldet es selbst */
export async function bringDocs(els, here = null, onLost = tell) {
  const out = [...els];
  const jobs = els.map((el, i) => ({ i, ref: source(el) })).filter((x) => x.ref && x.ref[1] !== here);
  let lost = 0;
  const work = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      // gone: Beim Ausschneiden ist das Original schon gelöscht
      const { docRef, docRev, ...rest } = els[job.i];
      try {
        const { text, runs } = await api(`/api/boards/${job.ref[1]}/docs/${job.ref[2]}?gone=1`, { quiet: true });
        out[job.i] = { ...rest, body: { text, runs } };
      } catch {
        out[job.i] = null;
        lost++;
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  if (lost) onLost(lost);
  return out.filter(Boolean);
}
