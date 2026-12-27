// Dialog „Diagramm aus Text“ (Mermaid- oder PlantUML-Schreibweise) mit Live-Vorschau
import { T } from './i18n.js';
import { h, toast, modal, debounce, confirmDialog } from './util.js';
import { renderSvgDocument } from './render.js';
import { app } from './core.js';
import { placeElements } from './ui.js';
import { EXAMPLES, readDiagram } from './diagram-parse.js';
import { KIND_EXAMPLES } from './diagram-kinds.js';
import { PLANTUML_EXAMPLE } from './plantuml-parse.js';

/* ================================================================== */
/* Dialog                                                              */
/* ================================================================== */

app.on('openDiagramText', () => {
  if (app.viewOnly) return;
  let known = EXAMPLES.flow; // zuletzt eingesetztes Beispiel: Eigener Text weicht nur nach Rückfrage
  const ta = h('textarea', { rows: 16, class: 'mono', spellcheck: false }, EXAMPLES.flow);
  const preview = h('div', { class: 'diagram-preview' });
  const err = h('div', { class: 'form-error hidden', role: 'alert' });
  const skipped = h('div', { class: 'diagram-notes hidden', role: 'status' });
  let els = [];
  // Übersprungenes mit Zeilennummern, damit niemand ein unvollständiges Diagramm für vollständig hält
  const tell = (notes) => {
    skipped.classList.toggle('hidden', !notes.length);
    skipped.replaceChildren(...(notes.length ? [h('b', {}, T('Nicht übernommen:')), h('ul', {}, notes.map((n) => h('li', {}, `${n.text} (${n.lines.length === 1 ? T`Zeile ${n.lines[0]}` : T`Zeilen ${n.lines.join(', ')}`}${n.more ? ' …' : ''})`)))] : []));
  };
  const update = () => {
    try {
      const read = readDiagram(ta.value);
      els = read.els;
      tell(read.notes);
      preview.innerHTML = renderSvgDocument(els, { padding: 30 }).svg;
      err.classList.add('hidden');
    } catch (e) {
      els = [];
      tell([]);
      preview.innerHTML = '';
      err.textContent = e.message;
      err.classList.remove('hidden');
    }
  };
  ta.addEventListener('input', debounce(update, 250));
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      document.execCommand('insertText', false, '  ');
    }
  });
  const form = h('form', { class: 'form', onsubmit: (e) => {
    e.preventDefault();
    update();
    if (!els.length) return;
    if (app.viewOnly) return toast(T('Das Bearbeiten ist gerade gesperrt. Deine Eingabe bleibt im Dialog stehen.'), 6000);
    const placed = placeElements(els.map((x) => (x.type === 'shape' ? { ...x, author: app.user.name || '' } : x)), { select: true });
    if (!placed) return;
    toast(T`Diagramm mit ${placed.filter((x) => x.type !== 'connector').length} Elementen eingefügt`);
    m.close();
  } },
  h('p', { class: 'muted' }, T('Beschreibe ein Fluss-, Sequenz-, Zustands-, Klassen- oder ER-Diagramm in Textform (Mermaid-Schreibweise). In PlantUML-Schreibweise, beginnend mit @startuml, gehen Sequenz-, Klassen-, Aktivitäts-, Zustands-, Komponenten- und Use-Case-Diagramme. Daraus entstehen normale Formen und Verbindungen, die du danach frei bearbeiten kannst.')),
  h('div', { class: 'row wrap' }, [[T('Beispiel: Flussdiagramm'), EXAMPLES.flow], [T('Beispiel: Sequenzdiagramm'), EXAMPLES.seq], [T('Beispiel: Zustände'), KIND_EXAMPLES.state], [T('Beispiel: Klassen'), KIND_EXAMPLES.class], [T('Beispiel: Datenmodell'), KIND_EXAMPLES.er], [T('Beispiel: PlantUML'), PLANTUML_EXAMPLE]].map(([label, text]) =>
    h('button', { type: 'button', class: 'btn small', onclick: async () => {
      if (ta.value.trim() && ta.value !== known && !(await confirmDialog(T('Text ersetzen?'), T('Das Beispiel ersetzt den Text, den du eingegeben hast.'), T('Ersetzen')))) return;
      ta.value = known = text;
      update();
    } }, label))),
  h('div', { class: 'diagram-split' }, ta, preview),
  err, skipped,
  h('details', { class: 'md-help' }, h('summary', {}, T('Kurzreferenz')), h('pre', {},
    T('flowchart TD | LR | BT | RL\n  A[Rechteck]  B(abgerundet)  C{Entscheidung}  D((Kreis))\n  E([Start/Ende])  F[(Datenbank)]  G[[Unterprozess]]  H{{Sechseck}}\n  A --> B   A --- B   A -.-> B   A ==> B   A -->|Text| B   A -- Text --> B\n  A & B --> C      subgraph Titel … end\n\nsequenceDiagram\n  participant A as Name   actor B\n  A->>B: Nachricht   A-->>B: Antwort   A->>A: an sich selbst\n  Note over A,B: Notiz   autonumber\n  alt … else … end   loop … end   opt … end')),
    h('pre', {}, T('stateDiagram-v2\n  [*] --> A   A --> B : Text   B --> [*]\n  state "Name" as A   state A { … }   state x <<choice>>   <<fork>>   <<join>>\n  note right of A : Notiz   direction LR\n\nclassDiagram\n  class A {\n    +Typ attribut\n    +methode()\n  }\n  <<interface>> A   A : +attribut\n  A <|-- B   A *-- B   A o-- B   A --> B   A ..> B   A ..|> B   A "1" --> "*" B : Text\n  namespace N { class C }   note for A "Notiz"\n\nerDiagram\n  A ||--o{ B : Text   || genau eins   o| null oder eins   |{ eins bis viele   o{ null bis viele\n  A { int id PK   string name }')),
    h('pre', {}, T('@startuml … @enduml (PlantUML, ein fester Teil davon)\n  Sequenz: participant, actor, database … as K   A -> B : Text   A --> B   alt … else … end   note over A, B : Text   == Abschnitt ==\n  Klassen: class A { … }   interface, enum, abstract   A <|-- B   A "1" *-- "n" B : Text   package P { … }\n  Aktivität: start   :Schritt;   if (x?) then (ja) … else (nein) … endif   while (x?) … endwhile   repeat … repeat while (x?)   fork … fork again … end fork   switch … case (a) … endswitch   partition P { … }   stop\n  Zustände: [*] --> A   state "Name" as A { … }   <<choice>>   <<fork>>   A : Text\n  Komponenten und Use Cases: [Teil] as T   (Fall)   :Person:   () Schnittstelle   node, database, cloud, package X { … }\nNicht ausgeführt wird, was mit ! beginnt (!include, !define). Es wird nichts aus dem Internet geladen.'))),
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Einfügen'))));
  const m = modal(T('Diagramm aus Text'), form, { wide: true });
  update();
});
