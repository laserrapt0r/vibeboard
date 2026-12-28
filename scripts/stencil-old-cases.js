'use strict';
// Prüft Schablonen im älteren Format (.vss, public/js/vss-read.js) und eingebettete Metadateien (public/js/emf-svg.js) mit selbst gebauten Dateien
const assert = require('assert');
const { sample, shape: xshape, cells, geo, RECT } = require('./vsdx-samples');
const B = require('./vss-samples');
const { cleanSvg } = require('../lib/svg-clean');

const { u8, u16, i16, u32, i32, f32, f64, cat, wide, val, rec, vss, place, fill, line, row, outline, box, shape, children, words, emr, emf, plus, cmd } = B;
const near = (a, b, m, d = 0.02) => assert.ok(Math.abs(a - b) <= d, `${m}: ${a} statt ${b}`);
// Wiederholbarer Zufall
const dice = (seed) => () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 8) / 2 ** 24;

module.exports = async function cases() {
  const { readStencil } = await import('../public/js/stencil-svg.js');
  const { isOld, streamOf, unpack } = await import('../public/js/vss-read.js');
  const { drawEmf, isEmf, gradientOf } = await import('../public/js/emf-svg.js');
  const { writeZip } = await import('../public/js/zip.js');
  const whole = (b) => new Uint8Array(b).buffer;
  const good = (items) => {
    for (const it of items) {
      if (!it.svg) continue;
      assert.ok(!/NaN|Infinity|undefined/.test(it.svg), it.svg.slice(0, 300));
      assert.ok(cleanSvg(it.svg).nodes.length, 'der Server nimmt die Zeichnung an');
    }
    return items;
  };
  const read = async (spec) => good((await readStencil(whole(vss(spec)))).items);
  const one = async (kids, more = {}) => (await read({ masters: [{ name: 'Probe', shapes: [shape(3, [place(1, 1, 2, 2), ...kids])], page: more.page }], ...more }))[0];
  const readX = async (parts) => good((await readStencil(await (await writeZip(parts)).arrayBuffer())).items);
  const paths = (it) => [...it.svg.matchAll(/<path d="([^"]*)"([^>]*)/g)].map((m) => ({ d: m[1], look: m[2] }));

  /* ---- Entpacken und Verbunddatei ---- */
  const rand = dice(7), plain = Buffer.from(Array.from({ length: 6000 }, (_, i) => (i % 700 < 500 ? 'Visio 2003 '.charCodeAt(i % 11) : rand() * 256)));
  assert.ok(B.pack(plain).length < plain.length * 0.7 && plain.equals(Buffer.from(unpack(B.pack(plain), () => {}))), 'gepackt und entpackt');
  assert.ok(Buffer.from(unpack(B.pack(Buffer.alloc(50)), () => {})).equals(Buffer.alloc(50)));
  let asked = 0;
  assert.throws(() => unpack(B.pack(plain), (n) => {
    asked = n;
    throw new Error('voll');
  }), /voll/);
  assert.strictEqual(asked, plain.length, 'die Größe steht fest, bevor Speicher belegt wird');
  for (const scatter of [false, true]) assert.ok(plain.equals(Buffer.from(streamOf(whole(B.compound(plain, { scatter })), 'VisioDocument'))), 'Strom aus Sektoren');
  assert.strictEqual(streamOf(whole(B.compound(plain, { name: 'Workbook' })), 'VisioDocument'), null);
  assert.ok(isOld(whole(B.compound(plain))) && !isOld(new ArrayBuffer(3)) && !isOld(whole(plain)));

  /* ---- Dieselbe Zeichnung in beiden Formaten ergibt dasselbe SVG ---- */
  const at = (PinX, PinY, Width, Height, more = {}) => cells({ PinX, PinY, Width, Height, LocPinX: Width / 2, LocPinY: Height / 2, Angle: 0, LinePattern: 0, ...more });
  const rows = (list) => geo(list.map(([t, X, Y, A, C, D, E]) => [t, Object.fromEntries(Object.entries({ X, Y, A, B: C, C: D, D: E }).filter(([, v]) => v !== undefined))]));
  const RECTS = (w, h) => rows([['MoveTo', 0, 0], ['LineTo', w, 0], ['LineTo', w, h], ['LineTo', 0, h], ['LineTo', 0, 0]]);
  const letters = `<Section N='Character'><Row IX='0'>${cells({ Font: 33, Color: '#112233', Style: 1, Size: 0.2 })}</Row></Section><Section N='Paragraph'><Row IX='0'>${cells({ HorzAlign: 0 })}</Row></Section>`;
  const [wanted, plainWanted] = await readX(sample({ pages: [], masters: {
    1: { name: 'Gerät', shapes: `<Shape ID='5' Type='Group'>${at(5, 5, 4, 2)}<Shapes>${[
      xshape(6, {}, at(1, 1, 2, 2, { FillForegnd: '#ff0000', FillBkgnd: '#0000ff', FillPattern: 28 }) + RECTS(2, 2)),
      xshape(7, {}, at(3, 1, 2, 1, { FillForegnd: '#00ff00', FlipX: 1, Angle: 0.5, LinePattern: 2, LineColor: '#123456', LineWeight: 0.05 }) + rows([['MoveTo', 0, 0], ['ArcTo', 2, 0, 0.3], ['EllipticalArcTo', 0, 0, 1, 1, 0, 1]])),
      xshape(8, {}, at(2, 1, 1, 1, { FillForegnd: '#abcdef' }) + rows([['Ellipse', 0.5, 0.5, 1, 0.5, 0.5, 1]]) + letters + '<Text>Größe</Text>'),
    ].join('')}</Shapes></Shape>` },
    2: { name: 'Zweite', shapes: xshape(5, {}, at(1, 1, 2, 2, { FillForegnd: '#ff0000' }) + RECTS(2, 2)) },
  } }));
  // Die Gruppe nennt ihre Kinder in anderer Reihenfolge, als sie in der Datei stehen
  const none = line('#000000', 0.01, 0);
  const device = { name: 'Gerät', tags: 'Router, Schrank;Netz', shapes: [
    shape(8, [place(2, 1, 1, 1), fill('#abcdef'), none, outline([row('ellipse', 0.5, 0.5, 1, 0.5, 0.5, 1)]), ...words('Größe', [[5, 2, '#112233', 1, 0.2]], [[5, 0]])], { up: 5 }),
    shape(5, [place(5, 5, 4, 2), children(6, 7, 8)], { type: 0x47 }),
    shape(7, [place(3, 1, 2, 1, { flipX: 1, angle: 0.5 }), fill('#00ff00'), line('#123456', 0.05, 2), outline([row('move', 0, 0), row('arc', 2, 0, 0.3), row('oval', 0, 0, 1, 1, 0, 1)])], { up: 5 }),
    shape(6, [place(1, 1, 2, 2), fill('#ff0000', '#0000ff', 28), none, box(2, 2)], { up: 5 }),
  ] };
  const second = { name: 'Zweite', shapes: [shape(3, [place(1, 1, 2, 2), fill('#ff0000'), none, box(2, 2)])] };
  assert.ok(/linearGradient/.test(wanted.svg) && /<text/.test(wanted.svg) && /dasharray/.test(wanted.svg) && !wanted.lacks.includes('broken'));
  for (const version of [6, 11]) {
    for (const packed of [false, true]) {
      for (const lists of [false, true]) {
        const got = await read({ version, packed, lists, scatter: lists, faces: [[2, 'Times New Roman']], masters: [device, second] }), what = `Fassung ${version}${packed ? ', gepackt' : ''}${lists ? ', Listen' : ''}`;
        assert.deepStrictEqual(got.map((i) => [i.name, i.tags]), [['Gerät', 'Router Schrank Netz'], ['Zweite', '']], what);
        assert.deepStrictEqual([got[0].svg, got[1].svg], [wanted.svg, plainWanted.svg], what);
        assert.deepStrictEqual([got[0].lacks, got[1].lacks], [wanted.lacks, []], what);
      }
    }
  }
  // Reihenfolge der Schablonen aus der Liste der Datei
  assert.deepStrictEqual((await read({ masters: [device, second], order: [2, 1] })).map((i) => i.name), ['Zweite', 'Gerät']);

  /* ---- Füllungen: 25 bis 40 sind Verläufe ---- */
  for (let p = 2; p <= 41; p++) {
    const it = await one([fill('#ff0000', '#0000ff', p), none, box(2, 2)]);
    assert.strictEqual(/Gradient id/.test(it.svg), p >= 25 && p <= 40, `Füllmuster ${p}`);
    assert.strictEqual(it.lacks.includes('pattern'), p < 25 || p === 35 || p > 40, `Füllmuster ${p} meldet, was fehlt`);
  }
  assert.ok(/fill="#ff0000"[^>]* fill-opacity="0.498"/.test((await one([fill('#ff0000', '#ffffff', 1, 128), none, box(2, 2)])).svg), 'halb durchsichtig');

  /* ---- Splines und Linienzüge: eigene Punktliste oder gespeicherte Formel ---- */
  const nurbs = (b, id) => rec(0xc3, cat(val(2, 0), f64(0, 1, 0, 1), u8(0), b), [], { id });
  const knots = cat(f64(1), u16(3), u8(0, 0), u32(2), f64(0, 0.5, 0, 1, 1, 0.5, 0, 1));
  const viaList = [outline([row('move', 0, 0), nurbs(cat(u8(0x8a), Buffer.alloc(3), u32(9), Buffer.alloc(8))), row('line', 0, 0)]), rec(0xd1, cat(u8(0x82), Buffer.alloc(15), knots), [], { id: 9 })];
  const block = (cell, b) => cat(u32(6 + b.length), u8(2, cell), b);
  const viaBlock = [outline([row('move', 0, 0), nurbs(cat(Buffer.alloc(10), block(2, u8(1, 2, 3)), block(6, cat(u8(0x8a), knots)))), row('line', 0, 0)])];
  const nums = (...v) => v.map((x) => (Number.isInteger(x) ? cat(u8(0x62), u16(x)) : cat(u8(0x20), f64(x))));
  const viaNumbers = [outline([row('move', 0, 0), nurbs(cat(Buffer.alloc(10), block(6, cat(nums(1, 3, 0, 0, 0, 0.5, 0, 1, 1, 0.5, 0, 1))))), row('line', 0, 0)])];
  const spline = (await readX(sample({ pages: [], masters: { 1: { name: 'S', shapes: xshape(5, {}, at(1, 1, 2, 2, { FillForegnd: '#ff0000' }) + geo([['MoveTo', { X: 0, Y: 0 }], ['NURBSTo', { X: 2, Y: 0, A: 0, B: 1, C: 0, D: 1, E: 'NURBS(1,3,0,0,0,0.5,0,1,1,0.5,0,1)' }], ['LineTo', { X: 0, Y: 0 }]])) } } })))[0];
  assert.ok(/C/.test(paths(spline)[0].d));
  for (const [what, kids] of Object.entries({ viaList, viaBlock, viaNumbers })) for (const version of [6, 11]) {
    const it = await one([fill('#ff0000'), none, ...kids], { version });
    assert.deepStrictEqual([it.svg, it.lacks], [spline.svg, []], what);
  }
  const zigzag = (b) => rec(0xc1, cat(val(2, 0), u8(0), b)), dots = cat(u8(0, 0), u32(2), f64(0.25, 1, 0.75, 1));
  for (const kids of [
    [outline([row('move', 0, 0), zigzag(cat(u8(0x8b), Buffer.alloc(3), u32(4)))]), rec(0xd1, cat(u8(0x80), Buffer.alloc(15), dots), [], { id: 4 })],
    [outline([row('move', 0, 0), zigzag(cat(Buffer.alloc(10), block(2, cat(nums(0, 0, 0.25, 1, 0.75, 1)))))])],
  ]) {
    const it = await one([line('#000000'), ...kids]);
    assert.strictEqual((paths(it)[0].d.match(/L/g) || []).length, 3, `Linienzug ${it.svg}`);
  }
  const lostList = await one([line('#000000'), outline([row('move', 0, 0), nurbs(cat(u8(0x8a), Buffer.alloc(3), u32(77), Buffer.alloc(8)))])]);
  assert.ok(lostList.svg && lostList.lacks.includes('curve'), 'fehlende Punktliste wird gemeldet');
  // Spline aus einzelnen Zeilen
  const single = await one([line('#000000'), outline([row('move', 0, 0), rec(0xa5, cat(val(0, 1), f64(0, 0, 1), u8(3))), rec(0xa6, cat(val(2, 1), f64(0))), rec(0xa6, cat(val(2, 0), f64(0)))])]);
  assert.ok(/C/.test(paths(single)[0].d) && !single.lacks.length, 'Spline aus einzelnen Zeilen');
  const ordered = await one([line('#000000'), outline([row('line', 2, 2), row('line', 2, 0), row('move', 0, 0)], 0, { order: [4, 3, 2] })]);
  assert.strictEqual(paths(ordered)[0].d.replace(/[^A-Z]/g, ''), 'MLL', 'Zeilen in der Reihenfolge der Liste');
  assert.strictEqual((await one([fill('#ff0000'), none, box(2, 2, 4)])).svg, null, 'verborgener Umriss');
  assert.ok(!/stroke=/.test((await one([fill('#ff0000'), line('#000000'), box(2, 2, 2)])).svg) && /fill="none"/.test((await one([fill('#ff0000'), line('#000000'), box(2, 2, 1)])).svg), 'ohne Linie, ohne Füllung');

  /* ---- Vorlagen, Ebenen, Texte mit Feldern, Schablone in Schablone ---- */
  const styled = await read({ styles: [[1, [fill('#00ff00'), none]], [2, [], [1, 1, 1]]], masters: [{ name: 'V', shapes: [shape(3, [place(1, 1, 2, 2), box(2, 2)], { fill: 2, line: 2 })] }] });
  assert.ok(/fill="#00ff00"/.test(styled[0].svg) && !/stroke=/.test(styled[0].svg), `Vorlage einer Vorlage ${styled[0].svg}`);
  const layer = (on) => rec(0x6f, Buffer.alloc(8), [rec(0xa8, cat(Buffer.alloc(14), u8(on ? 1 : 0)), [], { id: 0 })]);
  const member = rec(0xa7, ({ text }) => cat(Buffer.alloc(13), u8(2), text('0')));
  for (const version of [6, 11]) for (const on of [true, false]) assert.strictEqual(!!(await one([member, fill('#ff0000'), none, box(2, 2)], { version, page: [layer(on)] })).svg, on, 'verborgene Ebene');
  const field = (kind, b) => rec(0xa1, cat(Buffer.alloc(7), u8(kind), b));
  const fields = (...f) => [rec(0x2d, ({ text }) => text('Etage'), [], { id: 5 }), rec(0x66, Buffer.alloc(8), f)];
  const named = async (sign, ...f) => one([fill('#ff0000'), none, box(2, 2), rec(0x0e, ({ text }) => cat(Buffer.alloc(8), text(`A${sign}B`))), ...fields(...f)]);
  assert.ok(/>AEtageB</.test((await named('\x1e', field(0xe8, u32(5, 0)))).svg), 'Feld mit Text');
  const metered = await named('\x1e', field(0x20, f64(12.345)));
  assert.ok(/>A12.35B</.test(metered.svg) || />A12.34B</.test(metered.svg), 'Feld mit Zahl');
  assert.ok((await named('\x1e', field(0x99, f64(1)))).lacks.includes('text'), 'Unlesbares Feld wird gemeldet');
  const script = await one([fill('#ff0000'), none, box(2, 2), ...words('<script>alert(1)</script>&"')]);
  assert.ok(!/<script/.test(script.svg) && /&lt;script/.test(script.svg));
  const inner = await read({ masters: [second, { name: 'Außen', shapes: [shape(3, [place(2, 2, 1, 1)], { master: 1 }), shape(4, [place(5, 2, 1, 1)], { master: 1, part: 3 })] }, { name: 'Selbst', shapes: [shape(3, [place(1, 1, 2, 2), children(4)], { type: 0x47 }), shape(4, [place(1, 1, 2, 2)], { up: 3, master: 3 })] }] });
  assert.strictEqual(paths(inner[1]).length, 2, 'Formen aus einer anderen Schablone');
  assert.ok(paths(inner[1]).every((p) => /#ff0000/.test(p.look)));

  /* ---- Fassungen und Beschädigtes ---- */
  for (const v of [2, 5, 7, 12]) await assert.rejects(readStencil(whole(vss({ masters: [second], stream: (b) => {
    b[0x1a] = v;
    return b;
  } }))), (e) => e.oldVersion === true);
  await assert.rejects(readStencil(whole(B.compound(plain, { name: 'Workbook' }))));
  await assert.rejects(readStencil(whole(B.compound(plain).subarray(0, 700))));
  for (const packed of [false, true]) {
    const items = await read({ packed, masters: [second, { name: 'Kaputt', raw: () => u32(0xfffffff0, 1, 2, 3) }, { name: 'Danach', shapes: second.shapes }] });
    assert.deepStrictEqual(items.map((i) => [i.name, !!i.svg, i.lacks.join()]), [['Zweite', true, ''], ['Kaputt', false, 'broken'], ['Danach', true, '']], 'eine kaputte Schablone hält die anderen nicht auf');
  }

  /* ---- Metadateien ---- */
  const play = (records, frame = [1, 0, 0, 1, 0, 0], budget = 6e6) => {
    const got = { items: [], lacks: new Set(), spent: 0 };
    const spend = (n) => {
      if ((got.spent += n) > budget) throw new Error('Budget');
    };
    got.ok = drawEmf(new Uint8Array(emf(records)), { box: frame.map((v, i) => v * [1000, 1, 1, 500, 1, 1][i]), out: (i) => got.items.push(i), lacks: got.lacks, spend, part: spend });
    return got;
  };
  const ends = (it) => it.paths.flatMap((p) => [p.from, ...p.segs.map((s) => s.at(-1))]).map((p) => p.map((v) => Math.round(v * 100) / 100));
  const brush = (id, c) => [emr(39, u32(id, 0, c, 0)), emr(37, u32(id))], pen = (id, c, w, style = 0) => [emr(38, u32(id, style), i32(w, 0), u32(c)), emr(37, u32(id))], BOUNDS = i32(0, 0, 0, 0);
  assert.ok(isEmf(emf([])) && !isEmf(Buffer.alloc(200)) && !isEmf(null));
  const basic = play([...brush(1, 0x0000ff), ...pen(2, 0xff0000, 4), emr(43, i32(100, 100, 300, 200))]);
  assert.deepStrictEqual([basic.ok, basic.items.length, ends(basic.items[0]).slice(0, 4), basic.items[0].fill.color, basic.items[0].stroke.color], [true, 1, [[100, 100], [300, 100], [300, 200], [100, 200]], '#ff0000', '#0000ff']);
  near(basic.items[0].stroke.width, 4, 'Strichbreite');
  // Fenster und Sichtfeld, gespeicherte Zustände, Weltmatrix
  const mapped = play([emr(17, u32(8)), emr(33), emr(9, i32(100, 100)), emr(11, i32(1000, 500)), emr(35, f32(1, 0, 0, 1, 10, 0)), emr(43, i32(0, 0, 10, 10)), emr(34, i32(-1)), emr(43, i32(0, 0, 10, 10))]);
  assert.deepStrictEqual(mapped.items.map((i) => ends(i)[2]), [[200, 50], [10, 10]]);
  const lines = play([...pen(1, 0, 1), emr(27, i32(5, 5)), emr(54, i32(50, 5)), emr(54, i32(50, 60)), emr(3, BOUNDS, u32(3), i32(0, 0, 10, 0, 10, 10)), emr(87, BOUNDS, u32(3), i16(0, 0, 10, 0, 10, 10)), emr(88, BOUNDS, u32(3), i16(1, 1, 2, 2, 3, 3)), emr(90, BOUNDS, u32(2, 4, 2, 2), i16(0, 0, 1, 1, 5, 5, 6, 6))]);
  assert.deepStrictEqual(lines.items.map((i) => [i.paths.length, i.paths[0].closed, !!i.fill]), [[1, false, false], [1, false, false], [1, true, true], [1, false, false], [1, false, false], [2, false, false]]);
  assert.deepStrictEqual(ends(lines.items[1])[0], [50, 5], 'der Stift bleibt, wo die Linie endete');
  const path = play([...brush(1, 0xff), emr(59), emr(27, i32(0, 0)), emr(54, i32(100, 0)), emr(54, i32(100, 100)), emr(61), emr(60), emr(67, u32(1)), emr(43, i32(0, 0, 500, 500))]);
  assert.ok(path.items.length === 1 && path.items[0].clip?.paths.length === 1, 'Ausschnitt aus einem Pfad');
  const round = play([emr(42, i32(0, 0, 100, 50)), emr(47, i32(0, 0, 100, 100, 100, 50, 50, 0)), emr(44, i32(0, 0, 100, 100, 20, 20))]);
  assert.ok(round.items.every((i) => i.paths[0].closed && i.paths[0].segs.some((s) => s.length === 3)));
  assert.strictEqual(round.items[1].paths[0].segs.length, 2, 'Viertel eines Kreises');
  const font = emr(82, u32(5), i32(-40, 0, 0, 0, 700), u8(0, 0, 0, 0, 0, 0, 0, 0), wide('Arial'.padEnd(32, '\0'))), said = wide('Hallo');
  const label = play([font, emr(37, u32(5)), emr(22, u32(24)), emr(24, u32(0x00ff00)), emr(84, BOUNDS, u32(1), f32(1, 1), i32(100, 200), u32(5, 76, 0), i32(0, 0, 0, 0), u32(0), said)]);
  assert.deepStrictEqual([label.items[0].glyphs, label.items[0].bold, label.items[0].color, label.items[0].at.map(Math.round)], ['Hallo', true, '#00ff00', [100, 200]]);
  // Pixelbilder entfallen, gleichmäßige Verläufe daraus bleiben als Verlauf
  const dib = (w, h, pixel) => {
    const step = Math.ceil((w * 3) / 4) * 4, bits = Buffer.alloc(step * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) u8(...[...pixel(x, y)].reverse()).copy(bits, (h - 1 - y) * step + x * 3);
    return emr(81, BOUNDS, i32(0, 0, 0, 0, w, h), u32(80, 40, 120, bits.length, 0, 0xcc0020), i32(200, 100), u32(40), i32(w, h), u16(1, 24), u32(0, bits.length, 0, 0, 0, 0), bits);
  };
  const ramp = play([dib(16, 8, (x) => [x * 16, 0, 255 - x * 16])]), noise = play([dib(16, 16, (x, y) => ((x * 7 + y * 13) % 5 ? [0, 0, 0] : [255, 255, 255]))]);
  assert.ok(ramp.items[0].fill.stops.length > 2 && !ramp.lacks.has('picture'));
  assert.ok(ramp.items[0].fill.line[1][0] > ramp.items[0].fill.line[0][0] && ramp.items[0].fill.stops[0].color.endsWith('ff') === false);
  assert.deepStrictEqual([noise.items.length, [...noise.lacks]], [0, ['picture']], 'ein Foto wird nicht zum Verlauf');
  assert.deepStrictEqual(gradientOf(8, 8, () => [10, 20, 30]), { color: '#0a141e', clear: 0 });
  const vertex = (x, y, r) => cat(i32(x, y), u16(r, 0, 0, 0));
  const ramped = play([emr(118, BOUNDS, u32(2, 1, 0), vertex(0, 0, 0xff00), vertex(100, 50, 0), u32(0, 1))]);
  assert.deepStrictEqual(ramped.items[0].fill.line.map((p) => p.map(Math.round)), [[0, 0], [100, 0]], 'Verlauf von links nach rechts');

  // EMF+: Zählt statt der einfachen Fassung daneben
  const start = cmd(0x4001, 1, u32(0xdbc01002, 0, 96, 96)), color = (a, r, g, b) => u8(b, g, r, a), V = 0xdbc01002;
  const dual = play([plus(start, cmd(0x4030, 2, f32(1)), cmd(0x400a, 0x8000, color(128, 255, 0, 0), u32(1), f32(10, 10, 100, 50))), emr(43, i32(0, 0, 10, 10)), plus(cmd(0x4004, 0)), emr(43, i32(0, 0, 20, 20)), plus(cmd(0x400a, 0xc000, color(255, 0, 255, 0), u32(1), i16(0, 0, 5, 5)))]);
  assert.deepStrictEqual(dual.items.map((i) => ends(i)[2]), [[110, 60], [20, 20], [5, 5]], 'einfache Datensätze gelten nur nach GetDC');
  near(dual.items[0].fill.clear, 0.5, 'Deckkraft', 0.01);
  const figure = cat(u32(V, 4, 0), f32(0, 0, 100, 0, 100, 100, 0, 100), u8(0, 1, 1, 0x81)), blue = cat(u32(V, 0), color(255, 0, 0, 255));
  const drawn = play([plus(start, cmd(0x4008, 0x301, figure), cmd(0x4008, 0x102, blue), cmd(0x4014, 1, u32(2)), cmd(0x4008, 0x203, u32(V, 0, 0, 0), f32(3), blue), cmd(0x4015, 1, u32(3)), cmd(0x402d, 0, f32(10, 20)), cmd(0x4014, 0x8001, color(255, 1, 2, 3)))]);
  assert.deepStrictEqual(drawn.items.map((i) => [ends(i)[0], i.fill?.color, i.stroke?.width]), [[[0, 0], '#0000ff', undefined], [[0, 0], undefined, 3], [[10, 20], '#010203', undefined]]);
  // Ein Objekt, verteilt auf zwei Datensätze, und ein linearer Verlauf
  const shade = cat(u32(V, 4, 0, 0), f32(0, 0, 100, 100), color(255, 255, 0, 0), color(255, 0, 0, 255), u32(0, 0));
  const split = play([plus(start, cmd(0x4008, 0x8102, u32(shade.length), shade.subarray(0, 20)), cmd(0x4008, 0x8102, u32(shade.length), shade.subarray(20)), cmd(0x400a, 0, u32(2, 1), f32(0, 0, 100, 100)))]);
  assert.deepStrictEqual([split.items[0].fill.stops.map((s) => s.color), split.items[0].fill.line], [['#ff0000', '#0000ff'], [[0, 0], [100, 0]]]);
  const saved = play([plus(start, cmd(0x4025, 0, u32(7)), cmd(0x402e, 0, f32(2, 2)), cmd(0x4032, 0x100, f32(0, 0, 10, 10)), cmd(0x400a, 0x8000, color(255, 0, 0, 0), u32(1), f32(0, 0, 50, 50)), cmd(0x4026, 0, u32(7)), cmd(0x400a, 0x8000, color(255, 0, 0, 0), u32(1), f32(0, 0, 50, 50)))]);
  assert.deepStrictEqual(saved.items.map((i) => [ends(i)[2], !!i.clip]), [[[100, 100], true], [[50, 50], false]], 'Zustand gesichert und zurückgeholt');

  // Einheiten zählen in der Auflösung aus dem Kopf der EMF+-Fassung (hier 96), nicht in der des Geräts (hier 254)
  const paint = (...rect) => cmd(0x400a, 0x8000, color(255, 9, 9, 9), u32(1), f32(...rect));
  assert.deepStrictEqual(ends(play([plus(start, cmd(0x4030, 4, f32(1)), paint(0, 0, 1, 1))]).items[0])[2], [96, 96]);
  // Das letzte Stück eines verteilten Objekts trägt je nach Programm kein Kennzeichen mehr
  const open1 = play([plus(start, cmd(0x4008, 0x8102, u32(shade.length), shade.subarray(0, 20)), cmd(0x4008, 0x102, shade.subarray(20)), cmd(0x400a, 0, u32(2, 1), f32(0, 0, 100, 100)))]);
  assert.strictEqual(open1.items[0].fill.stops.length, 2, 'letztes Stück ohne Kennzeichen');
  // Winkel meinen den Strahl vom Mittelpunkt (100, 25): 45° liegt auf x - 100 = y - 25
  const slice = ends(play([plus(start, cmd(0x4010, 0x8000, color(255, 9, 9, 9), f32(0, 45, 0, 0, 200, 50)))]).items[0]).at(-1);
  near(slice[0] - 100, slice[1] - 25, 'Bogenende auf dem Strahl', 0.05);
  const ring = play([plus(start, cmd(0x4010, 0x8000, color(255, 9, 9, 9), f32(30, 360, 0, 0, 200, 50)))]).items[0];
  assert.deepStrictEqual(ends(ring)[1], ends(ring).at(-1), 'volle Umdrehung');
  // Farbfläche eines Textes ohne Text, Anschluss von Bögen, Striche nur an dünnen Stiften, alles löschen
  const opaque = play([emr(25, u32(0x0000ff)), emr(84, BOUNDS, u32(1), f32(1, 1), i32(0, 0), u32(0, 76, 2), i32(10, 20, 30, 40), u32(0))]);
  assert.deepStrictEqual([ends(opaque.items[0])[2], opaque.items[0].fill.color], [[30, 40], '#ff0000']);
  const joint = play([emr(27, i32(0, 0)), emr(55, i32(0, 0, 100, 100, 100, 50, 50, 0)), emr(54, i32(200, 0)), emr(27, i32(0, 0)), emr(41, i32(100, 100), u32(50), f32(0, 90)), emr(54, i32(0, 0))]);
  assert.deepStrictEqual(joint.items.map((i) => [ends(i)[0], ends(i).at(-1)]), [[[0, 0], [50, 0]], [[50, 0], [200, 0]], [[0, 0], [100, 50]], [[100, 50], [0, 0]]]);
  const area = play([...brush(1, 0xff), emr(71, BOUNDS, u32(64, 1, 32, 1, 2, 32), BOUNDS, i32(0, 0, 10, 10, 20, 20, 30, 40))]);
  assert.deepStrictEqual([area.items[0].paths.length, ends(area.items[0]).at(-3), area.lacks.size], [2, [30, 20], 0], 'Bereich aus Rechtecken');
  assert.deepStrictEqual([1, 5].map((w) => !!play([...pen(1, 0, w, 1), emr(43, i32(0, 0, 9, 9))]).items[0].stroke.dash), [true, false]);
  assert.deepStrictEqual(ends(play([plus(start, cmd(0x4009, 0, color(255, 1, 2, 3)))]).items[0])[2], [1000, 500]);
  // Ein Behälter behält seinen äußeren Ausschnitt, auch wenn der Inhalt den eigenen aufhebt
  const kept = play([plus(start, cmd(0x4032, 0, f32(0, 0, 10, 10)), cmd(0x4028, 0, u32(3)), cmd(0x4031, 0), paint(0, 0, 500, 300), cmd(0x4029, 0, u32(3)), cmd(0x4031, 0), paint(0, 0, 5, 5))]);
  assert.deepStrictEqual(kept.items.map((i) => !!i.clip), [true, false]);
  // Zentrierter Text. Was nicht gezeichnet wird, steht in lacks.
  const typeface = cat(u32(V), f32(20), u32(2, 0, 0, 5), wide('Arial')), centered = cat(u32(V, 0, 0, 1, 1), Buffer.alloc(40));
  const middle = play([plus(start, cmd(0x4008, 0x601, typeface), cmd(0x4008, 0x702, centered), cmd(0x401c, 0x8001, color(255, 0, 0, 0), u32(2, 2), f32(100, 100, 200, 60), wide('Ja')))]).items[0];
  assert.deepStrictEqual([middle.align, Math.round(middle.at[0])], ['center', 200]);
  for (const [r, want] of [[emr(72, BOUNDS, u32(0, 0)), 'part'], [emr(97, Buffer.alloc(40)), 'text'], [plus(start, cmd(0x4017, 0, Buffer.alloc(20))), 'part'], [plus(start, cmd(0x4008, 0x203, u32(V, 0, 2, 0), f32(3), u32(0x12), blue), cmd(0x400f, 3, f32(0, 0, 9, 9))), 'arrow']]) assert.deepStrictEqual([...play([r]).lacks], [want]);

  // In einer Schablone: Lage und Größe im Rahmen der Form
  const picture = (b, w = 2, h = 1, more = []) => ({ ...shape(3, [place(1, 1, w, h), rec(0x98, cat(val(0, 0, w, h))), { type: 0x0c, raw: b, data: b, kids: [], id: 9 }, ...more], { type: 0x4e }) });
  const metafile = emf([...brush(1, 0x0000ff), ...pen(2, 0, 0, 5), emr(43, i32(0, 0, 1000, 500)), ...brush(3, 0xff0000), emr(43, i32(500, 0, 1000, 250))]);
  for (const version of [6, 11]) for (const packed of [false, true]) {
    const [it] = await read({ version, packed, masters: [{ name: 'Bild', shapes: [picture(metafile)] }] });
    assert.deepStrictEqual(it.lacks, [], it.svg);
    assert.ok(/viewBox="0 0 100 50"/.test(it.svg) && paths(it).length === 2 && /#0000ff/.test(paths(it)[1].look) && /^M50 0/.test(paths(it)[1].d), `Lage in der Form ${it.svg}`);
  }
  const [xml] = await readX(sample({ pages: [], masters: { 1: { name: 'Bild', shapes: `<Shape ID='6' Type='Foreign'>${at(1, 1, 2, 1, { ImgOffsetX: 0, ImgOffsetY: 0, ImgWidth: 2, ImgHeight: 1 })}<ForeignData ForeignType='EnhMetaFile'><Rel r:id='rId1'/></ForeignData></Shape>`, rels: [['rId1', 'image', '../media/image1.emf']] } }, extra: [{ name: 'visio/media/image1.emf', data: metafile }] }));
  assert.deepStrictEqual([xml.svg, xml.lacks], [(await read({ masters: [{ name: 'Bild', shapes: [picture(metafile)] }] }))[0].svg, []], 'in .vssx dasselbe Bild');
  const [bitmap] = await read({ masters: [{ name: 'Pixel', shapes: [picture(Buffer.concat([u8(0x89, 0x50, 0x4e, 0x47), Buffer.alloc(300)]))] }] });
  assert.deepStrictEqual([bitmap.svg, bitmap.lacks], [null, ['picture']], 'Pixelbilder entfallen');

  // Schrift in einer gespiegelten Form bleibt lesbar und an ihrem Platz
  const sign = emf([font, emr(37, u32(5)), emr(22, u32(24)), emr(84, BOUNDS, u32(1), f32(1, 1), i32(100, 200), u32(5, 76, 0), i32(0, 0, 0, 0), u32(0), said), emr(43, i32(0, 0, 1000, 500))]);
  const mirrored = async (more) => (await read({ masters: [{ name: 'S', shapes: [{ ...shape(3, [place(1, 1, 2, 1, more), { type: 0x0c, raw: sign, kids: [], id: 9 }], { type: 0x4e }) }] }] }))[0].svg.match(/<text transform="translate\(([\d.]+) [\d.]+\) rotate\((-?[\d.]+)\)"[^>]*text-anchor="(\w+)"/).slice(1).map((v) => (Number(v) >= 0 ? String(Math.round(v)) : v));
  assert.deepStrictEqual([await mirrored({}), await mirrored({ flipX: 1 })], [['10', '0', 'start'], ['90', '0', 'end']]);

  // Scheitert ein Bild, bleibt der Rest der Schablone und der Datei
  const { deflateRawSync } = require('zlib');
  const beside = (target) => ({ name: target, shapes: `<Shape ID='5' Type='Group'>${at(1, 1, 2, 2)}<Shapes>${xshape(7, {}, at(1, 1, 2, 2, { FillForegnd: '#ff0000' }) + RECTS(2, 2))}<Shape ID='6' Type='Foreign'>${at(1, 1, 1, 1)}<ForeignData ForeignType='Bitmap'><Rel r:id='rId1'/></ForeignData></Shape></Shapes></Shape>`, rels: [['rId1', 'image', '../media/' + target]] });
  const media = (name, data) => ({ name: 'visio/media/' + name, data });
  assert.ok(deflateRawSync(Buffer.alloc(5e6)).length < 5e6 / 300);
  const crowdFile = emf(Array.from({ length: 60000 }, (_, i) => emr(43, i32(i % 900, 0, 1000, 500))));
  const partial = await (await writeZip(sample({ pages: [], masters: { 1: beside('a.bmp'), 2: beside('b.emf'), 3: beside('c.emf'), 4: beside('d.bin'), 5: { name: 'Gut', shapes: xshape(5, {}, at(1, 1, 2, 2) + RECTS(2, 2)) } }, extra: [media('a.bmp', Buffer.alloc(5e6)), media('b.emf', crowdFile), media('c.emf', metafile), media('d.bin', Buffer.alloc(5e6))] }))).arrayBuffer();
  const raw = Buffer.from(partial), spot = raw.indexOf('visio/media/c.emf');
  raw.fill(0xff, spot + 17, spot + 17 + raw.readUInt32LE(spot - 12));
  assert.deepStrictEqual(good((await readStencil(whole(raw))).items).map((i) => [i.name, !!i.svg, i.lacks.join()]), [['a.bmp', true, 'picture'], ['b.emf', true, 'deep'], ['c.emf', true, 'broken'], ['d.bin', true, 'deep'], ['Gut', true, '']]);

  /* ---- Feindliches ---- */
  const quick = async (what, job, limit = 20000) => {
    const from = Date.now(), out = await job();
    assert.ok(Date.now() - from < limit, `${what}: ${Date.now() - from} ms`);
    return out;
  };
  const calm = (buffer) => readStencil(whole(buffer)).then((r) => good(r.items), (e) => {
    assert.ok(e instanceof Error);
    return null;
  });
  // Ketten im Kreis, in der Datei und im Baum
  await quick('Sektoren im Kreis', () => calm(vss({ masters: [second], fat: (fat, at0) => {
    fat[at0(3)] = at0(0);
  } })));
  await quick('Verzeichnis im Kreis', () => calm(vss({ masters: [second], fat: (fat, at0) => {
    fat[at0(0) - 1] = at0(0) - 1;
  } })));
  const cycle = vss({ masters: [{ name: 'Kreis', raw: ({ list, store }) => {
    // Dreißig Zeiger auf die Liste selbst
    const here = store(Buffer.alloc(0)).at, make = () => list(Array.from({ length: 30 }, () => cat(u32(0x47, 0, here, 8 + 12 + 30 * 18), u16(0x50))));
    return make();
  } }] });
  const rounds = await quick('Zeiger im Kreis', () => calm(cycle));
  assert.ok(rounds && !rounds[0].svg, 'Zeiger im Kreis enden');
  // Tausende Formen, die auf denselben gepackten Teilstrom zeigen
  const bomb = vss({ masters: [{ name: 'Viele', raw: ({ list, store }) => {
    const at0 = store(B.pack(Buffer.alloc(3e6))), p = cat(u32(0x48, 0, at0.at, at0.length), u16(0xd2));
    return list(Array.from({ length: 5000 }, () => p));
  } }, second] });
  await quick('Entpacken ohne Ende', () => calm(bomb));
  const heavy = emf([plus(start, cmd(0x4008, 0x8102, u32(30e6), Buffer.alloc(3e6)), Array.from({ length: 200000 }, () => cmd(0x4008, 0x8102, u32(30e6))))]);
  await quick('Große Ankündigungen', () => calm(vss({ masters: [{ name: 'Groß', shapes: [picture(heavy)] }] })));
  const crowd = emf(Array.from({ length: 60000 }, (_, i) => emr(43, i32(i % 900, 0, 1000, 500))));
  const [full] = await quick('Viele Rechtecke', () => calm(vss({ masters: [{ name: 'Voll', shapes: [picture(crowd)] }] })));
  assert.ok(full.svg ? full.lacks.includes('detail') || !full.lacks.length : full.lacks.includes('deep'));
  // Metadatei, die sich selbst als Bild enthält, soweit sich das bauen lässt
  let nested = emf([emr(43, i32(0, 0, 10, 10))]);
  for (let i = 0; i < 6; i++) nested = emf([plus(start, cmd(0x4008, 0x501, u32(V, 2, 3, nested.length), nested), ...Array.from({ length: 12 }, () => cmd(0x401a, 1, u32(0, 2), f32(0, 0, 1000, 500, 0, 0, 900, 400))))]);
  assert.ok((await quick('Bild im Bild', async () => play([nested.subarray(108, -20)]))).lacks.has('picture'), 'die Tiefe ist begrenzt');

  // Viele Zeiger auf dieselbe Stelle, Listen mit vielen Formen: Der Aufwand wächst nicht mit dem Quadrat und zählt jedes Mal
  const to = (type, p, format) => cat(u32(type, 0, p.at, p.length), u16(format)), many = (n, x) => Array(n).fill(x);
  const crafted = (raw) => calm(vss({ masters: [{ name: 'A', raw }, second] }));
  const [flat] = await quick('Viele leere Formen', () => crafted(({ list }) => list(many(60000, cat(u32(0x48, 0, 0x40, 0), u16(0xd0))))));
  assert.ok(!flat.svg);
  await quick('Dieselben Nullen', () => crafted(({ list, store }) => list(many(20000, to(0x46, store(Buffer.alloc(1e6)), 0xd0)))));
  await quick('Dieselben Formelblöcke', () => crafted(({ list, store }) => {
    const b = Buffer.alloc(1e6);
    for (let p = 61; p + 6 <= b.length; p += 6) b[p] = 6;
    return list([to(0x48, store(list([to(0x6c, store(list(many(1000, to(0xc3, store(b), 0x40)))), 0)])), 0x50)]);
  }));
  await quick('Derselbe lange Text', () => crafted(({ list, store }) => {
    const t = store(cat(Buffer.alloc(8), wide('中'.repeat(20001))));
    return list(many(16000, to(0x48, store(list([to(0x0e, t, 0x40)])), 0x50)));
  }));
  // Ausschnitte im Wechsel, ein Verlauf mit tausend Zwischenfarben für Tausende Flächen, ein Umriss mit 199000 Punkten
  const segs = 100000, mask = cat(u32(V, segs, 0), f32(0, 0, 1000, 0, 0, 500), Buffer.alloc((segs - 3) * 8), u8(0), Buffer.alloc(segs - 1, 1)), spotAt = (i) => cmd(0x400a, 0xc000, color(255, i & 255, 9, 9), u32(1), i16(10 + (i % 200), 10 + (i % 50), 50, 50));
  const swap = emf([plus(start, cmd(0x4025, 0, u32(2)), cmd(0x4008, 0x301, mask), cmd(0x4033, 0x101), cmd(0x4025, 0, u32(1)), Array.from({ length: 1000 }, (_, i) => [cmd(0x4026, 0, u32(1)), spotAt(i), cmd(0x4026, 0, u32(2)), spotAt(i + 1)]))]);
  await quick('Ausschnitte im Wechsel', () => read({ masters: [{ name: 'W', shapes: [picture(swap)] }] }));
  const steps = 1000, rainbow = cat(u32(V, 4, 4, 0), f32(0, 0, 1000, 500), u32(0xff000000, 0xffffffff, 0, 0, steps), f32(...Array.from({ length: steps }, (_, i) => i / (steps - 1))), u32(...Array.from({ length: steps }, (_, i) => (i % 2 ? 0xffffffff : 0xff000000))));
  await quick('Verlauf mit tausend Farben', () => read({ masters: [{ name: 'F', shapes: [picture(emf([plus(start, cmd(0x4008, 0x101, rainbow), Array.from({ length: 3700 }, (_, i) => cmd(0x400a, 0x4000, u32(1, 1), i16(i % 900, i % 400, 100, 100))))]))] }] }));
  const teeth = Buffer.from(Int16Array.from({ length: 398000 }, (_, i) => (i % 2 ? (i % 4 > 1 ? 500 : 0) : (i / 2) % 1000)).buffer);
  assert.ok((await read({ masters: [second, { name: 'Z', shapes: [picture(emf([...pen(1, 0, 1), emr(87, BOUNDS, u32(199000), teeth)]))] }] }))[0].svg, 'ein riesiger Umriss kostet nicht die ganze Datei');
  const endless = await read({ masters: [{ name: 'U', shapes: [picture(emf([plus(start, cmd(0x4032, 0x100, f32(0, 0, 900, 400)), paint(10, 10, 100, 100), cmd(0x4008, 0x203, u32(V, 0, 0, 0), f32(3), blue), Array.from({ length: 25 }, () => cmd(0x402e, 0, f32(9e8, 9e8))), cmd(0x400d, 3, u32(2), f32(0, 0, 0, 0)))]))] }] });
  assert.ok(endless[0].svg && endless[0].lacks.includes('broken'), 'kein unendlich breiter Strich');

  /* ---- Beschädigte Teile: Der Rest bleibt, mit Hinweis ---- */
  for (const type of [0x16, 0xd8, 0x1a, 0x32]) {
    const [it] = await read({ masters: [second], faces: [[2, 'Times']], styles: [[1, [line('#ff0000')]]], colors: [[1, 2, 3]], stream: (b) => {
      const top = b.readUInt32LE(0x24 + 8);
      for (let p = top + 20, n = b.readInt32LE(top + 12); n > 0; n--, p += 18) if (b.readUInt32LE(p) === type) b.writeUInt32LE(0x7fffffff, p + 8);
      return b;
    } });
    assert.deepStrictEqual([!!it.svg, it.lacks], [true, ['part']], `Teil ${type} beschädigt`);
  }
  const solid = [fill('#ff0000'), none], short = (r) => one([...solid, outline([row('move', 0, 0), row('line', 2, 0), r, row('line', 0, 0)])]);
  for (const r of [rec(0x99, cat(val(2, 2))), rec(0x8b, Buffer.alloc(9)), rec(0xc1, cat(val(2, 2), Buffer.alloc(20)))]) assert.deepStrictEqual((await short(r)).lacks, ['curve'], 'unlesbare Zeile im Umriss');
  const looped = await read({ masters: [{ name: 'K', shapes: [shape(3, [place(1, 1, 2, 2), ...solid, box(2, 2)]), shape(4, [place(1, 1, 1, 1), ...solid, box(1, 1)], { up: 5 }), shape(5, [place(1, 1, 1, 1), ...solid, box(1, 1)], { up: 4 })] }] });
  assert.deepStrictEqual([!!looped[0].svg, looped[0].lacks], [true, ['broken']], 'Gruppen im Kreis');
  assert.ok(/>ab</.test((await one([...solid, box(2, 2), ...words('a\ud800b')])).svg), 'halbe Zeichen entfallen');
  const tiny = play([font, emr(37, u32(5)), emr(22, u32(24)), emr(108, i32(100, 200), u32(5, 0x100, 1), f32(1, 1), said), emr(108, i32(100, 200), u32(5, 0x300, 1), f32(1, 1), Buffer.from('Hallo'))]);
  assert.deepStrictEqual([tiny.items.map((i) => i.glyphs), tiny.lacks.size], [['Hallo', 'Hallo'], 0], 'kurzer Text');

  // Zufällig verändert: Es endet immer, mit einer brauchbaren Zeichnung oder einem Fehler. Verändert wird der Strom, nicht nur die Verbunddatei.
  const throwDice = dice(20261228), pick = (n) => Math.floor(throwDice() * n), odd = [0, 1, 0x7f, 0x80, 0xff];
  const damage = (b, from = 0) => {
    for (let i = 1 + pick(6); i > 0; i--) {
      const p = from + pick(b.length - from);
      if (pick(3)) b[p] = pick(2) ? odd[pick(5)] : pick(256);
      else b.fill(odd[pick(5)], p, Math.min(b.length, p + 4));
    }
    return b;
  };
  let read1 = 0, failed = 0;
  await quick('Beschädigte Dateien', async () => {
    for (let i = 0; i < 600; i++) {
      const spec = { version: i % 2 ? 6 : 11, lists: i % 4 > 1, packed: i % 8 > 5, faces: [[2, 'Times']], masters: [device, second, { name: 'S', shapes: [shape(3, [place(1, 1, 2, 2), ...viaList])] }, { name: 'B', shapes: [picture(metafile)] }] };
      const got = await calm(i % 5 ? vss({ ...spec, stream: (b) => damage(b, 0x24) }) : damage(vss(spec)));
      got ? read1++ : failed++;
    }
  }, 60000);
  assert.ok(read1 > 100 && failed > 5, `gelesen ${read1}, abgelehnt ${failed}`);
  await quick('Beschädigte Metadateien', async () => {
    const list = [[...pen(1, 0, 1), emr(90, BOUNDS, u32(2, 4, 2, 2), i16(0, 0, 1, 1, 5, 5, 6, 6)), font, emr(37, u32(5)), emr(84, BOUNDS, u32(1), f32(1, 1), i32(100, 200), u32(5, 76, 0), i32(0, 0, 0, 0), u32(0), said), dib(8, 8, (x) => [x * 9, 0, 0])], [plus(start, cmd(0x4008, 0x301, figure), cmd(0x4008, 0x102, shade), cmd(0x4014, 1, u32(2)), cmd(0x4008, 0x203, u32(V, 0, 0, 0), f32(3), blue), cmd(0x4015, 1, u32(3)), cmd(0x4033, 1), cmd(0x400e, 0, u32(2), f32(0, 0, 50, 50)))]];
    for (let i = 0; i < 4000; i++) {
      const got = { n: 0 }, b = damage(emf(list[i % 2]), i % 3 ? 108 : 0);
      try {
        drawEmf(new Uint8Array(b), { box: [100, 0, 0, 100, 0, 0], lacks: new Set(), spend: (n) => {
          assert.ok(n >= 0, 'Aufwand zählt nie rückwärts');
          if ((got.n += n) > 1e6) throw new Error('Budget');
        }, part: () => {}, out: (it) => assert.ok(!/NaN|Infinity/.test(JSON.stringify(it, (k, v) => (typeof v === 'number' && !Number.isFinite(v) ? 'NaN' : k === 'clip' ? undefined : v))), JSON.stringify(it).slice(0, 300)) });
      } catch (e) {
        if (e.message !== 'Budget') throw e;
      }
    }
  }, 60000);
  console.log(`Ältere Schablonen und Metadateien: bestanden (beschädigt: ${read1} gelesen, ${failed} abgelehnt)`);
};
