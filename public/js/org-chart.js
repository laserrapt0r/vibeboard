// Dialog „Organigramm“: Personen und Rollen als eingerückter Text oder aus einer CSV-Datei, mit Vorschau. Gerechnet wird in org-parse.js.
import { T } from './i18n.js';
import { h, toast, modal, debounce, confirmDialog } from './util.js';
import { renderSvgDocument } from './render.js';
import { app } from './core.js';
import { placeElements } from './ui.js';
import { decodeText } from './csv.js';
import { orgElements, csvToOutline, parseOutline, MAX_TEXT } from './org-parse.js';

const MAX_FILE = 1024 * 1024;

app.on('openOrgChart', () => {
  if (app.viewOnly) return;
  const example = T('Name – Geschäftsführung\n  Name – Leitung Entwicklung\n    Name – Entwicklung\n    Name – Test\n  Name – Leitung Vertrieb\n    Name – Kundenbetreuung');
  const ta = h('textarea', { rows: 16, class: 'mono', spellcheck: false, 'aria-label': T('Personen und Rollen') }, example);
  // Das Beispiel und eine unveränderte Datei darf die nächste Datei ersetzen, eigener Text nur nach Rückfrage
  let known = example;
  const preview = h('div', { class: 'diagram-preview' });
  const err = h('div', { class: 'form-error hidden', role: 'alert' });
  const hint = h('p', { class: 'muted small', role: 'status' });
  let nameless = 0; // Zeilen der gelesenen Datei ohne Namen
  let els = [];
  const fail = (message) => {
    err.textContent = message;
    err.classList.toggle('hidden', !message);
  };
  const update = () => {
    els = [];
    preview.innerHTML = '';
    try {
      els = orgElements(ta.value);
      if (els.length) preview.innerHTML = renderSvgDocument(els, { padding: 30 }).svg;
      const short = parseOutline(ta.value).filter((p) => p.short).length;
      hint.textContent = [
        nameless === 1 ? T('1 Zeile der Datei hat keinen Namen und fehlt.') : nameless ? T`${nameless} Zeilen der Datei haben keinen Namen und fehlen.` : '',
        short === 1 ? T`Bei 1 Person ist der Name oder die Rolle länger als ${MAX_TEXT} Zeichen und wird gekürzt.` : short ? T`Bei ${short} Personen ist der Name oder die Rolle länger als ${MAX_TEXT} Zeichen und wird gekürzt.` : '',
      ].filter(Boolean).join(' ');
      fail('');
    } catch (e) {
      fail(e.message);
    }
  };
  ta.addEventListener('input', debounce(update, 250));
  const file = h('input', { type: 'file', accept: '.csv,.txt,text/csv', class: 'hidden', onchange: async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    if (f.size > MAX_FILE) return fail(T('Die Datei ist zu groß (höchstens 1 MB).'));
    try {
      let left = 0;
      const text = csvToOutline(decodeText(new Uint8Array(await f.arrayBuffer())), (n) => (left = n));
      if (ta.value.trim() && ta.value !== known && !(await confirmDialog(T('Text ersetzen?'), T('Die Datei ersetzt den Text, den du eingegeben hast.'), T('Ersetzen')))) return;
      ta.value = known = text;
      nameless = left;
    } catch (e) {
      return fail(e.message);
    }
    update();
  } });
  const form = h('form', { class: 'form org-chart', onsubmit: (e) => {
    e.preventDefault();
    update();
    if (!els.length) return;
    if (app.viewOnly) return toast(T('Das Bearbeiten ist gerade gesperrt. Deine Eingabe bleibt im Dialog stehen.'), 6000);
    if (!placeElements(els.map((x) => (x.type === 'shape' ? { ...x, author: app.user.name || '' } : x)), { select: true })) return;
    toast(T('Organigramm eingefügt. Tab legt eine Person darunter an, Ziehen auf eine andere Person hängt um.'), 5000);
    m.close();
  } },
  h('p', { class: 'muted' }, T('Eine Person je Zeile: „Name – Rolle“. Wer an jemanden berichtet, steht darunter und ist mit zwei Leerzeichen weiter eingerückt. Das Ergebnis ordnet sich von selbst und lässt sich wie eine Mindmap umbauen und einklappen.')),
  h('div', { class: 'row wrap' }, h('button', { type: 'button', class: 'btn small', onclick: () => file.click() }, T('Aus CSV-Datei …')), file,
    h('span', { class: 'muted small' }, T('Spalten: Name, Rolle, Vorgesetzte; bei gleichen Namen dazu ID'))),
  h('div', { class: 'diagram-split' }, ta, preview),
  hint, err,
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Einfügen'))));
  const m = modal(T('Organigramm'), form, { wide: true });
  update();
});
