'use strict';
// Prüft den BPMN-Export (public/js/bpmn-export.js), das Lesen von PlantUML (public/js/plantuml-parse.js), die Wireframe-Formen und die
// Farbschemata für Frames (public/js/frame-styles.js) ohne Browser. Aufruf: npm run test:diagrams [Zieldatei für eine BPMN-Probe]
const assert = require('assert');
const fs = require('fs');
require('./dom-stub');
const { parse, all } = require('./xml-read');

(async () => {
  const { buildBpmn } = await import('../public/js/bpmn-export.js');
  const { readDiagram, textToElements } = await import('../public/js/diagram-parse.js');
  const { PLANTUML_EXAMPLE } = await import('../public/js/plantuml-parse.js');
  const { FRAME_STYLES, styleFrame } = await import('../public/js/frame-styles.js');
  const { renderSvgDocument, renderElement, labelInk, SHAPES, shapeDecor, shapeGeom, shapeTextBox, SHAPE_DEFAULTS } = await import('../public/js/render.js');
  const { contrastText, contrastRatio, luminance, inkOn } = await import('../public/js/util.js');
  const { SHAPE_PACKS } = await import('../public/js/shape-catalog.js');
  const { DIAGRAM_TEMPLATES } = await import('../public/js/templates-diagrams.js');
  const quick = (what, ms, fn) => {
    const from = performance.now();
    let r;
    try {
      r = fn();
    } catch (e) {
      r = e;
    }
    const took = performance.now() - from;
    assert.ok(took < ms, `${what}: ${Math.round(took)} ms`);
    return r;
  };
  const fails = (fn, re) => assert.throws(fn, (e) => re.test(e.message) || assert.fail(e.message));

  /* ================= BPMN ================= */
  let z = 0;
  const shape = (id, kind, x, y, w, h, text = '', o = {}) => ({ id, type: 'shape', shape: kind, x, y, w, h, text, z: ++z, ...o });
  const conn = (id, a, b, o = {}) => ({ id, type: 'connector', from: { id: a }, to: { id: b }, routing: 'elbow', z: ++z, ...o });
  // Jede Kennung einmal, jeder Verweis hat ein Ziel, zu jedem Diagrammteil gibt es ein Element
  const check = (r) => {
    const root = parse(r.xml), ids = new Map();
    assert.strictEqual(root.name, 'definitions');
    const walk = (n) => {
      if (n.attrs?.id) {
        assert.ok(/^[A-Za-z_][\w-]*$/.test(n.attrs.id) && !ids.has(n.attrs.id), 'Kennung ' + n.attrs.id);
        ids.set(n.attrs.id, n);
      }
      n.kids.forEach(walk);
    };
    walk(root);
    const refs = (n) => {
      for (const k of ['sourceRef', 'targetRef', 'processRef', 'attachedToRef', 'dataObjectRef', 'bpmnElement']) if (n.attrs?.[k]) assert.ok(ids.has(n.attrs[k]), `${k} → ${n.attrs[k]}`);
      if (['incoming', 'outgoing', 'flowNodeRef', 'sourceRef', 'targetRef'].includes(n.name)) assert.ok(ids.has(n.text), `${n.name} → ${n.text}`);
      n.kids.forEach(refs);
    };
    refs(root);
    for (const e of all(root, 'bpmndi:BPMNEdge')) assert.ok(e.kids.filter((k) => k.name === 'di:waypoint').length >= 2, 'mindestens zwei Punkte');
    for (const b of all(root, 'dc:Bounds')) for (const v of Object.values(b.attrs)) assert.ok(Number.isFinite(Number(v)));
    return { root, ids, named: (name) => [...ids.values()].filter((n) => n.attrs.name === name), notes: Object.fromEntries(r.notes.map((n) => [n.text, n.n])) };
  };

  const evil = 'Prüfen & <b>"fertig"</b>\nZeile 2\u0007 \u0000';
  const model = [
    { id: 'f', type: 'frame', x: -500, y: -300, w: 2000, h: 1000, title: 'Rahmen' },
    shape('p1', 'pool', -400, -200, 1200, 400, 'Kunde'), shape('l1', 'lane', -340, -200, 1140, 200, 'Bestellung'), shape('l2', 'lane', -340, 0, 1140, 200, 'Lager'),
    shape('l3', 'lane', 200, 0, 600, 200, 'Innen'), shape('p2', 'pool', -400, 300, 1200, 200, 'Bank'), shape('p3', 'pool', -400, 600, 1200, 100, 'Leer'),
    shape('s', 'eventmsg', -300, -130, 56, 56, 'Los'), shape('t', 'taskuser', -200, -150, 190, 110, evil), shape('g', 'gatewayx', 50, -130, 72, 72, 'Gut?'),
    shape('t2', 'roundrect', 220, 40, 190, 110, 'Packen'), shape('b', 'intertimer', 380, 122, 56, 56, 'Zu spät'), shape('e', 'eventend', 600, 60, 56, 56, 'Ende'),
    shape('d', 'dataobject', 450, -190, 72, 92, 'Beleg'), shape('n', 'annotleft', 600, -190, 150, 60, 'Hinweis'), shape('bt', 'taskservice', 0, 340, 190, 110, 'Zahlen'),
    shape('sub', 'bpmnsub', 300, 340, 200, 120, 'Mahnen'), shape('x1', 'endtimer', 700, 360, 56, 56, 'Komisch'),
    { id: 'st', type: 'sticky', x: 0, y: 0, w: 10, h: 10, text: 'GEHEIM' },
    conn('c1', 's', 't'), conn('c2', 't', 'g'), conn('c3', 'g', 't2', { label: 'ja' }), conn('c4', 't2', 'e', { routing: 'curve' }), conn('c5', 'b', 'e'),
    conn('c6', 't', 'bt', { dash: true, label: 'Zahlung' }), conn('c7', 'd', 't2'), conn('c8', 't', 'd'), conn('c9', 'n', 'g', { arrowEnd: false }),
    conn('c10', 'bt', 'sub', { arrowEnd: 'none', arrowStart: 'arrow' }), conn('c11', 'e', 't'), conn('c12', 't', 'st'), conn('c13', 'g', 'd'), conn('c14', 'p3', 'bt'), conn('c15', 'bt', 'p2'),
  ];
  const bpmn = buildBpmn(model, 'Bestellung');
  const c = check(bpmn);
  if (process.argv[2]) fs.writeFileSync(process.argv[2], bpmn.xml);
  assert.ok(!/GEHEIM|"p1"|"t2"/.test(bpmn.xml), 'weder fremde Inhalte noch Kennungen des Boards');
  const [task] = c.named('Prüfen &amp; &lt;b&gt;&quot;fertig&quot;&lt;/b&gt;&#10;Zeile 2 ');
  assert.strictEqual(task?.name, 'userTask', 'maskierter Name mit Umbruch, ohne Steuerzeichen');
  assert.deepStrictEqual(all(c.root, 'participant').map((p) => [p.attrs.name, !!p.attrs.processRef]).sort(), [['Bank', true], ['Kunde', true], ['Leer', false]]);
  const lane = (name) => c.named(name)[0];
  assert.strictEqual(lane('Innen').name, 'lane');
  assert.ok(all(lane('Lager'), 'childLaneSet').length === 1 && all(lane('Innen'), 'flowNodeRef').length === 3 && all(lane('Lager'), 'flowNodeRef').length === 3, 'Lane in Lane, jedes Element nur in der innersten, Randereignis bei seiner Aufgabe');
  assert.strictEqual(c.named('Zu spät')[0].name, 'boundaryEvent');
  assert.strictEqual(c.ids.get(c.named('Zu spät')[0].attrs.attachedToRef).attrs.name, 'Packen');
  assert.ok(all(c.named('Los')[0], 'messageEventDefinition').length === 1 && c.named('Komisch')[0].kids.length === 0);
  assert.strictEqual(all(c.root, 'messageFlow').length, 2, 'Nachrichten zwischen Pools, auch vom leeren');
  assert.ok(all(c.named('Packen')[0], 'dataInputAssociation').length === 1 && all(task, 'dataOutputAssociation').length === 1);
  const back = all(c.root, 'sequenceFlow').find((q) => c.ids.get(q.attrs.sourceRef).attrs.name === 'Mahnen');
  assert.strictEqual(c.ids.get(back.attrs.targetRef).attrs.name, 'Zahlen', 'Pfeil am Anfang dreht die Richtung');
  assert.deepStrictEqual(Object.values(c.notes).sort(), [1, 1, 1, 3], JSON.stringify(c.notes));
  // Ohne Pool: ein Prozess, Lanes auch ohne Pool, Rahmen um andere Formen ist keine Aufgabe
  const flat = check(buildBpmn([shape('r', 'roundrect', 0, 0, 900, 500, 'Bereich'), shape('l', 'lane', 20, 20, 860, 300, 'Team'), shape('a', 'roundrect', 100, 100, 190, 110, 'A'), shape('b1', 'taskscript', 400, 100, 190, 110, 'B', { rotation: 30, link: 'https://example.org' }), conn('k', 'a', 'b1')], ''));
  assert.ok(!all(flat.root, 'collaboration').length && all(flat.root, 'process').length === 1 && !flat.named('Bereich').length && all(flat.root, 'sequenceFlow').length === 1);
  assert.ok(flat.notes['Links an Formen'] === 1 && !flat.root.kids.some((k) => JSON.stringify(k).includes('example.org')));
  assert.strictEqual(all(flat.root, 'bpmndi:BPMNPlane')[0].attrs.bpmnElement, all(flat.root, 'process')[0].attrs.id);
  // Neben einem Pool: eigener Teilnehmer ohne gezeichneten Rahmen
  const side = check(buildBpmn([shape('p', 'pool', 0, 0, 500, 200, 'P'), shape('a', 'roundrect', 0, 400, 190, 110, 'A'), conn('k', 'a', 'p')], 'Board'));
  assert.ok(side.ids.has('Participant_outside') && all(side.root, 'messageFlow').length === 1 && all(side.root, 'bpmndi:BPMNShape').length === 2);
  assert.strictEqual(buildBpmn([{ id: 'q', type: 'sticky', x: 0, y: 0, w: 1, h: 1 }], '').count, 0);
  const incident = DIAGRAM_TEMPLATES.find((t) => t.id === 'bpmn-incident').build();
  const inc = check(buildBpmn(incident, 'Störung'));
  assert.ok(all(inc.root, 'lane').length === 3 && all(inc.root, 'sequenceFlow').length === 12 && all(inc.root, 'lane').every((l) => all(l, 'flowNodeRef').length > 0), 'die eingebaute Vorlage kommt vollständig heraus');
  // Viele und tief geschachtelte Lanes
  const deep = [shape('p', 'pool', 0, 0, 9000, 9000)];
  for (let i = 0; i < 2000; i++) deep.push(shape('l' + i, 'lane', i, i, 9000 - 2 * i, 9000 - 2 * i));
  for (let i = 0; i < 2900; i++) deep.push(shape('t' + i, i % 2 ? 'roundrect' : 'event', 4400 + (i % 50), 4400 + (i % 40), 20 + (i % 9), 20));
  for (let i = 1; i < 2900; i++) deep.push(conn('c' + i, 't' + (i - 1), 't' + i));
  const big = quick('BPMN mit 4900 Formen', 8000, () => buildBpmn(deep, 'x'));
  assert.ok(big.xml.length < 2e7);
  assert.strictEqual(check(big).notes['Zu tief verschachtelte Lanes (eine Ebene höher eingeordnet)'], 1992);
  fails(() => buildBpmn(Array.from({ length: 5001 }, (_, i) => shape('v' + i, 'event', i, 0, 9, 9)), ''), /Zu viele/);

  /* ================= PlantUML ================= */
  const puml = (body) => readDiagram(`@startuml\n${body}\n@enduml`);
  const nodes = (els) => els.filter((e) => e.type === 'shape' && !e.dash);
  const lines = (els) => els.filter((e) => e.type === 'connector');
  const texts = (els) => nodes(els).map((e) => e.text);
  const link = (els, a, b) => lines(els).find((l) => els.find((e) => e.id === l.from.id)?.text.startsWith(a) && els.find((e) => e.id === l.to.id)?.text.startsWith(b));
  const said = (r) => Object.fromEntries(r.notes.map((n) => [n.text, n.lines.join(',')]));

  const seq = readDiagram(PLANTUML_EXAMPLE);
  assert.ok(!seq.notes.length && texts(seq.els).includes('Web-App') && seq.els.some((e) => e.type === 'text' && e.text === 'Bestand prüfen') && seq.els.some((e) => e.text === 'alt genug auf Lager'));
  const more = puml('skinparam monochrome true\nautonumber\nparticipant "Lange\\nZeile" as A\nA -> order : <b>eins</b>\norder --> A ++ : zwei\nA <- order : drei\nA ->x B\n== Teil 2 ==\nnote left : links\nnote over A\n mehrere\n Zeilen\nend note\n[-> A : außen\n!include http://example.org/x.puml\n...später...\nactivate A');
  assert.deepStrictEqual(said(more), { 'Angaben zum Aussehen': '2', Aktivierungen: '6,18', 'Nicht unterstützt': '15', 'Vorverarbeitung (!include, !define …) wird nicht ausgeführt': '16', 'Rahmen, Abstände und Seitenwechsel': '17' });
  assert.ok(more.els.some((e) => e.text === '1. eins') && more.els.some((e) => e.text === '4.  ✕') && more.els.some((e) => e.text === 'mehrere\nZeilen') && texts(more.els).includes('Lange\nZeile') && texts(more.els).includes('order'));

  const cls = puml('abstract class Fahrzeug {\n  +kennzeichen : String\n  {static} stop()\n  --\n}\ninterface Lenkbar\nclass "Mein Auto" as Auto<T> extends Fahrzeug implements Lenkbar\nenum Farbe {\n  start\n  stop\n}\nAuto "1" *-- "4" Rad : hat\nRad ..> Farbe\nKunde ||--o{ Auftrag\nAuto : +hupen()\npackage "Extern" {\n  class Fremd\n}\nnote right of Rad : rund\nFahrzeug <|-left- Fahrrad\nhide empty members');
  assert.deepStrictEqual(said(cls), { 'Angaben zum Aussehen': '22' });
  assert.ok(texts(cls.els).some((t) => t.includes('«abstract»\nFahrzeug\n--\n+kennzeichen : String\n--\nstop()')), texts(cls.els).join('|'));
  assert.ok(texts(cls.els).some((t) => t.startsWith('Mein Auto') && t.includes('+hupen()')) && texts(cls.els).some((t) => t.includes('Farbe\n--\nstart\nstop')));
  assert.strictEqual(lines(cls.els).filter((l) => l.arrowStart === 'triangle').length, 3);
  assert.ok(lines(cls.els).some((l) => l.arrowStart === 'diamondFilled' && l.label === 'hat (1 : 4)') && lines(cls.els).some((l) => l.arrowStart === 'bar' && l.arrowEnd === 'crow'));
  assert.ok(cls.els.some((e) => e.dash && e.text === 'Extern'), 'Paket als Rahmen');

  const st = puml('[*] --> Neu\nNeu -> Arbeit : zuweisen\nstate "In Arbeit" as Arbeit {\n  [*] --> Analyse\n  Analyse : prüft\\nalles\n}\nstate wahl <<choice>>\nArbeit --> wahl\nwahl --> [*]\nA <-- B\nstate X [[http://x]]');
  assert.ok(texts(st.els).includes('Neu') && st.els.some((e) => e.dash && e.text === 'In Arbeit') && nodes(st.els).some((e) => e.shape === 'final') && texts(st.els).includes('prüft\nalles') && link(st.els, 'B', 'A'));
  assert.deepStrictEqual(said(st), { 'Nicht unterstützt': '12' });

  const act = puml('start\n:Lesen;\nif (gültig?) then (ja)\n  :Mehrere\n  Zeilen;\nelseif (alt?) then (vielleicht)\n  :Archiv;\nelse (nein)\n  stop\nendif\nwhile (noch was?) is (ja)\n  :Arbeiten;\nendwhile (fertig)\nrepeat\n  :Versuch;\nrepeat while (nochmal?) is (ja) not (nein)\nfork\n  :A;\nfork again\n  :B;\nend fork\nsplit\n :C;\nsplit again\n :D;\nend split\n|Bahn|\npartition "Schluss" {\n  :Ende;\n}\nstop');
  assert.deepStrictEqual(said(act), { 'Schwimmbahnen (der Inhalt bleibt)': '28' });
  assert.ok(link(act.els, 'gültig?', 'Mehrere\nZeilen')?.label === 'ja' && link(act.els, 'gültig?', 'alt?') && link(act.els, 'alt?', 'Archiv')?.label === 'vielleicht');
  assert.ok(link(act.els, 'Arbeiten', 'noch was?') && link(act.els, 'noch was?', 'Versuch')?.label === 'fertig' && link(act.els, 'nochmal?', 'Versuch')?.label === 'ja');
  assert.strictEqual(nodes(act.els).filter((e) => e.shape === 'forkbar').length, 2);
  assert.ok(link(act.els, 'C', 'Ende') && link(act.els, 'D', 'Ende') && act.els.some((e) => e.dash && e.text === 'Schluss'));

  // Zweige ohne nächsten Schritt, Pfeiltext, nebenläufige Bereiche und Überschriften im Klassenrumpf werden genannt
  assert.deepStrictEqual(said(puml('start\n:a;\nif (x?) then (ja)\n:b;\nelse (nein)\nendif')), { 'Zweige ohne nächsten Schritt': '6' });
  assert.deepStrictEqual(said(puml('start\nif (x?) then (ja)\n:b;\nelse (nein)\ndetach\nendif\n:c;\nstop\n-> weg;')), { 'Zweige ohne nächsten Schritt': '5', 'Pfeiltext ohne Pfeil': '10' });
  assert.ok(!puml('start\n:a;').notes.length && link(puml(':a;\n-> eins;\n-> zwei;\n:b;').els, 'a', 'b')?.label === 'eins\nzwei');
  assert.deepStrictEqual(said(puml('state A {\n[*] --> B\n--\n[*] --> C\n||\n[*] --> D\n}')), { 'Grenzen nebenläufiger Bereiche (der Inhalt bleibt)': '4,6' });
  assert.deepStrictEqual(said(puml('class A {\n+x\n--\n-- Titel --\n== Zwei ==\n..\n+y()\n}')), { 'Überschriften im Klassenrumpf': '5,6' });

  const comp = puml('left to right direction\nactor Kundin as K\nrectangle Shop {\n  (Bestellen) as B\n  usecase "Zahlen" as Z\n  database DB\n}\npackage Leer {\n}\nK --> B : nutzt\nB ..> Z\n[API] - DB\nK --> Shop\n:Alte Rolle: --> (Bestellen)\n() "REST" --> [API]\nfoo bar');
  assert.deepStrictEqual(said(comp), { 'Nicht unterstützt': '17', 'Verbindungen an einem Rahmen': '14' });
  assert.ok(link(comp.els, 'Kundin', 'Bestellen')?.label === 'nutzt' && link(comp.els, 'Alte Rolle', 'Bestellen') && link(comp.els, '«interface»\nREST', 'API') && link(comp.els, 'API', 'DB')?.arrowEnd === 'none');
  assert.deepStrictEqual([...new Set(nodes(comp.els).map((e) => e.shape))].sort(), ['actor', 'component', 'cylinder', 'ellipse', 'package']);

  for (const [t, re] of [['class A {\n+x', /Zeile 2: Nicht abgeschlossen/], ['start\nif (a) then (b)\n:x;', /Zeile 3/], ['start\nendif', /Zeile 3: /], ['start\nwhile x', /Zeile 3: Bedingung/], ['A -> B\nend', /Zeile 3/], ['A -> B\nalt x', /„end“/], ["/' offen\nA -> B", /Zeile 2: Der Kommentar/], ['', /kein Diagramm/], ['(*) --> "x"', /neuen Schreibweise/], ['note over A\nx', /Zeile 2/]]) fails(() => puml(t), re);
  fails(() => readDiagram('@startmindmap\n* a\n@endmindmap'), /Zeile 1: „@startmindmap“/);
  fails(() => readDiagram('irgendwas'), /@startuml/);
  {
    // Verbindung zu einer Gruppe: Sie endet am Rahmen, ein eigener Kasten entsteht nicht. Die Gruppe darf auch erst später folgen.
    const flow = (text) => {
      const els = textToElements('flowchart TD\n' + text), name = (e) => els.find((x) => x.id === e.id)?.text;
      return { els, at: (label) => els.find((e) => e.text === label), boxes: els.filter((e) => e.type === 'shape').map((e) => e.text).sort().join(), edges: els.filter((e) => e.type === 'connector').map((e) => `${name(e.from)}>${name(e.to)}`).sort().join() };
    };
    for (const text of ['subgraph S[Server]\nA-->B\nend\nS-->C', 'S-->C\nsubgraph S[Server]\nA-->B\nend']) {
      const f = flow(text);
      assert.deepStrictEqual([f.boxes, f.edges], ['A,B,C,Server', 'A>B,Server>C']);
      assert.ok(f.at('C').y > f.at('Server').y + f.at('Server').h, 'das Ziel liegt unter dem Rahmen');
    }
    assert.strictEqual(flow('subgraph Eins\nA\nend\nsubgraph Zwei\nB\nend\nEins-->Zwei').edges, 'Eins>Zwei', 'Titel als Kennung, Gruppe zu Gruppe');
    assert.strictEqual(flow('subgraph S[Server]\nA-->B\nend\nS-->A').edges, 'A>B,Server>A', 'zum eigenen Inhalt');
    // Ein Knoten bleibt: eigene Beschriftung, in der gleichnamigen Gruppe, Gruppe ohne Inhalt
    assert.strictEqual(flow('subgraph S[Server]\nA\nend\nS[Kasten]-->C').boxes, 'A,C,Kasten,Server');
    assert.strictEqual(flow('subgraph Web\nWeb-->DB\nend').boxes, 'DB,Web,Web');
    assert.strictEqual(flow('subgraph S[Leer]\nend\nS-->C').edges, 'S>C');

    const said = (text) => textToElements('sequenceDiagram\n' + text).filter((e) => e.type === 'text').map((e) => e.text).join('|');
    assert.strictEqual(said('autonumber\nA->>B: x\nB->>A: y'), '1. x|2. y');
    assert.strictEqual(said('autonumber 10 5\nA->>B: x\nB->>A: y'), '10. x|15. y');
    assert.strictEqual(said('A->>B: v\nautonumber 3\nA->>B: x\nautonumber off\nB->>A: y\nautonumber\nB->>A: z'), 'v|3. x|y|4. z');
    fails(() => textToElements('sequenceDiagram\nautonumber zehn\nA->>B: x'), /Unverständlich: „autonumber zehn/);
  }
  assert.ok(textToElements('flowchart TD\nA-->B').length === 3 && !readDiagram('stateDiagram-v2\n[*] --> A').notes.length, 'Mermaid bleibt, wie es war');
  // Feindliche Eingaben: Fehler oder Ergebnis, aber schnell
  const rows = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('\n');
  const pad = (c1, n = 990) => c1.repeat(n);
  const nasty = {
    Leerzeichen: rows(190, () => `A${pad(' ')}B`), Klammern: rows(190, () => pad('(')), Eckig: rows(190, () => pad('[')), Striche: rows(190, () => `A ${pad('-')}`), Anführung: rows(190, () => pad('"')),
    Sterne: rows(190, () => `A -> B : ${pad('*', 900)}`), Kleiner: rows(190, () => `A -> B : ${pad('<b', 450)}`), Punkte: rows(190, () => `class ${pad('a.', 450)}`), Note: rows(190, () => `note left of ${pad(' ', 900)}`),
    'Eine Zeile': pad('x', 199000), Split: 'start\n:a;\n' + rows(38, () => 'split') + '\n' + rows(9000, () => 'split again'), Kette: 'start\n' + rows(39, () => 'split\nsplit again\nend split'),
    Pfeiltext: 'start\n' + rows(12000, (i) => `-> t${i};`), Knoten: rows(9000, (i) => `[a${i}] --> [b${i}]`), Gruppen: rows(9000, (i) => `package p${i} {`), Zustand: rows(9000, (i) => `state s${i} {`), Kreis: 'class A\n' + rows(900, (i) => `K${i % 300} --> K${(i * 7) % 300}`),
    Tief: rows(9000, () => 'alt x'), Schritte: rows(15000, () => 'A -> B : x'), Bunt: rows(9000, () => `if (${pad('(', 4)}`), Stil: 'skinparam x {\n' + rows(9000, () => '{'), Fälle: 'switch (a)\n' + rows(9000, (i) => `case (${i})`),
  };
  // Viele offene Enden ohne eigene Knoten: Weiterreichen darf nicht je Zeile alle kosten
  const open = 'start\nswitch (a)\n' + rows(999, (i) => `case (${i})`) + '\nendswitch\n';
  Object.assign(nasty, {
    'Offene Enden': open + rows(36000, () => '->y;'), 'Enden, Bahnen': open + rows(18000, () => '->y;\n|a|'), 'Enden, split': open + 'split\n' + rows(15000, () => 'split again'), 'Enden, Schachtel': open + rows(9000, () => '->y;\nsplit\nend split'),
    'Leere Fälle': 'start\n' + rows(38, () => 'switch (a)\n' + rows(300, (i) => `case (${i})`)), 'Leere Schleifen': 'start\n' + rows(9000, () => 'while (a)\nendwhile'), Repeat: rows(39, () => 'repeat') + '\n' + rows(9000, () => ':x;'),
    Erben: 'class A extends ' + 'B,'.repeat(480) + '\n' + rows(190, () => 'class A extends ' + 'B,'.repeat(480)), Kanten: rows(18000, () => 'A --> B').replace('A', 'class A\nA'), Zustandskanten: rows(18000, () => '[*] --> B'), Teile: rows(18000, () => '[A] --> [B]'),
  });
  for (const [name, body] of Object.entries(nasty)) quick(name, 4000, () => puml(body));
  assert.ok(quick('Kette', 1000, () => puml(nasty.Kette)).els, 'verschachteltes split verdoppelt nichts');
  assert.match(quick('zu lang', 200, () => puml(pad('x', 200001))).message, /zu lang/);
  // Vorschau: kein eigener Text wird zu Markup
  const shown = renderSvgDocument(puml('A -> B : <script>alert(1)</script>\nparticipant "<img src=x onerror=1>" as C').els).svg;
  assert.ok(!/<script|<img/.test(shown));

  /* ================= Wireframe ================= */
  const wire = SHAPE_PACKS.find((p) => p.id === 'wireframe').keys;
  assert.ok(wire.length >= 20 && wire.every((k) => SHAPES.some(([s]) => s === k)));
  assert.ok(require('../lib/settings').cleanShapePacks(['wireframe', 'quatsch']).join() === 'wireframe', 'abschaltbar, auch auf dem Server');
  for (const k of wire) {
    for (const f of [0.05, 0.5, 1, 6]) {
      const w = SHAPE_DEFAULTS[k]?.w * f || 200 * f, h = SHAPE_DEFAULTS[k]?.h * f || 140 * f;
      const d = shapeDecor(k, 0, 0, w, h, { fill: '#fff', stroke: '#000', sw: 2 });
      assert.ok(!/NaN|undefined|Infinity/.test(shapeGeom(k, 0, 0, w, h) + d.before + d.after), k);
      const b = shapeTextBox(k, 0, 0, w, h);
      assert.ok(b.w > 0 && b.h > 0, `Textbereich ${k}`);
    }
  }

  /* ================= Farbschemata ================= */
  const ratio = (a, b) => contrastRatio(luminance(a), luminance(b));
  const frame = { id: 'F', type: 'frame', x: 0, y: 0, w: 1000, h: 1000, fill: '#ffffff', title: 'F' };
  const box = (id, type, x, o) => ({ id, type, x, y: 100, w: 100, h: 100, text: 'Wort zwei', z: ++z, ...o });
  const inner = [
    box('n1', 'sticky', 0, { fill: '#fff9b1' }), box('n2', 'sticky', 100, { fill: '#fff9b1', textColor: '#ff0000' }), box('n3', 'sticky', 200, { fill: '#123456' }), box('w', 'shape', 300, { fill: '#ffffff', stroke: '#1a1a1a', strokeWidth: 2 }),
    box('o', 'shape', 400, { fill: 'transparent', stroke: '#1a1a1a', textColor: '#1a1a1a', runs: [{ s: 0, e: 4, c: '#777777' }, { s: 5, e: 9, b: true }] }), box('no', 'shape', 500, { fill: '#a6ccf5', stroke: 'none', strokeWidth: 0, opacity: 0.4 }),
    box('t', 'text', 600, { color: '#1a1a1a' }), box('th', 'text', 700, { color: '#1a1a1a', fill: '#ffcee0' }), box('lk', 'sticky', 800, { fill: '#ff9d48', locked: true }), box('on', 'text', 320, { y: 120, w: 40, h: 20, color: '#1a1a1a' }),
    box('ev', 'shape', 0, { y: 400, shape: 'event', fill: '#ffffff', stroke: '#1a1a1a' }), box('ck', 'shape', 200, { y: 400, shape: 'wfcheck', fill: '#ffffff', stroke: '#1a1a1a' }), box('bk', 'shape', 400, { y: 400, shape: 'forkbar', fill: '#1a1a1a', stroke: '#1a1a1a' }),
    { id: 'c', type: 'connector', from: { id: 'n1' }, to: { id: 'w' }, stroke: '#1a1a1a', label: 'x', z: ++z }, { id: 'pen', type: 'pen', x: 0, y: 600, w: 10, h: 10, points: [[0, 0], [9, 9]], stroke: '#1a1a1a', z: ++z },
    box('card', 'card', 0, { y: 700, color: '#4262ff', title: 'K' }), box('tab', 'table', 200, { y: 700, rows: 1, cols: 1, cells: [['a']] }), box('sub', 'frame', 500, { y: 700, fill: '#ffffff' }),
  ];
  const locked = (e) => !!e.locked;
  const use = (f, els, id) => {
    const out = new Map(styleFrame(f, els, id, locked).map((e) => [e.id, e]));
    return [out.get(f.id) || f, els.map((e) => out.get(e.id) || e), out];
  };
  for (const s of FRAME_STYLES) {
    assert.ok(ratio(s.ink, s.ground) >= 4.5 && ratio(s.ink, s.surface) >= 4.5 && ratio(s.line, s.ground) >= 4.5, s.id);
    assert.ok(s.accents.length === 6 && s.accents.every((a) => ratio(a, contrastText(a)) >= 4.5 && ratio(a, inkOn(a)) >= 4.5), s.id);
    const [f, els, out] = use(frame, inner, s.id), g = Object.fromEntries(els.map((e) => [e.id, e]));
    assert.strictEqual(f.fill, s.ground);
    assert.ok(!['lk', 'card', 'tab'].some((id) => out.has(id)), 'Gesperrtes, Karten und Tabellen bleiben');
    assert.ok(g.n1.fill === g.n2.fill && g.n1.fill !== g.n3.fill && !g.n2.textColor && g.w.fill === s.surface && g.sub.fill === s.surface && g.bk.fill === s.ink);
    assert.ok(g.o.fill === 'transparent' && g.no.stroke === 'none' && ratio(g.o.textColor, s.ground) >= 4.5 && ratio(g.t.color, s.ground) >= 4.5 && ratio(g.th.color, g.th.fill) >= 4.5 && ratio(g.on.color, s.surface) >= 4.5);
    assert.ok(ratio(g.ev.textColor, s.ground) >= 4.5 && ratio(g.ck.textColor, s.ground) >= 4.5, 'Beschriftung neben der Fläche richtet sich nach dem Frame');
    assert.ok((g.o.runs || []).every((r) => !r.c || ratio(r.c, s.ground) >= 4.5) && g.o.runs.some((r) => r.b));
    for (const k of ['c', 'pen', 'w', 'ev']) assert.ok(ratio(g[k].stroke, s.ground) >= 3, k);
    for (const e of out.values()) {
      const before = e.id === 'F' ? frame : inner.find((x) => x.id === e.id);
      for (const k of new Set([...Object.keys(before), ...Object.keys(e)])) if (!['fill', 'stroke', 'color', 'textColor', 'runs'].includes(k)) assert.deepStrictEqual(e[k], before[k], k);
    }
    assert.strictEqual(use(f, els, s.id)[2].size, 0, s.id + ': ein zweites Mal ändert nichts');
    // Wechsel über ein anderes Schema führt zum selben Ergebnis
    for (const via of FRAME_STYLES) {
      const [f2, els2] = use(frame, inner, via.id), [, els3] = use(f2, els2, s.id);
      assert.deepStrictEqual(els3.map((e) => [e.id, e.fill]), els.map((e) => [e.id, e.fill]), `${via.id} → ${s.id}`);
    }
  }
  // Linienbeschriftung in einer dunklen Fläche, im hellen und im dunklen Design und auf einem Board mit eigener Farbe
  const lined = [box('big', 'shape', 50, { w: 800, h: 400, fill: '#a6ccf5', stroke: '#1a1a1a' }), box('la', 'shape', 100, { h: 60, fill: '#ffffff' }), box('lb', 'shape', 500, { h: 60, fill: '#ffffff' }),
    { id: 'l', type: 'connector', from: { id: 'la', side: 'right' }, to: { id: 'lb', side: 'left' }, routing: 'straight', stroke: '#1a1a1a', label: 'ja', z: ++z }];
  const labelOf = (el, get, bg) => {
    const m = /class="conn-label"><rect[^>]* fill="(#\w+)".*?<text[^>]* fill="(#\w+)"/.exec(renderElement(el, { get, labelBg: bg, ink: (e, c1) => c1 }));
    return ratio(m[1], m[2]);
  };
  for (const s of FRAME_STYLES) {
    const [f, els] = use(frame, lined, s.id), get = (id) => (id === 'F' ? f : els.find((e) => e.id === id)), l = get('l');
    assert.ok(ratio(l.stroke, get('big').fill) >= 3, s.id);
    for (const bg of ['#ffffff', '#2a2b31', get('big').fill]) assert.ok(labelOf(l, get, bg) >= 3, `${s.id} auf ${bg}`);
    for (const bg of ['#ffffff', '#2a2b31']) assert.ok(labelOf({ ...l, stroke: s.line }, get, bg) >= 3, `${s.id} auf ${bg}`);
  }
  assert.ok(labelInk('#e8590c', '#ffffff') === '#e8590c' && labelInk('red', '#ffffff') === 'red' && labelInk('#ffffff', '#ffffff') === '#1a1a1a' && labelInk('#1a1a1a', '#2a2b31') === '#ffffff', 'Lesbares bleibt, wie es ist');

  // Auf Flächen, die kein Schema färbt, zählt deren Farbe. Automatische Farben rechnet das Board selbst um, darum dort festes Schwarz.
  const over = [['tb', 'table', { rows: 1, cols: 1, cells: [['a']] }, '#ffffff'], ['cd', 'card', {}, '#ffffff'], ['fi', 'file', {}, '#ffffff'], ['li', 'link', {}, '#ffffff'], ['co', 'code', {}, '#1e2030'], ['im', 'image', {}, null]].flatMap(([id, type, o, bg], i) => [
    [box(id, type, 0, { ...o, y: i * 150, w: 400, h: 140 })], [box(id + 't', 'text', 50, { y: i * 150 + 20, h: 30, color: '#1a1a1a' }), bg], [{ id: id + 'c', type: 'connector', from: { x: 20, y: i * 150 + 10 }, to: { x: 300, y: i * 150 + 100 }, stroke: '#1a1a1a', z: ++z }, bg]]);
  for (const s of FRAME_STYLES) {
    const out = use(frame, over.map(([e]) => e), s.id)[1];
    over.forEach(([, bg], i) => {
      const c1 = out[i].type === 'text' ? out[i].color : out[i].stroke;
      if (bg) assert.ok(ratio(c1, bg) >= (out[i].type === 'text' ? 4.5 : 3), `${s.id} ${out[i].id}: ${c1}`);
      if (bg === null) assert.strictEqual(c1, s.id === 'night' ? '#000000' : '#1a1a1a', 'über Bildern bleibt die Farbe dunkel');
    });
    if (s.id === 'night') assert.ok(out.every((e) => e.type !== 'text' || !['fit', 'lit'].includes(e.id) || e.color !== '#1a1a1a'));
  }
  const marker = { id: 'mk', type: 'pen', x: 0, y: 0, w: 100, h: 10, points: [[0, 0], [90, 9]], stroke: '#f5d128', opacity: 0.45, z: ++z };
  assert.ok(FRAME_STYLES.every((s) => !styleFrame(frame, [marker], s.id).some((e) => e.id === 'mk')), 'Marker behalten ihre Farbe');
  assert.deepStrictEqual(styleFrame(frame, inner, 'gibtsnicht'), []);
  const crowd = Array.from({ length: 3000 }, (_, i) => box('m' + i, i % 3 ? 'shape' : 'sticky', i % 900, { fill: `#${(i * 5000 + 4096).toString(16).padStart(6, '0').slice(-6)}` }));
  quick('3000 Elemente umfärben', 4000, () => styleFrame(frame, crowd, 'night'));
  console.log('BPMN, PlantUML, Wireframe und Farbschemata in Ordnung');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
