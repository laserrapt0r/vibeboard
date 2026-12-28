'use strict';
// Prüft die Umwandlung von Visio-Schablonen in SVG (public/js/stencil-svg.js) mit selbst gebauten Dateien, aufgerufen von scripts/test-vsdx.js
const assert = require('assert');
const { sample, shape, cells, geo, poly, RECT } = require('./vsdx-samples');
const { cleanSvg } = require('../lib/svg-clean');

module.exports = async function cases() {
  const { readStencil, arc, spline, lackText } = await import('../public/js/stencil-svg.js');
  const { LIMITS } = await import('../public/js/vsdx-import.js');
  const { writeZip } = await import('../public/js/zip.js');
  const load = async (parts) => readStencil(await (await writeZip(parts)).arrayBuffer());
  const read = (masters, extra) => load(sample({ pages: [], masters, extra }));
  const near = (a, b, m, d = 0.02) => assert.ok(Math.abs(a - b) <= d, `${m}: ${a} statt ${b}`);
  const at = (PinX, PinY, Width, Height, more = {}) => cells({ PinX, PinY, Width, Height, LocPinX: Width / 2, LocPinY: Height / 2, Angle: 0, LinePattern: 0, ...more });
  const group = (id, inner, kids) => `<Shape ID='${id}' Type='Group'>${inner}<Shapes>${kids}</Shapes></Shape>`;
  const one = async (shapes, more) => {
    const { items: [it] } = await read({ 2: { name: 'Probe', shapes, ...more } });
    if (it.svg) assert.ok(cleanSvg(it.svg).nodes.length, 'der Server nimmt die Zeichnung an');
    return it;
  };
  const pathOf = (it, i = 0) => [...it.svg.matchAll(/<path d="([^"]*)"([^>]*)/g)][i];
  const pointsOf = (d) => (d.match(/-?[\d.]+/g) || []).map(Number);

  /* ---- Kurven ---- */
  const half = arc([0, 0], [1, 1], [2, 0]);
  assert.strictEqual(half.length, 2, 'Halbkreis aus zwei Stücken');
  near(half[0][2][0], 1, 'Scheitel x');
  near(half[0][2][1], 1, 'Scheitel y');
  near(arc([1, 0], [0, 1], [0, -1]).length, 3, 'Dreiviertelkreis nimmt den langen Weg', 0);
  assert.deepStrictEqual(arc([0, 0], [1, 0], [2, 0]), [[[2, 0]]], 'Bogen auf einer Geraden');
  const flat = arc([-2, 0], [0, 1], [2, 0], 0, 2); // Ellipse doppelt so breit wie hoch
  near(flat[0][2][0], 0, 'Ellipse, Scheitel x');
  near(flat[0][2][1], 1, 'Ellipse, Scheitel y');
  // Ein kubischer Spline mit einem Abschnitt ist genau die Bézierkurve seiner Stützpunkte
  const ctrl = [[0, 0, 1], [1, 3, 1], [4, 3, 1], [5, 0, 1]], [bez] = spline(ctrl, [0, 0, 0, 0, 1, 1, 1, 1], 3);
  bez.flat().forEach((v, i) => near(v, ctrl.slice(1).map((p) => p.slice(0, 2)).flat()[i], 'Bézierkurve'));
  // Mit Gewichten: Viertelkreis, jeder Endpunkt liegt auf ihm
  for (const s of spline([[1, 0, 1], [1, 1, Math.SQRT1_2], [0, 1, 1]], [0, 0, 0, 1, 1, 1], 2)) near(Math.hypot(...s[2]), 1, 'Viertelkreis', 1e-9);
  assert.strictEqual(spline(ctrl, [0, 0, 1], 3), null, 'zu wenige Knoten');
  assert.strictEqual(spline(ctrl, [0, 0, 0, 0, 1, 0, 1, 1], 3), null, 'Knoten fallen');

  /* ---- Umrisse ---- */
  const box = await one(shape(5, {}, at(3, 3, 2, 1, { FillForegnd: '#ff0000' }) + poly(RECT)));
  assert.deepStrictEqual([box.name, box.lacks, /viewBox="0 0 100 50"/.test(box.svg), pathOf(box)[1]], ['Probe', [], true, 'M0 50L100 50L100 0L0 0L0 50Z']);
  assert.ok(pathOf(box)[2].includes('fill="#ff0000"') && !pathOf(box)[2].includes('stroke'));
  // NURBSTo: Knoten und Stützpunkte wie in echten Dateien, x und y als Anteil der Größe
  const nurbs = await one(shape(5, {}, at(1, 1, 2, 2) + geo([['MoveTo', { X: 0, Y: 0 }], ['NURBSTo', { X: 2, Y: 0, A: 0, B: 1, C: 0, D: 1, E: 'NURBS(1, 3, 0, 0, 0,0.5,0,1, 1,0.5,0,1)' }], ['LineTo', { X: 0, Y: 0 }]])));
  assert.deepStrictEqual([nurbs.lacks, /C/.test(pathOf(nurbs)[1])], [[], true], 'Spline ohne Verlust');
  pointsOf(pathOf(nurbs)[1]).slice(2, 8).forEach((v, i) => near(v, [0, -12.5, 100, -12.5, 100, 37.5][i], 'Griffe der Kurve', 0.1));
  const spl = await one(shape(5, {}, at(1, 1, 2, 2) + geo([['MoveTo', { X: 0, Y: 0 }], ['SplineStart', { X: 0, Y: 1, A: 0, B: 0, C: 1, D: 3 }], ['SplineKnot', { X: 2, Y: 1, A: 0 }], ['SplineKnot', { X: 2, Y: 0, A: 0 }], ['LineTo', { X: 0, Y: 0 }]])));
  assert.deepStrictEqual([spl.lacks, pathOf(spl)[1]], [[], pathOf(nurbs)[1]], 'Spline aus einzelnen Zeilen');
  const wrong = await one(shape(5, {}, at(1, 1, 2, 2) + geo([['MoveTo', { X: 0, Y: 0 }], ['NURBSTo', { X: 2, Y: 1, E: 'NURBS(Unsinn)' }], ['LineTo', { X: 0, Y: 2 }], ['LineTo', { X: 0, Y: 0 }]])));
  assert.deepStrictEqual(wrong.lacks, ['curve'], 'unlesbarer Spline wird gemeldet');
  const round = await one(shape(5, {}, at(1, 1, 2, 2) + geo([['Ellipse', { X: 1, Y: 1, A: 2, B: 1, C: 1, D: 2 }]])));
  assert.ok((pathOf(round)[1].match(/C/g) || []).length === 4 && /viewBox="0 0 100 100"/.test(round.svg));
  const line = await one(shape(5, {}, at(1, 1, 2, 2, { LinePattern: 2, LineWeight: 0.02 }) + geo([['MoveTo', { X: 0, Y: 0 }], ['PolylineTo', { X: 2, Y: 0, A: 'POLYLINE(0,0,0.25,1,0.75,1)' }]])));
  assert.ok(/fill="none"/.test(pathOf(line)[2]) && /stroke-dasharray/.test(pathOf(line)[2]) && (pathOf(line)[1].match(/L/g) || []).length === 3, 'offene Linie ohne Füllung');
  // Zwei Teile einer Form: das innere ist ein Loch
  const hole = await one(shape(5, {}, at(1, 1, 2, 2) + poly(RECT) + poly([[0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75], [0.25, 0.25]], {}, 1)));
  assert.ok((pathOf(hole)[1].match(/M/g) || []).length === 2 && /fill-rule="evenodd"/.test(hole.svg));
  const soft = await one(shape(5, {}, at(1, 1, 2, 2, { Rounding: 0.5 }) + poly(RECT)));
  assert.strictEqual((pathOf(soft)[1].match(/C/g) || []).length, 4, 'runde Ecken');

  /* ---- Gruppen, Drehung, Spiegelung, Vererbung ---- */
  const nest = await one(group(5, at(5, 5, 4, 2), shape(6, {}, at(1, 1, 2, 2, { FillForegnd: '#00ff00' }) + poly(RECT)) + shape(7, {}, at(3, 1, 2, 2, { FillForegnd: '#0000ff', FlipX: 1 }) + poly([[0, 0], [1, 0], [1, 1], [0, 0]]))));
  assert.ok(/viewBox="0 0 100 50"/.test(nest.svg) && pathOf(nest, 1)[1] === 'M100 50L50 50L50 0L100 50Z', `gespiegelt an seiner Stelle ${nest.svg}`);
  const turned = await one(shape(5, {}, at(1, 1, 2, 1, { Angle: Math.PI / 2 }) + poly(RECT)));
  assert.ok(/viewBox="0 0 50 100"/.test(turned.svg), 'gedreht');
  const self = await one(group(5, at(1, 1, 1, 1), `<Shape ID='6' Type='Group' Master='2'>${at(0.5, 0.5, 1, 1)}</Shape>` + shape(7, {}, at(0.5, 0.5, 1, 1) + poly(RECT))));
  assert.ok(self.svg, 'eine Schablone, die sich selbst enthält, endet');

  /* ---- Farben ---- */
  const shade = await one(shape(5, {}, at(1, 1, 2, 2, { FillGradientEnabled: 1, FillGradientDir: 0, FillGradientAngle: Math.PI / 2 }) + `<Section N='FillGradient'><Row IX='0'>${cells({ GradientStopColor: '#ff0000' })}</Row><Row IX='1'>${cells({ GradientStopColor: '#0000ff', GradientStopPosition: 1, GradientStopColorTrans: 0.5 })}</Row></Section>` + poly(RECT)));
  assert.ok(/<linearGradient id="g0" gradientUnits="userSpaceOnUse" x1="50" y1="0" x2="50" y2="100">/.test(shade.svg) && /stop-opacity="0.5"/.test(shade.svg) && !shade.lacks.length, `Verlauf von oben nach unten ${shade.svg}`);
  assert.ok(JSON.stringify(cleanSvg(shade.svg)).includes('url(#s-0)'), 'der Verlauf übersteht das Bereinigen');
  assert.deepStrictEqual((await one(shape(5, {}, at(1, 1, 2, 2, { FillPattern: 5 }) + poly(RECT)))).lacks, ['pattern']);
  const evil = await one(shape(5, {}, at(1, 1, 2, 2, { FillForegnd: '#fff" onload="x', LineColor: 'url(#x)', LinePattern: 1, LineWeight: '1e999' }) + poly(RECT) + '<Text>&lt;script&gt;alert(1)&lt;/script&gt; "&amp;</Text>'));
  assert.ok(!/onload|<script|url\(#x|NaN|Infinity/.test(evil.svg) && /&lt;script&gt;/.test(evil.svg), evil.svg);

  /* ---- Bilder, Beschriftungen, Leeres ---- */
  const foreign = `<Shape ID='6' Type='Foreign'>${at(1, 1, 1, 1)}<ForeignData ForeignType='EnhMetaFile'><Rel r:id='rId1'/></ForeignData></Shape>`;
  const caption = (y) => shape(8, {}, at(1, y, 2, 0.2) + '<Text>Name</Text>');
  const only = await one(group(5, at(1, 1, 2, 2), foreign + caption(-0.5)));
  assert.deepStrictEqual([only.svg, only.lacks], [null, ['picture']], 'nur ein Bild samt Beschriftung ist keine Zeichnung');
  const both = await one(group(5, at(1, 1, 2, 2), foreign + shape(7, {}, at(1, 1, 2, 2) + poly(RECT)) + caption(-0.5)));
  assert.ok(both.svg && !/<text/.test(both.svg) && both.lacks.includes('picture'), 'Bild fehlt und wird gemeldet, Beschriftung daneben entfällt');
  assert.ok(/<text[^>]*><tspan[^>]*>Name</.test((await one(group(5, at(1, 1, 2, 2), shape(7, {}, at(1, 1, 2, 2) + poly(RECT)) + caption(1)))).svg), 'Schrift in der Zeichnung bleibt');
  assert.strictEqual((await one(shape(5, {}, at(1, 1, 2, 2) + poly(RECT, { NoShow: 1 })))).svg, null, 'nichts zu sehen');
  assert.ok(['picture', 'pattern', 'arrow', 'curve', 'deep'].every((l) => lackText(l).length > 5));

  /* ---- Schrift und Namen ---- */
  const label = (text, more) => shape(5, {}, at(1, 1, 1, 1) + poly(RECT) + (more || '') + `<Text>${text}</Text>`);
  const wrap = await one(label('Ein langer Satz, den Visio in der Form auf viele Zeilen umbricht'));
  assert.ok((wrap.svg.match(/<tspan/g) || []).length > 3 && !wrap.lacks.length, `Umbruch ${wrap.svg.slice(0, 300)}`);
  assert.deepStrictEqual((await one(label('x '.repeat(3000)))).lacks, ['deep'], 'gekürzter Text wird gemeldet');
  assert.ok(!/[\ud800-\udfff]/u.test((await one(label('😀'.repeat(400)))).svg), 'kein halbes Emoji');
  const count = (it) => (it.svg.match(/<tspan/g) || []).length;
  assert.ok(count(await one(label('漢'.repeat(60)))) > 5 && count(await one(label('W'.repeat(190)))) > 5, 'lange Zeichenfolgen werden geteilt');
  const styles = `<Section N='Character'><Row IX='0'>${cells({ Size: 0.1 })}</Row><Row IX='1'>${cells({ Size: 0.5 })}</Row></Section>`;
  const mixed = `${styles}<Text><cp IX='0'/>A<cp IX='1'/>B</Text>`;
  assert.deepStrictEqual((await one(shape(5, {}, at(1, 1, 2, 2) + poly(RECT) + mixed))).lacks, ['font'], 'gemischte Schriftgröße');
  assert.deepStrictEqual((await one(group(5, at(1, 1, 2, 2), shape(7, {}, at(1, 1, 2, 2) + poly(RECT)) + shape(8, {}, at(1, -1, 2, 0.2) + mixed)))).lacks, [], 'kein Hinweis auf eine Beschriftung, die entfällt');
  const nameOf = async (name) => (await read({ 2: { name, shapes: label('x') } })).items[0].name;
  for (const [is, want] of [['OpenShift 4.12', 'OpenShift 4.12'], ['Data ONTAP - V 2.0', 'Data ONTAP - V 2.0'], ['Router.12', 'Router'], ['Black.Multi Interconn.123', 'Black.Multi Interconn']]) assert.strictEqual(await nameOf(is), want);

  /* ---- Nichts fehlt stillschweigend ---- */
  const infinite = shape(5, {}, at(1, 1, 2, 2, { LinePattern: 1 }) + geo([['InfiniteLine', { X: 0, Y: 1, A: 2, B: 1 }]]));
  assert.deepStrictEqual((await one(group(9, at(1, 1, 2, 2), infinite + shape(6, {}, at(1, 1, 2, 2) + poly(RECT))))).lacks, ['curve'], 'eine Form nur aus einer endlosen Linie');
  const many = Array.from({ length: 300 }, (_, i) => `${i / 300},${i % 2},${Math.max(0, i - 2)},1`).join(',');
  const longer = await one(shape(5, {}, at(1, 1, 2, 2, { LinePattern: 1 }) + geo([['MoveTo', { X: 0, Y: 0 }], ['NURBSTo', { X: 2, Y: 0, A: 298, B: 1, C: 0, D: 1, E: `NURBS(299,3,0,0,${many})` }]])));
  assert.ok(!longer.lacks.length && (longer.svg.match(/C/g) || []).length > 290, 'lange Splines bleiben ganz');
  const zigzag = await one(shape(5, {}, at(1, 1, 2, 2, { LinePattern: 1 }) + geo([['MoveTo', { X: 0, Y: 0 }], ['PolylineTo', { X: 2, Y: 0, A: `POLYLINE(0,0,${Array.from({ length: 4000 }, (_, i) => `${(i / 4000).toFixed(12)},${(i % 2 / 2).toFixed(12)}`).join(',')})` }]])));
  assert.ok(!zigzag.lacks.length && (zigzag.svg.match(/L/g) || []).length === 4001, 'lange Linienzüge bleiben ganz');
  const stop = (i, c, p) => `<Row IX='${i}'>${cells({ GradientStopColor: c, GradientStopPosition: p })}</Row>`;
  const heir = async (inner) => (await read({ 2: { name: 'Basis', shapes: shape(5, {}, at(1, 1, 2, 2, { FillGradientEnabled: 1 }) + `<Section N='FillGradient'>${stop(0, '#ff0000', 0)}${stop(1, '#00ff00', 0.5)}${stop(2, '#0000ff', 1)}</Section>` + poly(RECT)) }, 3: { name: 'Kind', shapes: `<Shape ID='5' Type='Shape' Master='2'>${inner}</Shape>` } })).items[1];
  assert.ok(!/00ff00/.test((await heir("<Section N='FillGradient'><Row IX='1' Del='1'/></Section>")).svg), 'gelöschte Verlaufsstufe');
  // Runde Ecken: Ein Hinweis nur, wo an einem Bogen wirklich eine Ecke bleibt
  const curved = async (rows) => (await one(shape(5, {}, at(1, 1, 2, 2, { Rounding: 0.1 }) + geo([['MoveTo', { X: 0.5, Y: 0 }], ['LineTo', { X: 1.5, Y: 0 }], ...rows])))).lacks;
  assert.deepStrictEqual(await curved([['EllipticalArcTo', { X: 1.5, Y: 1, A: 2, B: 0.5, C: 0, D: 1 }], ['LineTo', { X: 0.5, Y: 1 }], ['EllipticalArcTo', { X: 0.5, Y: 0, A: 0, B: 0.5, C: 0, D: 1 }]]), []);
  assert.deepStrictEqual(await curved([['EllipticalArcTo', { X: 0.5, Y: 0, A: 1, B: 0.5, C: 0, D: 1 }]]), ['curve']);
  assert.deepStrictEqual((await one(shape(5, {}, at(1, 1, 2, 2, { FillPattern: 5, LinePattern: 1 }) + poly(RECT, { NoFill: 1 })))).lacks, [], 'kein Hinweis auf eine Füllung, die niemand sieht');
  const none = await heir("<Section N='FillGradient' Del='1'/>");
  assert.ok(!/Gradient/.test(none.svg) && none.lacks.includes('pattern'), 'gelöschter Verlauf');

  /* ---- Feindliches ---- */
  // Kleine Dateien mit großem Aufwand: Sie enden schnell und halten die übrigen Schablonen nicht auf
  const quick = async (what, masters, check) => {
    const from = Date.now(), { items } = await read(masters);
    assert.ok(Date.now() - from < 20000, `${what}: ${Date.now() - from} ms`);
    check(items);
  };
  const uses = (n) => group(5, at(1, 1, 2, 2), Array.from({ length: n }, (_, i) => `<Shape ID='${i + 10}' Type='Shape' Master='2'/>`).join(''));
  const knots = (degree, n) => shape(5, {}, at(1, 1, 2, 2, { LinePattern: 1 }) + geo([['MoveTo', { X: 0, Y: 0 }], ['SplineStart', { X: 0, Y: 1, A: 0, B: 0, C: n, D: degree }], ...Array.from({ length: n }, (_, i) => ['SplineKnot', { X: i % 3, Y: i % 2, A: i }])]));
  await quick('Grad', { 2: { name: 'Grad', shapes: knots(1e9, 3) } }, ([it]) => assert.deepStrictEqual(it.lacks, ['curve']));
  await quick('Splines', { 2: { name: 'Spline', shapes: knots(9, 200) }, 3: { name: 'Viele', shapes: uses(5000) } }, ([a, b]) => assert.ok(a.svg && !b.svg && b.lacks.includes('deep')));
  const stops = `<Section N='FillGradient'>${Array.from({ length: 20 }, (_, i) => stop(i, '#ff0000', i / 20)).join('')}</Section>`;
  await quick('Verläufe', { 2: { name: 'Verlauf', shapes: shape(5, {}, at(1, 1, 2, 2, { FillGradientEnabled: 1 }) + stops + poly(RECT)) }, 3: { name: 'Viele', shapes: uses(9000) } }, ([a, b]) => assert.ok(a.svg && !b.svg && b.lacks.includes('deep')));
  await quick('Linienzüge', { 2: { name: 'Zacken', shapes: shape(5, {}, at(1, 1, 2, 2, { Rounding: 0.01, LinePattern: 1 }) + geo([['MoveTo', { X: 0, Y: 0 }], ['PolylineTo', { X: 2, Y: 0, A: `POLYLINE(0,0,${Array.from({ length: 3000 }, (_, i) => `${i / 3000},${i % 2}`).join(',')})` }]])) }, ...Object.fromEntries(Array.from({ length: 90 }, (_, i) => [i + 3, { name: 'V' + i, shapes: uses(8) }])) },
    (items) => assert.ok(items[0].svg && items.at(-1).lacks.includes('deep')));
  await quick('Ellipsen', { 2: { name: 'Ellipsen', shapes: shape(5, {}, at(1, 1, 2, 2) + geo(Array.from({ length: 5000 }, () => ['Ellipse', { X: 1, Y: 1, A: 2, B: 1, C: 1, D: 2 }]))) }, 3: { name: 'Viele', shapes: uses(2000) }, 4: { name: 'Danach', shapes: label('x') } },
    (items) => assert.ok(!items[1].svg && items[1].lacks.includes('deep') && items[2].svg, 'zu viele Stücke'));
  await assert.rejects(readStencil(new ArrayBuffer(100)), 'kein Archiv');
  await assert.rejects(load([{ name: 'x.txt', data: 'x' }]), 'kein Visio');
  await assert.rejects(readStencil({ byteLength: LIMITS.file + 1 }), (e) => e.tooLarge);
  const parts = sample({ pages: [], masters: { 2: { name: 'Gut', shapes: shape(5, {}, at(1, 1, 2, 2) + poly(RECT)) }, 4: { name: 'Kaputt', shapes: '' }, 6: { name: 'Auch gut', shapes: shape(5, {}, at(1, 1, 2, 2) + poly(RECT)) } } });
  parts.find((p) => p.name === 'visio/masters/master4.xml').data = '<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>';
  const rest = async (buffer) => assert.deepStrictEqual((await readStencil(buffer)).items.map((i) => [i.name, !!i.svg, i.lacks.join()]), [['Gut', true, ''], ['Kaputt', false, 'broken'], ['Auch gut', true, '']], 'eine kaputte Schablone hält die anderen nicht auf');
  await rest(await (await writeZip(parts)).arrayBuffer());
  // Dasselbe mit zerstörten gepackten Daten statt ungültigem XML
  const bytes = Buffer.from(await (await writeZip(parts)).arrayBuffer()), head = bytes.indexOf('visio/masters/master4.xml');
  bytes.fill(0xff, head + 25, head + 25 + bytes.readUInt32LE(head - 30 + 18));
  await rest(new Uint8Array(bytes).buffer);
  // Eine Schablone verwendet eine kaputte, eine gute und eine leere: Das Gute bleibt, gemeldet wird nur Kaputtes
  const user = (ids) => group(5, at(1, 1, 2, 2), ids.map((id, i) => `<Shape ID='${i + 10}' Type='Shape' Master='${id}'/>`).join(''));
  const square = shape(5, {}, at(1, 1, 2, 2) + poly(RECT)), web = sample({ pages: [], masters: { 1: { name: 'A', shapes: user([4, 5]) }, 2: { name: 'B', shapes: user([5, 4]) }, 3: { name: 'C', shapes: user([5, 6]) }, 4: { name: 'Kaputt', shapes: '' }, 5: { name: 'Gut', shapes: square }, 6: { name: 'Leer', shapes: '' } } });
  web.find((p) => p.name === 'visio/masters/master4.xml').data = '<a';
  assert.deepStrictEqual((await load(web)).items.map((i) => [i.name, !!i.svg, i.lacks.join()]), [['A', true, 'broken'], ['B', true, 'broken'], ['C', true, ''], ['Kaputt', false, 'broken'], ['Gut', true, ''], ['Leer', false, '']]);
  const long = Array.from({ length: 3000 }, (_, i) => [i / 3000, i % 2]);
  const started = Date.now();
  const huge = await read(Object.fromEntries(Array.from({ length: 120 }, (_, i) => [i + 1, { name: 'M' + i, shapes: shape(5, {}, at(1, 1, 2, 2, { LinePattern: 1 }) + poly(long)) }])));
  assert.ok(huge.items.length === 120 && huge.items[0].svg && Date.now() - started < 30000, `große Datei in ${Date.now() - started} ms`);
  const { items: far } = await read({ 2: { name: 'Weit', shapes: shape(5, {}, at(1e300, 1, 1e308, 2) + poly(RECT)) } });
  assert.ok(!far[0].svg || !/NaN|Infinity/.test(far[0].svg));
  await require('./stencil-old-cases')();
  console.log('Visio-Schablonen: bestanden');
};
