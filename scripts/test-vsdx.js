'use strict';
// Prüft den Visio-Import (vsdx-import-cases.js) und den Visio-Export (public/js/vsdx-export.js) ohne Browser: Umrisse, gültiges XML, Maskierung und Bestandteile der Datei.
// Bilder brauchen eine Zeichenfläche, sie prüft der Browsertest. Aufruf: npm run test:vsdx [Zieldatei für die Ansicht in einem Programm]
const assert = require('assert');

require('./dom-stub');

const { parse, all } = require('./xml-read');
const value = (shape, name) => shape.kids.find((k) => k.name === 'Cell' && k.attrs.N === name)?.attrs.V;

(async () => {
  const { buildVsdx, outlineOf, subpaths } = await import('../public/js/vsdx-export.js');
  const { SHAPES } = await import('../public/js/render.js');
  const { readZip } = await import('../public/js/zip.js');
  const near = (a, b, m) => assert.ok(Math.abs(a - b) < 0.02, `${m}: ${a} statt ${b}`);

  // Bilddaten mit Überzähligem am Ende nimmt der Server an: Sie dürfen den Export nicht abbrechen
  const { dataBytes } = await import('../public/js/pptx-export.js');
  for (const s of ['iVBORw0KGg==', 'iVBORw0KGg==A', 'iVBORw0KGg', 'iVBO\nRw0KGg==', 'iVBORw0KGgAAA']) assert.strictEqual(dataBytes('data:image/png;base64,' + s)[1], 0x50, s);

  // Pfade: Halbkreis, relative Befehle, geschlossene Teilstücke, Unfug ohne Endlosschleife
  const half = subpaths('M0,5 A5,5 0 0 1 10,5')[0].segs;
  assert.strictEqual(half.length, 3);
  near(half[1][5], 5, 'Scheitel x');
  near(half[1][6], 0, 'Scheitel y');
  assert.deepStrictEqual(subpaths('m1,1 l2,0 v2 h-2 z m5,5 l1,1').map((p) => [p.closed, p.segs.at(-1)]), [[true, ['L', 1, 3]], [false, ['L', 7, 7]]]);
  for (const bad of ['', 'M', 'L L L', '1 2 3', 'M0,0 X 5', 'M0,0 Z 3 3', 'M1e999,0 L1,1']) assert.ok(Array.isArray(subpaths(bad)));
  const outlined = SHAPES.map(([k]) => k).filter((k) => {
    const paths = outlineOf(k, 200, 140);
    if (paths) assert.ok(paths.every((p) => p.segs.length > 1 && p.segs.every((s) => s.slice(1).every(Number.isFinite))), `Umriss von ${k}`);
    return paths;
  });
  console.log(`${outlined.length} von ${SHAPES.length} Formen als Umriss, übrige als Bild: ${SHAPES.map(([k]) => k).filter((k) => !outlined.includes(k)).join(' ')}`);
  for (const k of ['rect', 'roundrect', 'ellipse', 'diamond', 'cylinder', 'cloud', 'star', 'document', 'pill', 'actor', 'chevron']) assert.ok(outlined.includes(k), k + ' bleibt bearbeitbar');

  const evil = `<b>&amp; "x" ' ]]> \u0001\u000b\uffff </Text><Shape/>`;
  const els = [
    { id: 'f', type: 'frame', x: -40, y: -40, w: 900, h: 700, title: evil, fill: '#ffffff' },
    { id: 's', type: 'sticky', x: 0, y: 0, w: 200, h: 200, text: evil, fill: '#fff9b1', fontSize: 'auto', font: 'serif' },
    { id: 't', type: 'text', x: 300, y: 0, w: 300, h: 60, text: 'Fett und kursiv\nzweite Zeile', fontSize: 20, color: '#e03131', runs: [{ s: 0, e: 4, b: true, l: 'https://example.org/?a=1&b="2"' }, { s: 9, e: 15, i: true }], font: 'mono' },
    { id: 'al', type: 'text', x: 300, y: 60, w: 300, h: 30, text: 'Ausrichtung', fontSize: 14, align: '__proto__', valign: 'constructor' },
    { id: 'l', type: 'text', x: 300, y: 100, w: 300, h: 60, text: 'Böser Link', fontSize: 20, link: 'javascript:alert(1)' },
    { id: 'tb', type: 'table', x: 300, y: 200, w: 300, h: 90, rows: 2, cols: 2, cells: [['A', 'B'], [evil, '=1+1']], header: true, fontSize: 14 },
    { id: 'k1', type: 'connector', from: { x: 0, y: 300 }, to: { x: 200, y: 400 }, routing: 'straight', stroke: '#1a1a1a', strokeWidth: 2, label: evil, arrowEnd: true },
    { id: 'k2', type: 'connector', from: { id: 's' }, to: { id: 'tb' }, routing: 'curve', stroke: '#4262ff', strokeWidth: 3, dash: true, arrowEnd: 'triangle', arrowStart: 'circle' },
    { id: 'k3', type: 'connector', from: { id: 's' }, to: { id: 'weg' }, stroke: '#4262ff' },
    { id: 'k4', type: 'connector', from: { x: 0, y: 500 }, to: { x: 300, y: 600 }, routing: 'elbow', stroke: '#2f9e44', strokeWidth: 2 },
    { id: 'im', type: 'image', x: 650, y: 0, w: 60, h: 60, src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', alt: evil },
    { id: 'n', type: 'shape', shape: 'rect', x: 650, y: 100, w: 0, h: 0, fill: '#ffffff', stroke: 'none', text: '' },
    ...outlined.map((shape, i) => ({ id: 'o' + i, type: 'shape', shape, x: (i % 10) * 220, y: 800 + Math.floor(i / 10) * 180, w: 180, h: 110, fill: '#a6ccf5', stroke: '#1a1a1a', strokeWidth: 2, text: shape, fontSize: 14, rotation: i === 3 ? 30 : undefined, opacity: i === 4 ? 0.4 : undefined })),
  ];
  const { blob, missing } = await buildVsdx(els, (id) => els.find((e) => e.id === id), evil);
  assert.strictEqual(missing, 1, 'nur die Form ohne Fläche braucht ein Bild und fehlt hier');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (process.argv[2]) require('fs').writeFileSync(process.argv[2], bytes);
  const zip = await readZip(bytes.buffer);
  const names = ['[Content_Types].xml', '_rels/.rels', 'visio/document.xml', 'visio/_rels/document.xml.rels', 'visio/pages/pages.xml', 'visio/pages/_rels/pages.xml.rels', 'visio/pages/page1.xml', 'visio/pages/_rels/page1.xml.rels'];
  const doc = {};
  for (const n of names) doc[n] = parse(await zip.text(n));
  const page = doc['visio/pages/page1.xml'], shapes = all(page, 'Shape');
  assert.strictEqual(new Set(shapes.map((s) => s.attrs.ID)).size, shapes.length, 'Kennungen sind eindeutig');
  const plain = '&lt;b&gt;&amp;amp; &quot;x&quot; \' ]]&gt;  &lt;/Text&gt;&lt;Shape/&gt;';
  assert.strictEqual(all(page, 'Text').filter((t) => t.text === plain).length, 4, 'Text in Notiz, Titel, Zelle und Beschriftung unverändert');
  assert.ok(!JSON.stringify(page).includes('javascript:'), 'nur Webadressen als Link');
  assert.strictEqual(all(page, 'Section').filter((s) => s.attrs.N === 'Hyperlink').length, 1);
  const [note] = shapes.filter((s) => s.attrs.Name.startsWith('Notiz'));
  near(Number(value(note, 'Width')), 200 / 96, 'Breite der Notiz');
  const fonts = all(page, 'Cell').filter((c) => c.attrs.N === 'Font').map((c) => c.attrs.V);
  assert.ok(fonts.includes('Georgia') && fonts.includes('Courier New') && fonts.includes('Arial'), 'Schriftarten');
  for (const c of all(page, 'Cell')) assert.ok(!/NaN|Infinity|undefined|null|object|function/.test(c.attrs.V), `Wert von ${c.attrs.N}`);
  const pic = shapes.find((s) => s.attrs.Type === 'Foreign');
  assert.ok(pic && all(doc['visio/pages/_rels/page1.xml.rels'], 'Relationship')[0].attrs.Target === '../media/image1.png');
  // Sehr großes Board: Das Blatt bleibt in den Grenzen
  const far = [{ ...els[1], id: 'a' }, { ...els[1], id: 'b', x: 900000 }];
  const big = await readZip(await (await buildVsdx(far, () => null, '')).blob.arrayBuffer());
  assert.ok(Number(/PageWidth" V="([\d.]+)"/.exec(await big.text('visio/pages/pages.xml'))[1]) <= 200.01);
  /* ---- Bilder mit Rahmen und Form: Board und PowerPoint ---- */
  const { renderElement, safeEl } = await import('../public/js/render.js');
  const { buildPptx, tint } = await import('../public/js/pptx-export.js');
  const photo = { id: 'bild', type: 'image', x: 10, y: 20, w: 200, h: 100, z: 1, src: 'data:image/png;base64,iVBORw0KGgo=' };
  const drawn = (o) => renderElement(safeEl({ ...photo, ...o }));
  assert.strictEqual(drawn({}), `<rect x="10" y="20" width="200" height="100" fill="#fff"/><image href="${photo.src}" x="10" y="20" width="200" height="100" preserveAspectRatio="xMidYMid slice"/>`, 'schlichte Bilder unverändert');
  assert.strictEqual(drawn({ borderColor: '#ff0000', stroke: '#ff0000', strokeWidth: 9 }), drawn({}), 'ohne Stärke kein Rahmen');
  assert.match(drawn({ borderWidth: 10, borderOpacity: 0.5 }), /<rect x="15" y="25" width="190" height="90" rx="0" fill="none" stroke="#1a1a1a" stroke-width="10" stroke-opacity="0.5"\/>$/);
  assert.match(drawn({ radius: 1e9 }), /<clipPath id="img-bild-[^"]+"><rect [^>]*rx="50"\/>/, 'Radius höchstens die halbe kurze Seite');
  assert.match(drawn({ mask: 'circle', radius: 9 }), /<clipPath [^>]+><ellipse cx="110" cy="70" rx="100" ry="50"\/>/);
  const wild = drawn({ borderWidth: '4" onload="x', borderColor: 'url(#x)', borderOpacity: {}, radius: NaN, mask: '"><script>', origW: Infinity });
  assert.strictEqual(wild, drawn({}), 'Unsinn aus fremden Dateien ändert nichts');
  assert.ok(!/NaN|-\d/.test(drawn({ w: 0, h: 0, borderWidth: 40, radius: 40 }).replace(/img-[^")]+/g, '')), 'auch ohne Fläche gültig');
  const deck = await readZip(await (await buildPptx([{ bounds: { x: 0, y: 0, w: 1280, h: 720 }, title: '', elements: [
    { ...photo, borderColor: '#ff0000', borderWidth: 10, borderOpacity: 0.5, radius: 20 }, { ...photo, id: 'rund', mask: 'circle', crop: { x: 0, y: 0, w: 0.5, h: 1 } }, { ...photo, id: 'schlicht' }] }], () => null)).arrayBuffer());
  const pics = all(parse(await deck.text('ppt/slides/slide1.xml')), 'p:pic');
  assert.deepStrictEqual(pics.map((p) => all(p, 'a:prstGeom')[0].attrs.prst), ['roundRect', 'ellipse', 'rect']);
  assert.ok(all(pics[0], 'a:ln')[0].attrs.w === '95250' && all(pics[0], 'a:alpha')[0].attrs.val === '50000' && !all(pics[2], 'a:ln').length, 'Rahmen mit Deckkraft');
  // Farben mit eigener Deckkraft kommen über die API: PowerPoint braucht Farbe und Deckkraft getrennt
  for (const [c, want] of [['#ff0000', ['#ff0000', 1]], ['#f008', ['#f00', 136 / 255]], ['#ff000080', ['#ff0000', 128 / 255]], ['rgba(255, 0, 16, 0.25)', ['#ff0010', 0.25]], ['rgb(100%,0%,0%)', ['#ff0000', 1]], ['rgba(0,0,0,50%)', ['#000000', 0.5]]]) assert.deepStrictEqual(tint(c), want, c);
  const soft = await readZip(await (await buildPptx([{ bounds: { x: 0, y: 0, w: 1280, h: 720 }, title: '', elements: [{ ...photo, borderColor: 'rgba(255,0,0,0.5)', borderWidth: 10, borderOpacity: 0.5 }] }], () => null)).arrayBuffer());
  const edge = all(all(parse(await soft.text('ppt/slides/slide1.xml')), 'p:pic')[0], 'a:ln')[0];
  assert.ok(all(edge, 'a:srgbClr')[0].attrs.val === 'FF0000' && all(edge, 'a:alpha')[0].attrs.val === '25000', 'Rahmen mit durchscheinender Farbe');

  /* ---- Zellrahmen und Überschriften: Board, Visio, PowerPoint, PDF-Lesezeichen ---- */
  {
    const { tableLines, renderSvgDocument } = await import('../public/js/render.js');
    const plainTab = { id: 'g', type: 'table', x: 0, y: 0, w: 300, h: 90, rows: 2, cols: 2, cells: [['A', 'B'], ['C', 'D']], fontSize: 14, z: 1 };
    const edged = { ...plainTab, styles: [[{ bc: '#e03131', bd: 'dotted' }, null], [null, { bd: 'none' }]] };
    const own = tableLines(edged).filter((l) => l.own);
    assert.ok(own.length === 4 && own.every((l) => l.color === '#e03131' && l.dash === 'dotted'), 'vier Kanten der Zelle, „ohne Linie“ zeichnet nichts');
    assert.ok(!renderElement(safeEl(plainTab)).includes('dasharray') && (renderElement(safeEl(edged)).match(/stroke="#e03131" stroke-dasharray/g) || []).length === 4);
    assert.ok(!renderElement(safeEl({ ...plainTab, styles: [[{ bc: '"/><script>', bd: '" onload="x' }]] })).includes('script'));
    const lines = all(parse(await (await readZip(await (await buildVsdx([edged], () => null, 'x')).blob.arrayBuffer())).text('visio/pages/page1.xml')), 'Shape').filter((s) => s.attrs.Name.startsWith('Rahmen'));
    assert.ok(lines.length >= 4 && lines.filter((s) => value(s, 'LineColor') === '#e03131').length === 4, 'Rahmen in Visio');
    const titles = [['Ziele', 1], ['Weg', 2], ['Detail', 4], ['Schluss', 1]].map(([text, level], i) => ({ id: 'h' + i, type: 'text', x: 0, y: 200 + i * 60, w: 300, h: 40, text, fontSize: 24, level, z: 5 + i }));
    const slide = await (await readZip(await (await buildPptx([{ bounds: { x: 0, y: 0, w: 640, h: 600 }, title: '', elements: [edged, ...titles] }], () => null)).arrayBuffer())).text('ppt/slides/slide1.xml');
    assert.ok(/<a:lnL [^>]*><a:solidFill><a:srgbClr val="E03131"\/>.*?<a:prstDash val="sysDot"\/>/.test(slide) && slide.includes('<a:noFill/>') && slide.includes('Überschrift 2'), 'Rahmen und Überschriften in PowerPoint');
    parse(slide);
    const { svg } = renderSvgDocument(titles, {});
    assert.deepStrictEqual([...svg.matchAll(/role="heading" aria-level="(\d)"/g)].map((m) => m[1]).sort(), ['1', '1', '2', '4']);
    const { buildPdf, imageName } = await import('../public/js/exporter.js');
    // Die Endung folgt dem Bild, nicht dem Namen, den jede bearbeitende Person setzen kann
    const src = (t) => `data:image/${t};base64,AAAA`;
    assert.deepStrictEqual([['x.html', 'svg+xml'], ['Rechnung.exe', 'png'], ['Foto.JPG', 'jpeg'], ['Version 1.2', 'webp'], ['a/..\\b\u202egnp.bat', 'gif'], ['x.html', 'PNG'], [{ a: 1 }, 'png']].map(([n, t]) => imageName(n, src(t))),
      ['x.svg', 'Rechnung.png', 'Foto.jpg', 'Version_1.2.webp', 'a_.._b_gnp.gif', 'x.png', '_object_Object_.png']);
    assert.ok(/^\p{L}+\.png$/u.test(imageName('', src('png'))) && /^\p{L}+\.png$/u.test(imageName(undefined, undefined)));
    const page0 = { jpeg: new Uint8Array([255, 216, 255, 217]), px: { w: 1, h: 1 }, pt: { w: 100, h: 100 } };
    const pdf = Buffer.from(await buildPdf([{ ...page0, title: 'S1', headings: [['A', 2, 90], ['B', 4, 80], ['C', 3, 70], ['D', 1, 60]].map(([title, level, y]) => ({ title, level, y })) }, { ...page0, title: 'S2' }, { ...page0, title: 'S3', headings: [{ title: 'E', level: 5, y: 1 }] }], 'x').arrayBuffer()).toString('latin1');
    const objects = new Map([...pdf.matchAll(/(\d+) 0 obj\n([\s\S]*?)\nendobj/g)].map((m) => [m[1], m[2]]));
    // Vom Wurzelknoten aus alle Lesezeichen ablaufen: Reihenfolge, Verschachtelung und Rückverweise müssen stimmen
    const ref = (o, k) => new RegExp(`/${k} (\\d+) 0 R`).exec(objects.get(o))?.[1];
    const titleOf = (o) => /\/Title <FEFF([0-9A-F]*)>/.exec(objects.get(o))[1].match(/.{4}/g).map((x) => String.fromCharCode(parseInt(x, 16))).join('');
    const walk = (o) => {
      const out = [];
      for (let k = ref(o, 'First'), prev; k; prev = k, k = ref(k, 'Next')) {
        assert.ok(ref(k, 'Parent') === o && ref(k, 'Prev') === prev && out.length < 20);
        out.push([titleOf(k), walk(k)]);
        if (!ref(k, 'Next')) assert.strictEqual(ref(o, 'Last'), k);
      }
      return out;
    };
    assert.deepStrictEqual(walk('4'), [['S1', [['A', [['B', []], ['C', []]]], ['D', []]]], ['S2', []], ['S3', [['E', []]]]]);
    const xref = Number(/startxref\n(\d+)/.exec(pdf)[1]), rows = pdf.slice(xref).split('\n').slice(3, 3 + objects.size);
    assert.ok(pdf.startsWith('xref', xref) && rows.every((l, i) => pdf.startsWith(`${i + 1} 0 obj`, Number(l.slice(0, 10)))) && pdf.includes(`/Size ${objects.size + 1} `), 'Verweistabelle');
  }

  /* ---- Eckenradius und Hintergrundfarbe des Boards ---- */
  assert.strictEqual(outlineOf('rect', 200, 100)[0].segs.length, 4, 'ohne Radius vier Ecken');
  const round = outlineOf('rect', 200, 100, 30)[0].segs;
  assert.ok(round.filter((q) => q[0] === 'C').length === 4 && round[0][1] === 30, 'Rechteck mit Radius als Umriss');
  const field = [{ id: 'r', type: 'shape', shape: 'rect', x: 0, y: 0, w: 200, h: 100, radius: 25, fill: 'transparent', stroke: '#1a1a1a', strokeWidth: 2, text: 'frei' },
    { id: 'tx', type: 'text', x: 300, y: 0, w: 200, h: 30, text: 'Schrift', fontSize: 20, color: '#1a1a1a' }, { id: 'eigen', type: 'text', x: 300, y: 80, w: 200, h: 30, text: 'Rot', fontSize: 20, color: '#e03131' }];
  const pageOf = async (board) => all(parse(await (await readZip(await (await buildVsdx(field, () => null, 'x', board)).blob.arrayBuffer())).text('visio/pages/page1.xml')), 'Shape');
  const plainPage = await pageOf(null), dark = await pageOf('#10203a');
  assert.ok(plainPage.length === 3 && dark.length === 4 && value(dark[0], 'FillForegnd') === '#10203a', 'Hintergrund liegt als unterste Fläche auf dem Blatt');
  const inkIn = (shape) => all(shape, 'Cell').find((c) => c.attrs.N === 'Color').attrs.V;
  assert.deepStrictEqual(plainPage.map(inkIn), ['#1a1a1a', '#1a1a1a', '#e03131']);
  assert.ok(inkIn(dark[1]) === inkIn(dark[2]) && inkIn(dark[1]) !== '#1a1a1a' && value(dark[1], 'LineColor') !== '#1a1a1a' && inkIn(dark[3]) === '#e03131', 'automatische Farben folgen dem Hintergrund, eigene bleiben');
  const slideOf = async (board) => parse(await (await readZip(await (await buildPptx([{ bounds: { x: 0, y: 0, w: 640, h: 360 }, title: '', elements: field, board }], () => null)).arrayBuffer())).text('ppt/slides/slide1.xml'));
  const s0 = await slideOf(null), s1 = await slideOf('#10203a');
  assert.ok(!all(s0, 'p:bg').length && all(all(s1, 'p:bg')[0], 'a:srgbClr')[0].attrs.val === '10203A', 'Folienhintergrund');
  assert.ok(all(s0, 'a:prstGeom')[0].attrs.prst === 'roundRect' && all(s0, 'a:gd')[0].attrs.fmla === 'val 25000', 'Radius in PowerPoint');
  assert.ok(!JSON.stringify(all(s1, 'p:sp').slice(0, 2)).includes('1A1A1A') && JSON.stringify(s1).includes('E03131'), 'automatische Farben auf der Folie');
  // Beschriftete Linien in PowerPoint: eigenes Textfeld auf der Linie, lesbar auf ihrem Untergrund. Wendekarten zeigen die obere Seite.
  const wired = [{ id: 'dk', type: 'frame', x: 0, y: 0, w: 640, h: 360, title: '', fill: '#ffffff' },
    { id: 'c1', type: 'connector', from: { x: 100, y: 100 }, to: { x: 300, y: 100 }, routing: 'straight', stroke: '#ffffff', strokeWidth: 2, label: 'ja <b>&', arrowEnd: true },
    { id: 'c2', type: 'connector', from: { x: 100, y: 200 }, to: { x: 300, y: 300 }, routing: 'curve', stroke: '#1971c2', strokeWidth: 2, label: 'Kurve', arrowEnd: true },
    { id: 'c3', type: 'connector', from: { x: 400, y: 200 }, to: { x: 500, y: 300 }, routing: 'straight', stroke: '#1971c2', strokeWidth: 2, label: '' },
    { id: 'wk', type: 'sticky', x: 400, y: 0, w: 100, h: 100, text: 'VORN', back: 'HINTEN', flipped: true, fill: '#fff9b1', fontSize: 14 }];
  const wiredXml = await (await readZip(await (await buildPptx([{ bounds: { x: 0, y: 0, w: 640, h: 360 }, title: '', elements: wired }], (id) => wired.find((e) => e.id === id))).arrayBuffer())).text('ppt/slides/slide1.xml');
  const labels = all(parse(wiredXml), 'p:sp').filter((x) => all(x, 'p:cNvPr')[0].attrs.name.startsWith('Beschriftung'));
  assert.strictEqual(labels.length, 2, 'nur beschriftete Linien');
  assert.ok(wiredXml.includes('ja &lt;b&gt;&amp;') && wiredXml.includes('HINTEN') && !wiredXml.includes('VORN'));
  assert.deepStrictEqual(all(labels[0], 'a:srgbClr').map((c) => c.attrs.val), ['FFFFFF', '1A1A1A'], 'weiße Linie auf weißem Frame: dunkle Schrift');
  const off = all(labels[1], 'a:off')[0].attrs, ext = all(labels[1], 'a:ext')[0].attrs, unit = 9525 * 1280 / 640;
  near((Number(off.x) + ext.cx / 2) / unit / 100, 2, 'Mitte der Kurve, quer');
  near((Number(off.y) + ext.cy / 2) / unit / 100, 2.5, 'Mitte der Kurve, hoch');
  console.log('Visio-Export: bestanden');
  await require('./vsdx-import-cases')();
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
