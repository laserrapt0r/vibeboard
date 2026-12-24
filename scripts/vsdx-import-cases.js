'use strict';
// Prüft den Visio-Import (public/js/vsdx-import.js) und den XML-Leser (public/js/xml-tree.js), aufgerufen von scripts/test-vsdx.js
const assert = require('assert');
const { sample, shape, cells, geo, poly, RECT } = require('./vsdx-samples');
const XmlTree = require('../public/js/xml-tree.js');
const { sanitizeElement } = require('../lib/sanitize');

module.exports = async function cases() {
  const { parseVsdx, LIMITS, BY_NAME } = await import('../public/js/vsdx-import.js');
  const { buildVsdx, outlineOf } = await import('../public/js/vsdx-export.js');
  const { writeZip, readZip } = await import('../public/js/zip.js');
  const { SHAPES, safeEl, renderElement } = await import('../public/js/render.js');
  const near = (a, b, m, d = 0.6) => assert.ok(Math.abs(a - b) <= d, `${m}: ${a} statt ${b}`);
  const box = (el, want, m, d) => ['x', 'y', 'w', 'h'].forEach((k, i) => near(el[k], want[i], `${m}, ${k}`, d));
  const load = async (parts) => parseVsdx(await (await writeZip(parts)).arrayBuffer());
  const read = (def) => load(sample(def));
  const by = (r, text) => r.elements.find((e) => e.text === text || e.label === text || e.title === text);
  const said = (r, part) => r.notes.find((n) => n.text.includes(part))?.n;
  // Was der Import liefert, übernimmt der Server unverändert
  const accepted = (r) => {
    for (const e of r.elements) {
      assert.deepStrictEqual(sanitizeElement(structuredClone(e)), e, 'der Server übernimmt das Element unverändert');
      if (e.type !== 'connector') assert.ok(!/NaN|undefined/.test(renderElement(safeEl(e))), 'lässt sich zeichnen');
    }
    return r;
  };

  assert.deepStrictEqual([...BY_NAME.values()].filter((k) => !SHAPES.some(([s]) => s === k)), [], 'nur Formen, die es gibt');

  /* ---- XML ---- */
  const x = XmlTree.parse('\ufeff<?xml version="1.0"?><!-- <a> --><D:a xmlns:D="DAV:" b=\'1 &amp; "2"\' r:id="7">eins<D:c/>&#x41;&#66;<![CDATA[<z>&]]></D:a>');
  assert.deepStrictEqual([x.name, x.attrs.get('b'), x.attrs.get('id'), x.kids[0], x.kids[1].name, XmlTree.textOf(x)], ['a', '1 & "2"', '7', 'eins', 'c', 'einsAB<z>&']);
  assert.strictEqual(XmlTree.textOf(XmlTree.parse('<a>x&#0;&#xD800;&#xFFFF;y</a>')), 'xy');
  const bad = ['', ' ', 'x', '<a>', '<a></b>', '</a>', '<a/><b/>', '<a b/>', '<a b=1/>', '<a b="1/>', '<a', '<a b="1"c="2"/>', '<a>&x;</a>', '<a>&</a>', '<a>&amp</a>', '<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>', '<!DOCTYPE a SYSTEM "http://127.0.0.1/"><a/>',
    '<a><!-- </a>', '<a><![CDATA[</a>', '<a>'.repeat(200) + '</a>'.repeat(200), '<a>' + '<b/>'.repeat(300000) + '</a>', `<a ${Array.from({ length: 300 }, (_, i) => `a${i}="1"`).join(' ')}/>`];
  for (const s of bad) assert.throws(() => XmlTree.parse(s), /^Error: XML/, s.slice(0, 60));
  const started = Date.now();
  for (const s of ['<a>' + '&'.repeat(2e6), '<a>' + '<!--'.repeat(5e5), '<a ' + ' '.repeat(2e6), '<a ' + 'b '.repeat(1e6), '<' + 'a'.repeat(2e6), '<a b="' + "'".repeat(2e6), '<a>' + '&#'.repeat(1e6), '<a>' + '<![CDATA['.repeat(3e5)]) assert.throws(() => XmlTree.parse(s));
  assert.ok(Date.now() - started < 10000, 'Aufwand wächst nur mit der Länge');

  /* ---- Rundlauf mit dem eigenen Export ---- */
  const els = [
    { id: 'f', type: 'frame', x: -40, y: -40, w: 900, h: 700, title: 'Ablauf & Ziel', fill: '#ffffff' },
    { id: 's', type: 'sticky', x: 0, y: 0, w: 200, h: 200, text: 'Notiz <1>', fill: '#fff9b1', fontSize: 20, font: 'serif' },
    { id: 't', type: 'text', x: 300, y: 0, w: 300, h: 60, text: 'Fett und kursiv\nzweite Zeile', fontSize: 20, color: '#e03131', align: 'right', runs: [{ s: 0, e: 4, b: true }, { s: 9, e: 15, i: true }], link: 'https://example.org/?a=1&b=2' },
    { id: 'r', type: 'shape', shape: 'hexagon', x: 300, y: 200, w: 180, h: 110, rotation: 30, fill: '#a6ccf5', stroke: '#1a1a1a', strokeWidth: 3, dash: 'dotted', text: 'Sechseck', fontSize: 14, opacity: 0.5 },
    { id: 'k1', type: 'connector', from: { x: 0, y: 300 }, to: { x: 200, y: 400 }, routing: 'straight', stroke: '#2f9e44', strokeWidth: 2, label: 'ja', arrowEnd: 'triangle', arrowStart: 'circle' },
    { id: 'k2', type: 'connector', from: { x: 0, y: 500 }, to: { x: 300, y: 600 }, routing: 'elbow', stroke: '#2f9e44', strokeWidth: 2, dash: 'dashed' },
    { id: 'k3', type: 'connector', from: { x: 400, y: 500 }, to: { x: 700, y: 600 }, routing: 'curve', stroke: '#2f9e44', strokeWidth: 2, arrowEnd: 'none' },
  ];
  const trip = accepted(await parseVsdx(await (await buildVsdx(els, (id) => els.find((e) => e.id === id), 'Probe')).blob.arrayBuffer()));
  assert.deepStrictEqual([trip.notes, trip.elements.map((e) => e.type)], [[], els.map((e) => e.type)]);
  const o = trip.elements[0], [, note, text, hex, k1, k2, k3] = trip.elements.map((e) => ({ ...e, ...(Number.isFinite(e.x) ? { x: e.x - o.x - 40, y: e.y - o.y - 40 } : {}) }));
  assert.strictEqual(o.title, 'Ablauf & Ziel');
  box(note, [0, 0, 200, 200], 'Notiz');
  box(text, [300, 0, 300, 60], 'Text');
  box(hex, [300, 200, 180, 110], 'Form');
  assert.deepStrictEqual([note.text, note.fill, note.fontSize, note.font], ['Notiz <1>', '#fff9b1', 20, 'serif']);
  assert.deepStrictEqual([text.text, text.fontSize, text.color, text.align, text.bold, text.link], [els[2].text, 20, '#e03131', 'right', true, els[2].link]);
  assert.deepStrictEqual(globalThis.TextRuns.slices(text.runs, 0, 15).map((r) => [r.s, r.e, r.b ?? true, !!r.i]), [[0, 4, true, false], [4, 9, false, false], [9, 15, false, true]]);
  assert.deepStrictEqual([hex.shape, hex.rotation, hex.fill, hex.stroke, hex.strokeWidth, hex.dash, hex.opacity, hex.text], ['hexagon', 30, '#a6ccf5', '#1a1a1a', 3, 'dotted', 0.5, 'Sechseck']);
  assert.deepStrictEqual([k1.label, k1.arrowStart, k1.arrowEnd, k1.routing, k1.stroke, k2.dash, k2.arrowEnd, k3.routing, k3.arrowEnd], ['ja', 'circle', 'triangle', 'straight', '#2f9e44', 'dashed', 'arrow', 'curve', 'none']);
  for (const [k, e] of [[k1, els[4]], [k2, els[5]], [k3, els[6]]]) for (const end of ['from', 'to']) ['x', 'y'].forEach((c) => near(k[end][c] - o[c] - 40, e[end][c], `${e.id} ${end} ${c}`, 1));
  assert.ok(k2.waypoints.length === 2 && k3.waypoints.length > 0, JSON.stringify([k2, k3]));
  const drawn = SHAPES.map(([kind], i) => ({ id: 'o' + i, type: 'shape', shape: kind, x: (i % 10) * 220, y: Math.floor(i / 10) * 180, w: 180, h: 110, fill: '#a6ccf5', stroke: '#1a1a1a', strokeWidth: 2, text: kind, fontSize: 14 })).filter((e) => outlineOf(e.shape, e.w, e.h));
  assert.deepStrictEqual((await parseVsdx(await (await buildVsdx(drawn, () => null, 'x')).blob.arrayBuffer())).elements.map((e) => [e.shape, e.text]), drawn.map((e) => [e.shape, e.text]), 'jede Form kommt als dieselbe zurück');

  /* ---- Schablonen, Vererbung, Maßstab ---- */
  const at = (PinX, PinY, Width, Height, more = {}) => cells({ PinX, PinY, Width, Height, LocPinX: [Width / 2, 'IN', 'Width*0.5'], LocPinY: [Height / 2, 'IN', 'Height*0.5'], Angle: 0, ...more });
  const dia = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5], [0.5, 0]];
  const masters = {
    2: { name: 'Decision', shapes: shape(5, { LineStyle: 6, FillStyle: 6, TextStyle: 6 }, at(1, 1, 1, 0.75, { FillForegnd: '#ffcc00' }) + poly(dia) + '<Text>Vorgabe</Text>') },
    4: { name: 'Process.12', shapes: shape(5, { LineStyle: 3, FillStyle: 3, TextStyle: 3 }, at(1, 1, 1, 0.75) + poly(RECT)) },
    6: { name: 'Eigenes Paar', shapes: `<Shape ID='5' Type='Group'>${at(1, 1, 2, 1)}<Shapes>${shape(6, { LineStyle: 3 }, at(0.5, 0.5, 1, 1, { FillForegnd: 24 }) + poly(RECT) + '<Text>links</Text>')}${shape(7, { LineStyle: 3 }, at(1.5, 0.5, 1, 1) + geo([['Ellipse', { X: 0.5, Y: 0.5, A: 1, B: 0.5, C: 0.5, D: 1 }]]))}</Shapes></Shape>` },
    8: { name: 'Kunstwerk', shapes: `<Shape ID='5' Type='Group'>${at(1, 1, 1, 1)}<Shapes>${Array.from({ length: 8 }, (_, i) => shape(10 + i, {}, at(0.5, 0.5, 0.5, 0.5) + poly([[0, 0], [1, 0], [0.7, 0.4], [1, 1], [0, 0.8], [0, 0]]))).join('')}</Shapes></Shape>` },
    9: { name: 'Dynamic connector', shapes: shape(5, { LineStyle: 3 }, cells({ PinX: 1, PinY: 1, Width: 1, Height: 0, BeginX: 0, BeginY: 0, EndX: 1, EndY: 0, LineColor: '#ff0000', EndArrow: 4 }) + geo([['MoveTo', { X: 0, Y: 0 }], ['LineTo', { X: 1, Y: 0 }]], { NoFill: 1 })) },
  };
  const page = {
    name: 'Seite', shapes: [
      shape(1, { Master: 2 }, cells({ PinX: ['2', 'MM'], PinY: ['6', 'MM'] })),
      shape(2, { Master: 2 }, cells({ PinX: 5, PinY: 6, Width: 2, Height: 1, LocPinX: 1, LocPinY: 0.5 }) + "<Text><cp IX='0'/>Prüfen?\n</Text>"),
      shape(3, { Master: 4 }, cells({ PinX: 5, PinY: 3, FillForegnd: 'Themed' }) + `<Section N='Character'><Row IX='0'>${cells({ Font: 33, Size: ['0.25', 'PT'], Style: 1 })}</Row><Row IX='1'>${cells({ Color: '#ff0000' })}</Row></Section><Text><cp IX='0'/>Schritt <cp IX='1'/>rot</Text>`),
      `<Shape ID='10' Type='Group' Master='6'>${cells({ PinX: 8, PinY: 4, Angle: String(Math.PI / 2) })}<Shapes><Shape ID='11' Type='Shape' MasterShape='6'/><Shape ID='12' Type='Shape' MasterShape='7'><Text>rechts</Text></Shape></Shapes></Shape>`,
      `<Shape ID='20' Type='Group' Master='8'>${cells({ PinX: 1, PinY: 1 })}<Text>Symbol</Text></Shape>`,
      shape(30, { Master: 9 }, cells({ PinX: 5, PinY: 5.5, Width: 1, Height: 0, LocPinX: 0, LocPinY: 0, BeginX: 5, BeginY: 5.5, EndX: 5, EndY: 3.375 }) + geo([['MoveTo', { X: 0, Y: 0 }], ['LineTo', { X: 0, Y: -2.125 }]], { NoFill: 1 }) + '<Text>weiter</Text>'),
    ].join(''), connects: "<Connect FromSheet='30' FromCell='BeginX' FromPart='9' ToSheet='2' ToCell='Connections.X2' ToPart='101'/><Connect FromSheet='30' FromCell='EndX' FromPart='12' ToSheet='3' ToCell='PinX' ToPart='3'/><Connect FromSheet='99' FromCell='EndX' ToSheet='3' ToCell='PinX'/>",
  };
  const m = accepted(await read({ masters, pages: [page] }));
  const first = by(m, 'Vorgabe'), second = by(m, 'Prüfen?'), step = by(m, 'Schritt rot');
  box(first, [2 * 96 - 48, 2 * 96 - 36, 96, 72], 'Größe aus der Schablone, Ursprung unten links');
  box(second, [384, 144, 192, 96], 'eigene Größe');
  assert.deepStrictEqual([first.shape, first.fill, first.stroke, second.shape, step.shape], ['diamond', '#ffcc00', '#336699', 'diamond', 'rect'], 'Form, Schablone und Formatvorlage');
  assert.deepStrictEqual([step.fill, step.font, step.bold, step.fontSize, step.runs], ['#5b9bd5', 'serif', true, 24, [{ s: 8, e: 11, b: false, c: '#ff0000' }]]);
  assert.strictEqual(said(m, 'Farben aus dem Design'), 1);
  // Gruppe um 90° gegen den Uhrzeigersinn gedreht: Der linke Teil liegt unten, der rechte oben
  const left = by(m, 'links'), right = by(m, 'rechts');
  box(left, [720, 384, 96, 96], 'linker Teil');
  box(right, [720, 288, 96, 96], 'rechter Teil');
  assert.ok(left.rotation === -90 && left.fill === '#123456' && right.shape === 'ellipse' && left.groupId && left.groupId === right.groupId);
  assert.ok(by(m, 'Symbol').shape === 'rect' && m.elements.filter((e) => e.type === 'shape').length === 6 && said(m, 'Unbekannte Formen') === 1, 'kunstvolles Symbol bleibt eine Form');
  const flow = by(m, 'weiter');
  assert.deepStrictEqual([flow.from, flow.to, flow.stroke, flow.arrowStart, flow.arrowEnd], [{ id: second.id, ax: 0, ay: 1 }, { id: step.id }, '#ff0000', 'none', 'arrow']);

  // Maßstab 1:48: Lage in Zoll der Wirklichkeit, Schrift und Linien in Zoll auf dem Papier
  const scaled = await read({ pages: [{ cells: { PageWidth: 480, PageHeight: 384, PageScale: 1, DrawingScale: 48 }, shapes: shape(1, { TextStyle: 0 }, at(48, 48, 96, 48, { LineWeight: 0.03125 }) + poly(RECT) + '<Text>Raum</Text>') }] });
  box(scaled.elements[0], [0, 384 * 2 - 144, 192, 96], 'Maßstab');
  assert.deepStrictEqual([scaled.elements[0].fontSize, scaled.elements[0].strokeWidth], [16, 3]);

  /* ---- Mehrere Seiten, Ebenen, Meldungen ---- */
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const pic = (id, type, rel) => `<Shape ID='${id}' Type='Foreign'>${at(3, 3, 1, 1)}<ForeignData ForeignType='${type}'><Rel r:id='${rel}'/></ForeignData></Shape>`;
  const rect = (id, px, py, inner = '', more = {}) => shape(id, {}, at(px, py, 1, 1, more) + poly(RECT) + inner);
  const many = accepted(await read({
    pages: [
      { name: 'Eins', sheet: `<Section N='Layer'><Row IX='0'>${cells({ Visible: 0 })}</Row><Row IX='1'>${cells({ Visible: 1 })}</Row></Section>`, rels: [['r1', 'image', '../media/a.png'], ['r2', 'image', '../media/b.emf'], ['r3', 'image', 'http://127.0.0.1/x.png', 'External'], ['r4', 'image', '../media/luege.png']],
        shapes: rect(1, 1, 1, '<Text>A</Text>') + rect(2, 1, 1, '<Text>versteckt</Text>', { LayerMember: '0' }) + rect(3, 1, 1, '<Text>halb</Text>', { LayerMember: '0;1' }) + pic(4, 'Bitmap', 'r1') + pic(5, 'EnhMetaFile', 'r2') + pic(6, 'Object', 'r2') + pic(7, 'Bitmap', 'r3') + pic(8, 'Bitmap', 'r4')
          + rect(9, 12, 1, `<Section N='Hyperlink'><Row N='Row_1'>${cells({ Address: 'javascript:alert(1)' })}</Row><Row N='Row_2'>${cells({ Address: 'https://example.org/a' })}</Row></Section><Text>Link</Text>`)
          + rect(10, 1, 1, `<Section N='Property'><Row N='Row_1'>${cells({ Value: 'geheim' })}</Row></Section><Text>Daten</Text>`) + rect(11, 1, 1, '<Text>Verlauf</Text>', { FillPattern: 25 }) + "<Shape ID='12' Type='Shape' Del='1'/>" },
      { name: 'Zwei', shapes: rect(1, 2, 2, '<Text>B</Text>') }, { name: 'Hintergrund', background: true, shapes: rect(1, 2, 2, '<Text>H</Text>') },
    ],
    extra: [{ name: 'visio/media/a.png', data: png }, { name: 'visio/media/b.emf', data: 'x' }, { name: 'visio/media/luege.png', data: '<svg onload="alert(1)"/>' }, { name: 'visio/vbaProject.bin', data: 'x' }],
  }));
  const [one, two] = many.elements.filter((e) => e.type === 'frame');
  box(one, [0, 0, 12.5 * 96, 768], 'Frame nimmt auf, was über das Blatt ragt');
  box(two, [12.5 * 96 + 120, 0, 960, 768], 'zweite Seite daneben');
  near(by(many, 'B').x, two.x + 144, 'Inhalt liegt auf seiner Seite');
  assert.ok(one.title === 'Eins' && two.title === 'Zwei' && !by(many, 'H') && !by(many, 'versteckt') && by(many, 'halb') && by(many, 'Link').link === 'https://example.org/a');
  assert.strictEqual(many.elements.filter((e) => e.type === 'image').length, 1);
  assert.deepStrictEqual(['Hintergrundseiten', 'ausgeblendeten Ebenen', 'Eingebettete Objekte', 'anderen Format', 'Weitere Links', 'Shape-Daten', 'Farbverläufe'].map((t) => said(many, t)), [1, 1, 1, 3, 1, 1, 1]);
  assert.ok(!/javascript:|127\.0\.0\.1|geheim/.test(JSON.stringify(many)));

  /* ---- Umrisse, Spiegelung, Beschriftung neben der Form ---- */
  const kinds = { rect: RECT, diamond: dia, triangle: [[0, 0], [1, 0], [0.5, 1], [0, 0]], parallelogram: [[0, 0], [0.8, 0], [1, 1], [0.2, 1], [0, 0]], trapezoid: [[0, 0], [1, 0], [0.8, 1], [0.2, 1], [0, 0]], hexagon: [[0, 0.5], [0.2, 0], [0.8, 0], [1, 0.5], [0.8, 1], [0.2, 1], [0, 0.5]] };
  const forms = accepted(await read({ pages: [{ shapes: Object.values(kinds).map((p, i) => shape(i + 1, {}, at(i + 1, 1, 1, 0.5) + poly(p))).join('')
    + shape(20, {}, at(1, 3, 2, 1, { FlipX: 1, Angle: 0.5 }) + poly(RECT) + '<Text>gespiegelt</Text>') + shape(21, {}, at(3, 3, 1, 1, { FlipY: 1 }) + poly(kinds.triangle))
    + shape(22, {}, at(5, 3, 1, 1, { TxtPinX: 0.5, TxtPinY: -0.25, TxtWidth: 2, TxtHeight: 0.5, TxtLocPinX: 1, TxtLocPinY: 0.25 }) + poly(RECT) + '<Text>darunter</Text>')
    + shape(23, {}, at(7, 3, 2, 1) + '<Text>nur Text</Text>') + shape(24, {}, at(7, 5, 2, 1) + poly([[0, 0], [0.5, 1], [1, 0]], { NoFill: 1 }))
    + shape(25, {}, at(1, 5, 1, 1, { Rounding: 0.125 }) + poly(RECT)) + shape(26, { LineStyle: 7, FillStyle: 7, TextStyle: 7 }, at(3, 5, 1, 1) + poly(RECT) + '<Text>Vorlagen im Kreis</Text>') }] }));
  assert.deepStrictEqual(forms.elements.slice(0, 6).map((e) => e.shape), Object.keys(kinds));
  near(by(forms, 'gespiegelt').rotation, -28.65, 'gespiegelt, Schrift bleibt aufrecht', 0.1);
  assert.ok(forms.elements.some((e) => e.shape === 'triangle' && Math.abs(e.rotation) === 180), 'auf den Kopf gestellt');
  assert.strictEqual(by(forms, 'darunter').type, 'text');
  box(by(forms, 'darunter'), [384, 528, 192, 48], 'Text unter der Form');
  assert.ok(by(forms, 'nur Text').type === 'text' && forms.elements.some((e) => e.type === 'connector' && e.waypoints?.length === 1) && forms.elements.some((e) => e.radius === 12) && by(forms, 'Vorlagen im Kreis'));

  /* ---- Feindliches ---- */
  const parts = (over) => sample({ pages: [{ shapes: rect(1, 1, 1) }] }).map((p) => (over[p.name] !== undefined ? { ...p, data: over[p.name] } : p));
  assert.strictEqual((await load(parts({}))).elements.length, 1);
  const P = 'visio/pages/page1.xml', wrap = (s) => `<PageContents><Shapes>${s}</Shapes></PageContents>`;
  const evil = {
    'eigene Entität': [parts({ [P]: `<!DOCTYPE x [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]>${wrap("<Shape ID='1'><Text>&b;</Text></Shape>")}` }), /DTD/],
    'sehr tief verschachtelt': [parts({ [P]: wrap('<Shape><Shapes>'.repeat(5000) + '</Shapes></Shape>'.repeat(5000)) }), /zu tief/],
    'packt sich unglaubwürdig klein': [parts({ [P]: wrap(`<!--${' '.repeat(40e6)}-->`) }), /zu groß/],
    'zu viele Einträge': [[...parts({}), ...Array.from({ length: LIMITS.zip.maxFiles }, (_, i) => ({ name: 'x' + i, data: '' }))], /zu viele/],
    'keine Zeichnung': [[{ name: 'word/document.xml', data: '<a/>' }], /keine Visio/],
  };
  for (const [what, [list, why]] of Object.entries(evil)) await assert.rejects(load(list), why, what);
  await assert.rejects(parseVsdx(new Uint8Array(100).buffer));
  // Eine Schablone mit vielen Teilen, oft verwendet: Die Zahl der Formen bleibt begrenzt, der Rest wird gemeldet
  const crowd = `<Shape ID='5' Type='Group'>${at(1, 1, 1, 1)}<Shapes>${Array.from({ length: 200 }, (_, i) => rect(10 + i, 1, 1)).join('')}</Shapes></Shape>`;
  const bomb = await read({ masters: { 1: { name: 'Menge', shapes: crowd } }, pages: [{ shapes: Array.from({ length: 1000 }, (_, i) => `<Shape ID='${i + 1}' Type='Group' Master='1'/>`).join('') }] });
  assert.ok(bomb.elements.length <= LIMITS.shapes && said(bomb, 'Höchstzahl') > 0);
  // Unsinnige Zahlen und Verweise ins Leere
  const odd = accepted(await read({ masters: { 1: { name: '__proto__', shapes: shape(5, {}, poly(RECT)) } }, pages: [{ cells: { DrawingScale: 0, PageWidth: 'NaN' }, shapes: shape(1, { Master: 1, LineStyle: 'constructor' }, cells({ PinX: '1e999', PinY: '-1e300', Width: '1e300', Height: 'x', Angle: 'Infinity' }) + poly(RECT) + '<Text>x</Text>') + shape(2, { Master: 77, MasterShape: 3 }, at(1, 1, 1, 1) + geo([['Unbekannt', { X: 1 }], ['LineTo', {}]]) + '<Text>y</Text>') + shape(3, {}, '') + '<Shape/>' }] }));
  assert.ok(!by(odd, 'x') && said(odd, 'unsinniger Lage') === 1 && by(odd, 'y') && odd.elements.every((e) => e.type === 'connector' || [e.x, e.y, e.w, e.h].every((v) => Number.isFinite(v) && Math.abs(v) <= 2e6)));
  // Schablonen, die sich selbst oder einander enthalten
  const linked = await read({ pages: [{ shapes: `<Shape ID='5' Type='Group'>${at(1, 1, 1, 1)}<Section N='Hyperlink'><Row N='Row_1'>${cells({ Address: 'https://example.org/a' })}</Row></Section><Shapes>${rect(6, 1, 1)}</Shapes></Shape>` }] });
  assert.strictEqual(said(linked, 'Links an Gruppen'), 1, 'der Link einer Gruppe ohne Fläche geht nicht still verloren');
  const inside = (id, master) => shape(5, {}, at(1, 1, 2, 2) + poly(RECT) + `<Shapes>${shape(id, { Master: master }, at(1, 1, 1, 1))}</Shapes>`);
  for (const masters of [{ 1: { name: 'A', shapes: inside(6, 1) } }, { 1: { name: 'A', shapes: inside(6, 2) }, 2: { name: 'B', shapes: inside(6, 1) } }, { 1: { name: 'A', shapes: shape(5, {}, at(1, 1, 2, 2) + poly(RECT) + `<Shapes>${shape(6, { MasterShape: 5 }, at(1, 1, 1, 1))}</Shapes>`) } }]) {
    const loop = accepted(await read({ masters, pages: [{ shapes: shape(1, { Master: 1 }, at(3, 3, 2, 2)) }] }));
    assert.ok(loop.elements.length && loop.elements.length < 5 && said(loop, 'sich selbst enthalten') === 1, JSON.stringify(loop.notes));
  }
  const chain = accepted(await read({ masters: Object.fromEntries(Array.from({ length: 300 }, (_, i) => [i + 1, { name: 'K' + i, shapes: inside(6, i + 2) }])), pages: [{ shapes: shape(1, { Master: 1 }, at(3, 3, 2, 2)) }] }));
  assert.ok(chain.elements.length <= LIMITS.nested + 1 && said(chain, 'Zu tief') === 1);
  // Unsinn auf einer Seite verschiebt die nächste nicht
  for (const [cell, what] of [[{ PageScale: '1e300' }, at(1e10, 1e10, 1e10, 1e10, { Angle: Math.PI })], [{ PageScale: '1e300' }, at(1e10, 1e10, 1e10, 0, { BeginX: '-1e10', BeginY: 0, EndX: '1e10', EndY: 0 })], [{}, at('1e308', '1e308', '1e308', '1e308', { LocPinX: '-1e308', Angle: 0.5 })]]) {
    const r = accepted(await read({ pages: [{ name: 'a', cells: cell, shapes: shape(1, {}, what + poly(RECT)) }, { name: 'b', shapes: rect(1, 1, 1, '<Text>y</Text>') }] })), [f1, f2] = r.elements.filter((e) => e.type === 'frame');
    assert.ok(said(r, 'unsinniger Lage') === 1 && f2.x === f1.w + 120 && f1.w <= 100000 && !JSON.stringify(r).includes('null'), JSON.stringify([f1, f2]));
    near(by(r, 'y').x, f2.x + 48, 'zweite Seite an ihrem Platz');
  }
  const hook = accepted(await read({ pages: [{ shapes: rect(1, 1, 1) + shape(2, {}, at(2, 2, 2, 0, { BeginX: 1, BeginY: 2, EndX: 3, EndY: 2 }) + `<Text>${'l'.repeat(600)}</Text>`), connects: "<Connect FromSheet='2' FromCell='constructor' ToSheet='1' ToCell='PinX'/><Connect FromSheet='2' FromCell='__proto__' ToSheet='1' ToCell='PinX'/>" }] }));
  assert.ok(hook.elements.length === 2 && said(hook, 'lange Texte') === 1);
  // Was gekürzt wird oder fehlt, steht in den Hinweisen
  const zigzag = [[0, 0], ...Array.from({ length: 400 }, (_, i) => [(i + 1) / 401, i % 2])];
  const less = accepted(await read({ pages: [{ shapes: shape(1, { Master: 77 }, at(1, 1, 1, 1) + poly(RECT)) + shape(2, {}, at(3, 3, 5, 3) + poly(zigzag, { NoFill: 1 })) + shape(3, {}, at(1, 1, 1, 1) + geo([['MoveTo', {}], ['Neuartig', {}], ['LineTo', { X: 1 }]])) }] }));
  assert.deepStrictEqual(['ohne lesbare Schablone', 'sehr vielen Punkten', 'Unbekannte Teile'].map((t) => said(less, t)), [1, 1, 1], JSON.stringify(less.notes));

  /* ---- Kleine Dateien, die sich beim Verwenden vervielfachen: Das Budget gilt für die ganze Datei ---- */
  const times = async (what, most, def, check) => {
    const t = Date.now();
    let r = null;
    try {
      r = await parseVsdx(await (await writeZip(sample(def))).arrayBuffer());
    } catch (e) {
      assert.ok(e.tooLarge, `${what}: ${e.stack}`);
    }
    if (process.env.SHOW_TIMES) console.log(`  Visio, ${what}: ${Date.now() - t} ms, ${r ? r.elements.length + ' Elemente' : 'abgelehnt'}`);
    assert.ok(Date.now() - t < most, `${what}: ${Date.now() - t} ms`);
    check?.(r);
  };
  const uses = (n) => [{ shapes: Array.from({ length: n }, (_, i) => shape(i + 1, { Master: 1 }, at(3, 3, 2, 2))).join('') }];
  const master = (inner) => ({ 1: { name: 'Eine', shapes: shape(5, {}, at(1, 1, 2, 2) + inner) } });
  const full = (r) => assert.ok(!r || said(r, 'zu umfangreich') === 1);
  await times('langer Text', 10000, { masters: master(poly(RECT) + `<Text>${require('crypto').randomBytes(1.5e6).toString('base64').replace(/(..)./g, '$1\n')}</Text>`), pages: uses(2000) }, full);
  await times('viele Zellen', 15000, { masters: master(`<Shapes>${shape(6, {}, at(1, 1, 1, 1) + poly(RECT) + Array.from({ length: 100000 }, (_, i) => `<Cell N='c${i}' V='1'/>`).join(''))}</Shapes>`), pages: uses(2000) }, (r) => assert.strictEqual(r.elements.length, 2000));
  const long = Array.from({ length: 8000 }, (_, i) => (i % 97) + '.5').join(',');
  await times('lange Linienzüge', 10000, { masters: master(geo([['MoveTo', { X: 0, Y: 0 }], ...Array.from({ length: 200 }, () => ['PolylineTo', { X: 1, Y: 1, A: long }])])), pages: uses(2000) }, full);
  const photo = Buffer.concat([png.subarray(0, 8), require('crypto').randomBytes(5e6)]);
  await times('ein Bild sehr oft', 10000, { pages: [{ rels: [['r1', 'image', '../media/a.png']], shapes: Array.from({ length: 500 }, (_, i) => pic(i + 1, 'Bitmap', 'r1')).join('') }], extra: [{ name: 'visio/media/a.png', data: photo }] }, (r) => {
    assert.ok(r.elements.length > 1 && r.elements.reduce((n, e) => n + e.src.length, 0) <= LIMITS.pictures && said(r, 'Bilder über') === 500 - r.elements.length);
  });
  const small = await readZip(await (await writeZip([{ name: 'a', data: 'a'.repeat(3e6) }])).arrayBuffer(), { maxRatio: 20 });
  await assert.rejects(small.read('a'), /zu groß/);
  // Unkomprimiertes zählt nur, wer es verlangt: Andere Importe lesen wie bisher
  const plain = Buffer.from(await (await writeZip([{ name: 'a', data: 'a'.repeat(100) }])).arrayBuffer());
  plain.writeUInt16LE(0, plain.length - 22 - 47 + 10); // Eintrag als unkomprimiert kennzeichnen
  const often = async (o) => {
    const z = await readZip(plain, { maxTotal: 100, ...o });
    for (let i = 0; i < 100; i++) await z.read('a');
  };
  await often({});
  await assert.rejects(often({ everyRead: true }), /zu groß/);
  console.log('Visio-Import: bestanden');
};
