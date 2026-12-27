'use strict';
// Prüft den Visio-Import (vsdx-import-cases.js) und den Visio-Export (public/js/vsdx-export.js) ohne Browser: Umrisse, gültiges XML, Maskierung und Bestandteile der Datei.
// Bilder brauchen eine Zeichenfläche, sie prüft der Browsertest. Aufruf: npm run test:vsdx [Zieldatei für die Ansicht in einem Programm]
const assert = require('assert');

require('./dom-stub');

const { parse, all, DOMParser } = require('./xml-read');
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
  // Linien: Enden und Strichart kommen in PowerPoint an und von dort zurück
  const kinds = [[undefined, undefined, '', ''], [true, 'none', '', 'triangle'], ['open', 'diamond', 'diamond', 'arrow'], ['bar', 'circle', 'oval', 'triangle']];
  const styled = kinds.map(([arrowEnd, arrowStart], i) => ({ id: 'l' + i, type: 'connector', from: { x: 0, y: i * 20 }, to: { x: 100, y: i * 20 + 10 }, routing: i ? 'straight' : 'elbow', stroke: '#1971c2', strokeWidth: 2, arrowEnd: i ? arrowEnd : false, arrowStart, dash: [undefined, 'dashed', 'dotted', true][i] }));
  const lineDeck = await (await buildPptx([{ bounds: { x: 0, y: 0, w: 640, h: 360 }, title: '', elements: styled }], () => null)).arrayBuffer();
  const lineXml = all(parse(await (await readZip(lineDeck)).text('ppt/slides/slide1.xml')), 'a:ln').slice(-3);
  const endOf = (ln, tag) => all(ln, tag)[0]?.attrs.type || '';
  assert.deepStrictEqual(lineXml.map((ln) => [endOf(ln, 'a:headEnd'), endOf(ln, 'a:tailEnd')]), kinds.slice(1).map((k) => k.slice(2)), 'Linienenden');
  assert.deepStrictEqual(lineXml.map((ln) => ln.kids.map((k) => k.name).join()), ['a:solidFill,a:prstDash,a:tailEnd', 'a:solidFill,a:prstDash,a:headEnd,a:tailEnd', 'a:solidFill,a:prstDash,a:headEnd,a:tailEnd'], 'Reihenfolge, die PowerPoint verlangt');
  globalThis.DOMParser = DOMParser;
  const { parsePptx } = await import('../public/js/pptx-import.js');
  const lines = (await parsePptx(lineDeck)).elements.filter((e) => e.type === 'connector').slice(-3);
  assert.deepStrictEqual(lines.map((e) => [e.arrowStart, e.arrowEnd, e.dash]), [[undefined, true, 'dashed'], ['diamondFilled', 'open', 'dotted'], ['circle', true, 'dashed']], 'und zurück');

  /* ---- PowerPoint-Import: Was fehlt, wird genannt ---- */
  const { writeZip } = await import('../public/js/zip.js');
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const relsXml = (list) => `<Relationships>${list.map(([id, type, to]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${to}"/>`).join('')}</Relationships>`;
  const slide = (body, show = '') => `<p:sld${show}><p:cSld><p:spTree>${body}</p:spTree></p:cSld></p:sld>`;
  const ph = (type, text) => `<p:sp><p:nvSpPr><p:nvPr><p:ph type="${type}"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:p>${text ? `<a:r><a:t>${text}</a:t></a:r>` : ''}</a:p></p:txBody></p:sp>`;
  const deckFiles = {
    'ppt/presentation.xml': '<p:presentation><p:sldIdLst><p:sldId r:id="a"/><p:sldId r:id="b"/><p:sldId r:id="weg"/></p:sldIdLst></p:presentation>',
    'ppt/_rels/presentation.xml.rels': relsXml([['a', 'slide', 'slides/slide1.xml'], ['b', 'slide', 'slides/slide2.xml'], ['weg', 'slide', 'slides/slide3.xml']]),
    'ppt/slides/slide1.xml': slide(ph('body', '') + ph('body', 'ohne Lage') + '<p:pic><p:spPr/></p:pic><p:contentPart/><p:extLst/>', ' show="0"'),
    'ppt/slides/_rels/slide1.xml.rels': relsXml([['n', 'notesSlide', '../notesSlides/n1.xml']]),
    'ppt/notesSlides/n1.xml': `<p:notes><p:cSld><p:spTree>${ph('sldNum', '1')}${ph('body', 'Notiz')}</p:spTree></p:cSld></p:notes>`,
    'ppt/slides/slide2.xml': slide(''),
    'ppt/slides/_rels/slide2.xml.rels': relsXml([['n', 'notesSlide', '../notesSlides/n2.xml']]),
    'ppt/notesSlides/n2.xml': `<p:notes><p:cSld><p:spTree>${ph('sldNum', '2')}${ph('body', '')}</p:spTree></p:cSld></p:notes>`,
  };
  const zipped = await (await writeZip(Object.entries(deckFiles).map(([name, data]) => ({ name, data })))).arrayBuffer();
  const deckIn = await parsePptx(zipped);
  assert.deepStrictEqual(Object.fromEntries(Object.entries(deckIn.skipped).filter(([, n]) => n)), { slides: 1, images: 1, speakerNotes: 1, other: 2 }, 'leere Platzhalter und Folien ohne Notiztext zählen nicht');
  assert.deepStrictEqual(deckIn.elements.map((e) => [e.type, e.slideOff]), [['frame', true], ['frame', undefined]], 'ausgeblendete Folie bleibt ausgeblendet');

  /* ---- PowerPoint: was der Export weglässt oder der Import verfälscht ---- */
  {
    const { PRST } = await import('../public/js/pptx-export.js');
    const box = { x: 0, y: 0, w: 640, h: 360 }, none = () => null;
    const fileOf = async (slides) => (await buildPptx(slides, none)).arrayBuffer();
    const xmlOf = async (slides, n = 1) => parse(await (await readZip(await fileOf(slides))).text(`ppt/slides/slide${n}.xml`));
    const spOf = (doc, start) => all(doc, 'p:sp').find((s) => all(s, 'p:cNvPr')[0].attrs.name.startsWith(start));
    const inks = (n) => all(n, 'a:srgbClr').map((c) => c.attrs.val);

    // Farbe und Lanes des Frames
    const night = { id: 'nf', type: 'frame', ...box, title: 'Nacht', fill: '#161c28', lanes: [{ title: 'Vertrieb' }, { title: 'Lager' }] }, unnamed = { ...night, lanes: [{ title: 'Vertrieb' }, { title: ' ' }] };
    const content = [{ id: 'a', type: 'text', x: 100, y: 0, w: 200, h: 30, text: 'fest', fontSize: 20, color: '#eef2f8' }, { id: 'b', type: 'text', x: 100, y: 60, w: 200, h: 30, text: 'automatisch', fontSize: 20 }];
    const dark = await xmlOf([{ bounds: box, title: 'Nacht', frame: night, elements: content }]);
    assert.deepStrictEqual(all(dark, 'p:bg').flatMap(inks), ['161C28'], 'Folie trägt die Farbe des Frames');
    assert.ok(!JSON.stringify(all(dark, 'p:sp')).includes('1A1A1A') && inks(spOf(dark, 'Titel'))[0] === 'FFFFFF', 'Titel und automatische Schrift bleiben lesbar');
    const lanes = all(dark, 'p:sp').filter((s) => ['Vertrieb', 'Lager'].includes(all(s, 'a:t')[0].text));
    assert.ok(lanes.length === 2 && lanes.every((s) => all(s, 'a:xfrm')[0].attrs.rot === '16200000') && all(dark, 'p:cxnSp').length === 2, 'Lanes auf der Folie');
    const white = await xmlOf([{ bounds: box, title: '', frame: { ...night, fill: '#ffffff', lanes: undefined }, elements: content.slice(1) }]);
    assert.ok(!all(white, 'p:bg').length && !all(white, 'p:cxnSp').length, 'weiße Frames unverändert');
    const glass = await xmlOf([{ bounds: box, title: '', frame: { ...night, fill: 'rgba(0,0,0,0.5)' }, board: '#ffffff', elements: [] }]);
    assert.deepStrictEqual(all(glass, 'p:bg').flatMap(inks), ['808080'], 'durchscheinende Füllung gemischt mit dem Board');
    const drawn = renderElement(safeEl(night)), sheet = await buildVsdx([night], none, 'x');
    const parts = all(parse(await (await readZip(await sheet.blob.arrayBuffer())).text('visio/pages/page1.xml')), 'Shape');
    assert.ok(['Vertrieb', 'Lager'].every((t) => drawn.includes(`>${t}</text>`) && parts.some((s) => all(s, 'Text')[0]?.text === t && Number(value(s, 'Angle')) > 1.5)) && parts.filter((s) => s.attrs.Name.startsWith('Linie')).length === 2, 'Lanes in Visio');

    const oneXml = await xmlOf([{ bounds: box, title: '', frame: unnamed, elements: [] }]), oneSheet = await (await readZip(await (await buildVsdx([{ ...unnamed, title: '' }], none, 'x')).blob.arrayBuffer())).text('visio/pages/page1.xml');
    assert.deepStrictEqual([all(oneXml, 'p:sp').length, all(parse(oneSheet), 'Shape').filter((s) => s.attrs.Name.startsWith('Titel')).length], [1, 1], 'Lanes ohne Titel ergeben kein leeres Textfeld');

    // Strichstärke im Maßstab der Folie, senkrechte Ausrichtung
    const half = { x: 0, y: 0, w: 2560, h: 1440 };
    const thick = await xmlOf([{ bounds: half, title: '', elements: [
      { id: 's1', type: 'shape', shape: 'rect', x: 0, y: 0, w: 300, h: 200, fill: '#ffffff', stroke: '#e03131', strokeWidth: 8, text: 'oben', valign: 'top' }, { id: 's2', type: 'sticky', x: 400, y: 0, w: 200, h: 200, text: 'unten', valign: 'bottom' },
      { id: 's3', type: 'shape', shape: 'rect', x: 0, y: 0, w: 300, h: 200, text: 'Mitte', stroke: '#e03131', strokeWidth: 0, valign: '__proto__' }, { id: 's4', type: 'connector', from: { x: 0, y: 0 }, to: { x: 90, y: 90 }, routing: 'straight', strokeWidth: 8 }] }]);
    assert.deepStrictEqual(all(thick, 'a:ln').map((l) => Number(l.attrs.w) / 9525).filter((_, i) => i !== 1), [4, 0, 4], 'Stärke wächst mit der Folie');
    assert.ok(all(all(thick, 'a:ln')[2], 'a:noFill').length === 1, 'Stärke 0 heißt keine Linie');
    assert.deepStrictEqual(all(thick, 'a:bodyPr').map((b) => b.attrs.anchor), ['t', 'b', 'ctr']);

    // Tabelle: Zellformate und Zeilenhöhen
    const tab = { id: 'tz', type: 'table', x: 0, y: 0, w: 400, h: 200, rows: 2, cols: 2, header: false, fontSize: 14, rowH: [0.25, 0.75], cells: [['A', 'B'], ['C', 'D']], styles: [[{ bg: '#c92a2a', c: '#ffffff', al: 'right', va: 'top', fs: 20, i: true }, null], [null, null]] };
    const tz = await xmlOf([{ bounds: half, title: '', elements: [tab] }]), [first, second] = all(tz, 'a:tc');
    assert.deepStrictEqual(all(tz, 'a:tr').map((r) => Number(r.attrs.h) / 9525), [25, 75], 'Zeilenhöhen');
    const run = all(first, 'a:rPr')[0], look = all(first, 'a:tcPr')[0];
    assert.deepStrictEqual([inks(run), run.attrs.sz, run.attrs.i, all(first, 'a:pPr')[0].attrs.algn, look.attrs.anchor, inks(look.kids.at(-1))], [['FFFFFF'], '750', '1', 'r', 't', ['C92A2A']], 'Zellformat');
    assert.deepStrictEqual(inks(all(second, 'a:tcPr')[0].kids.at(-1)), ['FFFFFF'], 'Zellen haben wie auf dem Board eine Fläche');

    // Hin und zurück: jede Form, Stärke, Deckkraft, Zuschnitt, Hintergrund, Fläche eines Textes
    const kinds = Object.keys(PRST), same = { erkey: 'ellipse', dfdprocess: 'ellipse', cloudround: 'cloud', cloudwide: 'cloud' };
    const shapes = kinds.map((shape, i) => ({ id: 'k' + i, type: 'shape', shape, x: 10, y: 10, w: 200, h: 100, fill: '#a6ccf5', stroke: '#1a1a1a', strokeWidth: 5, opacity: 0.3, dash: 'dotted', text: i % 2 ? 'x' : '', fontSize: 16, valign: 'top', align: 'right' }));
    const extra = [{ ...content[0], fill: '#263043' }, { ...photo, crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.4 }, opacity: 0.5 }, { ...content[0], id: 'v', text: 'ohne', opacity: 0.4 }];
    const back = await parsePptx(await fileOf([{ bounds: { x: 0, y: 0, w: 1280, h: 720 }, title: '', board: '#10203a', elements: [...shapes, ...extra] }]));
    const [ground, ...rest] = back.elements;
    assert.strictEqual(ground.fill, '#10203a', 'Hintergrund kommt zurück');
    assert.deepStrictEqual(rest.slice(0, kinds.length).map((e) => [e.shape, e.strokeWidth, e.opacity, e.dash, e.valign]), kinds.map((k) => [same[k] || k, 5, 0.3, 'dotted', 'top']), 'jede Form hin und zurück');
    const [boxed, cut, faint] = rest.slice(kinds.length);
    assert.deepStrictEqual([boxed.type, boxed.fill, boxed.color, faint.type, faint.fill, faint.opacity], ['text', '#263043', '#EEF2F8', 'text', undefined, 0.4]);
    for (const k of ['x', 'y', 'w', 'h']) near(cut.crop[k], { x: 0.1, y: 0.2, w: 0.5, h: 0.4 }[k], 'Zuschnitt ' + k);
    assert.strictEqual(cut.opacity, 0.5);
    assert.ok(Object.values(back.skipped).every((n) => n === 0), 'nichts verloren');

    // Fremde Dateien: Drehung, Spiegelung, Verläufe, geerbte Größen und Hintergründe
    const E = 9525, xf = (x, y, w, h, attrs = '', more = '') => `<a:xfrm ${attrs}><a:off x="${x * E}" y="${y * E}"/><a:ext cx="${w * E}" cy="${h * E}"/>${more}</a:xfrm>`;
    const sp = (pos, geom, o = {}) => `<p:sp><p:nvSpPr><p:cNvSpPr${o.box ? ' txBox="1"' : ''}/><p:nvPr>${o.ph || ''}</p:nvPr></p:nvSpPr><p:spPr>${pos}${geom ? `<a:prstGeom prst="${geom}"/>` : ''}${o.fill ?? '<a:solidFill><a:srgbClr val="112233"/></a:solidFill>'}${o.ln || ''}</p:spPr><p:txBody><a:bodyPr>${o.fit || ''}</a:bodyPr><a:p>${o.pPr || ''}${o.text ? `<a:r>${o.rPr || ''}<a:t>${o.text}</a:t></a:r>` : ''}</a:p></p:txBody></p:sp>`;
    const line = (pos, geom = 'line', gd = '') => `<p:cxnSp><p:spPr>${pos}<a:prstGeom prst="${geom}"><a:avLst>${gd}</a:avLst></a:prstGeom></p:spPr></p:cxnSp>`;
    const group = (pos, body) => `<p:grpSp><p:grpSpPr>${pos}</p:grpSpPr>${body}</p:grpSp>`, inner = (x, y, w, h) => `<a:chOff x="${x * E}" y="${y * E}"/><a:chExt cx="${w * E}" cy="${h * E}"/>`;
    const read = async (body, o = {}) => parsePptx(await (await writeZip(Object.entries({
      'ppt/presentation.xml': `<p:presentation><p:sldIdLst><p:sldId r:id="a"/></p:sldIdLst>${o.defaults || ''}</p:presentation>`, 'ppt/_rels/presentation.xml.rels': relsXml([['a', 'slide', 'slides/slide1.xml']]),
      'ppt/theme/theme1.xml': '<a:theme><a:themeElements><a:clrScheme><a:dk1><a:srgbClr val="101010"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1></a:clrScheme></a:themeElements></a:theme>',
      'ppt/slides/slide1.xml': `<p:sld><p:cSld>${o.bg || ''}<p:spTree>${body}</p:spTree></p:cSld></p:sld>`, 'ppt/slides/_rels/slide1.xml.rels': relsXml([['l', 'slideLayout', '../slideLayouts/l.xml'], ['p', 'image', '../media/p.png']]),
      'ppt/slideLayouts/l.xml': `<p:sldLayout><p:cSld><p:spTree>${o.layout || ''}</p:spTree></p:cSld></p:sldLayout>`, 'ppt/slideLayouts/_rels/l.xml.rels': relsXml([['m', 'slideMaster', '../slideMasters/m.xml']]),
      'ppt/slideMasters/m.xml': `<p:sldMaster><p:cSld>${o.masterBg || ''}<p:spTree>${o.masterTree || ''}</p:spTree></p:cSld>${o.master || ''}</p:sldMaster>`, 'ppt/media/p.png': 'x',
    }).map(([name, data]) => ({ name, data })))).arrayBuffer());
    const spot = (e) => [e.x, e.y, e.w, e.h, e.rotation || 0];
    const ends = (e) => [e.from, ...(e.waypoints || []), e.to].map((p) => [p.x, p.y]);

    const turned = await read(line(xf(300, 100, 200, 100, 'rot="5400000"')) + line(xf(300, 100, 200, 100, 'rot="5400000" flipV="1"')) + line(xf(0, 0, 100, 40), 'bentConnector3', '<a:gd name="adj1" fmla="val 25000"/>') + sp(xf(0, 50, 100, 0), 'line')
      // Gruppe 400 × 200 um 90° gedreht: Die Mitte (300 | 200) bleibt, das Kind links oben kommt nach rechts oben
      + group(xf(100, 100, 400, 200, 'rot="5400000"', inner(0, 0, 200, 100)), sp(xf(0, 0, 50, 20), 'rect') + line(xf(0, 50, 200, 0)))
      + group(xf(0, 0, 200, 100, 'flipH="1"', inner(0, 0, 200, 100)), sp(xf(0, 0, 50, 20, 'rot="1800000"'), 'rightArrow'))
      + group(xf(0, 0, 400, 100, '', inner(0, 0, 200, 100)), sp(xf(0, 0, 50, 20, 'rot="1800000"'), 'rect')));
    const [l1, l2, bent, flat, kid, across, flipped, uneven] = turned.elements.slice(1);
    assert.deepStrictEqual(ends(l1), [[450, 50], [350, 250]], 'gedrehter Verbinder');
    assert.deepStrictEqual(ends(l2), [[350, 50], [450, 250]], 'erst gespiegelt, dann gedreht');
    assert.deepStrictEqual(ends(bent), [[0, 0], [25, 0], [25, 40], [100, 40]], 'gewinkelter Verbinder');
    assert.deepStrictEqual(ends(flat), [[0, 50], [100, 50]], 'waagrechte Linie bleibt waagrecht');
    assert.deepStrictEqual(spot(kid), [330, 30, 100, 40, 90], 'Kind einer gedrehten Gruppe');
    assert.deepStrictEqual(ends(across), [[300, 0], [300, 400]]);
    assert.deepStrictEqual([flipped.shape, spot(flipped)], ['leftarrow', [150, 0, 50, 20, -30]], 'gespiegelte Gruppe');
    assert.deepStrictEqual([spot(uneven), turned.skipped.turns], [[0, 0, 100, 20, 0], 1], 'ungleich gestreckt: gerade und gezählt');

    const half1 = '<a:solidFill><a:srgbClr val="112233"><a:alpha val="30000"/></a:srgbClr></a:solidFill>', grad = '<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="AA0000"/></a:gs></a:gsLst></a:gradFill>';
    const at0 = xf(0, 0, 100, 50), upside = xf(0, 0, 100, 50, 'flipV="1"');
    const looks = await read(sp(upside, 'triangle') + sp(upside, 'triangle', { text: 'x' }) + sp(at0, 'gear6') + sp(at0, 'rect', { fill: grad }) + sp(at0, 'rect', { box: 1, text: 'x', fill: half1 })
      + sp(at0, 'rect', { box: 1, text: 'x', fill: '<a:noFill/>', ln: '<a:ln w="28575"><a:solidFill><a:srgbClr val="AA0000"/></a:solidFill></a:ln>' }) + sp(at0, 'ellipse', { text: 'x', fill: '<a:noFill/>' })
      + '<p:pic><p:blipFill><a:blip r:embed="p"/><a:srcRect l="-50000" r="-50000" b="25000"/></p:blipFill><p:spPr>' + at0 + '<a:prstGeom prst="rect"/></p:spPr></p:pic>');
    const [t1, t2, gear, run1, veil, framed, bare, pic1] = looks.elements.slice(1);
    assert.deepStrictEqual([t1.shape, t1.rotation, t2.shape, t2.rotation], ['fcmerge', undefined, 'triangle', 180], 'Dreieck auf dem Kopf');
    assert.deepStrictEqual([gear.shape, run1.fill, looks.skipped.shapes, looks.skipped.fills], ['rect', '#AA0000', 1, 1], 'Unbekanntes wird gezählt');
    assert.deepStrictEqual([veil.type, veil.opacity, veil.align], ['shape', 0.3, 'left'], 'durchscheinende Fläche, deckende Schrift');
    assert.deepStrictEqual([framed.type, framed.stroke, framed.strokeWidth, bare.type], ['shape', '#AA0000', 3, 'text'], 'Rahmen eines Textfelds bleibt, ohne Rahmen kommt keiner dazu');
    assert.deepStrictEqual([spot(pic1), pic1.crop], [[25, 0, 50, 50, 0], { x: 0, y: 0, w: 1, h: 0.75 }], 'negativer Zuschnitt: Bild kleiner als sein Rahmen');

    const lvl = (n, sz) => `<a:lvl${n}pPr><a:defRPr sz="${sz}"/></a:lvl${n}pPr>`, title = '<p:ph type="title"/>', body = '<p:ph idx="1"/>';
    const sizes = await read(sp(at0, '', { text: 'frei', fill: '' }) + sp(at0, '', { text: 'Titel', fill: '', ph: title }) + sp('', '', { text: 'Ebene 2', fill: '', ph: body, pPr: '<a:pPr lvl="1"/>' }) + sp(at0, '', { text: 'enger', fill: '', ph: title, fit: '<a:normAutofit fontScale="50000"/>' }) + sp(at0, '', { text: 'eigene', fill: '', rPr: '<a:rPr sz="900"/>' }), {
      layout: `<p:sp><p:nvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr>${xf(7, 8, 90, 60)}</p:spPr><p:txBody><a:lstStyle>${lvl(1, 3000)}</a:lstStyle></p:txBody></p:sp>`,
      master: `<p:txStyles><p:titleStyle>${lvl(1, 4500)}</p:titleStyle><p:bodyStyle>${lvl(1, 2400)}${lvl(2, 2100)}</p:bodyStyle></p:txStyles>`,
    });
    assert.deepStrictEqual(sizes.elements.slice(1).map((e) => e.fontSize), [24, 60, 28, 30, 12], 'Schriftgröße: Vorgabe 18 Punkt, sonst aus Layout und Master');
    assert.deepStrictEqual(spot(sizes.elements[3]).slice(0, 2), [7, 8]);
    assert.strictEqual((await read(sp(at0, '', { text: 'x', fill: '' }), { defaults: `<p:defaultTextStyle>${lvl(1, 1500)}</p:defaultTextStyle>` })).elements[1].fontSize, 20);

    // Die Nummer eines Platzhalters gilt nur zwischen Folie und Layout: Im Master trägt das Datum die 2
    const slot = (type, idx, sz) => `<p:sp><p:nvSpPr><p:nvPr><p:ph${type ? ` type="${type}"` : ''}${idx ? ` idx="${idx}"` : ''}/></p:nvPr></p:nvSpPr><p:spPr>${xf(idx * 10, 0, 90, 60)}</p:spPr><p:txBody><a:lstStyle>${sz ? lvl(1, sz) : ''}</a:lstStyle></p:txBody></p:sp>`;
    const both = await read(['<p:ph idx="1"/>', '<p:ph idx="2"/>', '<p:ph type="body" idx="4"/>', '<p:ph type="dt" idx="10"/>', '<p:ph type="ctrTitle"/>'].map((ph) => sp('', '', { text: 'x', fill: '', ph })).join(''), {
      layout: slot('', 1) + slot('', 2) + slot('body', 4) + slot('dt', 10) + slot('ctrTitle', 0),
      masterTree: slot('title', 0) + slot('body', 1) + slot('dt', 2, 1200) + slot('ftr', 3, 1200) + slot('sldNum', 4, 1200), master: `<p:txStyles><p:titleStyle>${lvl(1, 4500)}</p:titleStyle><p:bodyStyle>${lvl(1, 2400)}</p:bodyStyle><p:otherStyle>${lvl(1, 1800)}</p:otherStyle></p:txStyles>`,
    });
    assert.deepStrictEqual(both.elements.slice(1).map((e) => [e.fontSize, e.x]), [[32, 10], [32, 20], [32, 40], [16, 100], [60, 0]], 'beide Inhalte gleich groß');

    // Linien: unsichtbare fehlen, Verläufe behalten ihre erste Farbe. Bilder: runde Ecken bleiben, andere Umrisse werden genannt.
    const inked = (ln) => line(at0).replace('</p:spPr>', `<a:ln>${ln}</a:ln></p:spPr>`), pic = (geom, gd = '') => `<p:pic><p:blipFill><a:blip r:embed="p"/></p:blipFill><p:spPr>${at0}<a:prstGeom prst="${geom}"><a:avLst>${gd}</a:avLst></a:prstGeom></p:spPr></p:pic>`;
    const mixedIn = await read(inked('<a:noFill/>') + inked(grad) + line(at0) + pic('roundRect', '<a:gd name="adj" fmla="val 20000"/>') + pic('roundRect') + pic('star5'));
    assert.deepStrictEqual(mixedIn.elements.slice(1).map((e) => e.stroke || e.radius), ['#AA0000', '#1a1a1a', 10, 8.3, undefined]);
    assert.deepStrictEqual(Object.entries(mixedIn.skipped).filter(([, n]) => n), [['outlines', 1], ['fills', 1], ['other', 1]]);

    const bgRef = '<p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>', bgPr = (f) => `<p:bg><p:bgPr>${f}</p:bgPr></p:bg>`;
    const grounds = await Promise.all([{}, { masterBg: bgRef }, { masterBg: bgRef, master: '<p:clrMap bg1="dk1" tx1="lt1"/>' }, { masterBg: bgRef, bg: bgPr('<a:solidFill><a:prstClr val="black"/></a:solidFill>') }, { bg: bgPr(grad) }, { bg: bgPr('<a:blipFill/>') }].map((o) => read('', o)));
    assert.deepStrictEqual(grounds.map((g) => [g.elements[0].fill, g.skipped.backgrounds]), [['#ffffff', 0], ['#ffffff', 0], ['#101010', 0], ['#000000', 0], ['#aa0000', 1], ['#ffffff', 1]], 'Hintergrund von Folie, Layout und Master');
  }

  /* ---- draw.io: Punkte von Linien in Rahmen, Hinweise ---- */
  const { parseDrawio } = await import('../public/js/import-drawio.js');
  const flow = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
    <mxCell id="s" value="Bahn" style="swimlane;" vertex="1" parent="1"><mxGeometry x="400" y="300" width="300" height="200" as="geometry"/></mxCell>
    <mxCell id="e" value="eins" edge="1" parent="s"><mxGeometry relative="1" as="geometry"><mxPoint x="10" y="20" as="sourcePoint"/><mxPoint x="90" y="20" as="targetPoint"/><Array as="points"><mxPoint x="50" y="50"/></Array></mxGeometry></mxCell>
    <mxCell id="l" value="zwei" style="edgeLabel;" vertex="1" connectable="0" parent="e"/>
    <mxCell id="o" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="1" y="2" as="sourcePoint"/><mxPoint x="3" y="4" as="targetPoint"/></mxGeometry></mxCell>
    <mxCell id="g" value="Gruppe" style="group;" vertex="1" parent="1"/>
    <mxCell id="b" value="" style="shape=image;image=https://example.org/a.png;fillColor=light-dark(#FFCC00, #112233);strokeColor=rgb(1, 2, 3);" vertex="1" parent="1"><mxGeometry x="0" y="0" width="50" height="50" as="geometry"/></mxCell></root></mxGraphModel>`;
  const told = [], drawnIn = await parseDrawio(flow, (text, n = 1) => told.push([text.split(' ')[0], n]));
  const [inLane, outside] = drawnIn.filter((e) => e.type === 'connector');
  assert.deepStrictEqual([inLane.from, inLane.waypoints, inLane.to, inLane.label], [{ x: 410, y: 320 }, [{ x: 450, y: 350 }], { x: 490, y: 320 }, 'eins'], 'Knicke liegen im Rahmen');
  assert.deepStrictEqual([outside.from, outside.to], [{ x: 1, y: 2 }, { x: 3, y: 4 }], 'außerhalb unverändert');
  assert.deepStrictEqual(told.sort(), [['Beschriftungen', 1], ['Bilder,', 1], ['Farben', 1], ['Weitere', 1]]);
  assert.strictEqual(drawnIn.find((e) => e.shape).fill, '#FFCC00', 'helle Farbe des Paars');
  /* ---- draw.io: Zeilen, Seiten, Ebenen, relative Lagen, Ausrichtung ---- */
  {
    const page = (cells) => `<diagram><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel></diagram>`;
    const esc = (v) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    const v = (id, style, [x, y, w, h], { value = '', parent = '1', geo = '', more = '' } = {}) => `<mxCell id="${id}" value="${esc(value)}" style="${style}" vertex="1" parent="${parent}"><mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry" ${geo}>${more}</mxGeometry></mxCell>`;
    const read = async (...pages) => {
      const notes = [];
      return { els: await parseDrawio(`<mxfile>${pages.join('')}</mxfile>`, (t, n = 1) => notes.push([t.split(' ')[0], n])), notes };
    };
    const texts = ['Kunde<div>anlegen</div>', '<div>a</div><div><br></div><div>b</div>', '<p>a</p>\n<p>b</p>', 'a<br>b<br><div>c</div>', '<ul><li>a</li><li>b</li></ul>', '<b>a</b> b &amp; c', 'ohne HTML', '<div title="a>b">x</div>y'];
    assert.deepStrictEqual((await read(page(texts.map((value, i) => v('t' + i, '', [0, 0, 9, 9], { value })).join('')))).els.map((e) => e.text), ['Kunde\nanlegen', 'a\n\nb', 'a\nb', 'a\nb\nc', 'a\nb', 'a b & c', 'ohne HTML', 'x\ny']);

    const loose = '<mxCell id="e" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="-500" y="0" as="sourcePoint"/><mxPoint x="0" y="0" as="targetPoint"/></mxGeometry></mxCell>';
    const { els: two } = await read(page(v('a', '', [-50, 0, 100, 50])), page(v('b', '', [-500, 0, 100, 50]) + v('c', '', [0, 0, 100, 50]) + loose), page(v('d', '', [30, 0, 100, 50])));
    const [a, b, c, e, d] = two;
    assert.ok(a.x === -50 && b.x > a.x + a.w && c.x === b.x + 500 && e.from.x === b.x && e.to.x === c.x && d.x > c.x + c.w, 'Seiten liegen nebeneinander');

    const { els: seen, notes: hidden } = await read(page(`<mxCell id="aus" parent="0" visible="0"/>${v('a', '', [0, 0, 50, 50])}${v('g', 'group;', [0, 0, 50, 50], { parent: 'aus' })}${v('b', '', [0, 0, 50, 50], { parent: 'g' })}<mxCell id="k" edge="1" parent="1" source="a" target="b"/>${v('kl', 'edgeLabel;', [0, 0, 0, 0], { parent: 'k2', value: 'ja' })}<mxCell id="k2" edge="1" parent="aus"/>`));
    assert.deepStrictEqual([seen.length, hidden], [1, [['Formen', 3]]], 'ausgeblendete Ebenen fehlen und werden genannt');

    const { els: rel } = await read(page(v('a', '', [100, 100, 200, 80]) + v('p', 'ellipse;', [1, 0.5, 10, 10], { parent: 'a', geo: 'relative="1"', more: '<mxPoint x="-5" y="-5" as="offset"/>' }) + v('q', '', [2, 3, 10, 10], { parent: 'p' })));
    assert.deepStrictEqual(rel.map((o) => [o.x, o.y]), [[100, 100], [295, 135], [297, 138]], 'Anschluss am rechten Rand');

    const turn = [['shape=singleArrow;direction=south;'], ['shape=singleArrow;flipH=1;', 'x'], ['shape=singleArrow;direction=west;', 'x'], ['shape=singleArrow;direction=south;', 'x'], ['rhombus;direction=north;', 'x'], ['triangle;direction=north;', 'x'], ['triangle;'], ['trapezoid;flipV=1;rotation=30;', 'x'], ['shape=singleArrow;direction=south;flipV=1;']];
    const { els: arrows, notes: odd } = await read(page(turn.map(([style, value = ''], i) => v('s' + i, style, [0, 0, 100, 40], { value })).join('')));
    assert.deepStrictEqual(arrows.map((o) => [o.shape, o.rotation || 0, o.x, o.y, o.w, o.h].join()), ['arrow,90,30,-30,40,100', 'leftarrow,0,0,0,100,40', 'leftarrow,0,0,0,100,40', 'arrow,0,0,0,100,40', 'diamond,0,0,0,100,40', 'triangle,0,0,0,100,40', 'triangle,90,30,-30,40,100', 'manualop,30,0,0,100,40', 'leftarrow,90,30,-30,40,100'], 'Richtung und Spiegelung');
    assert.deepStrictEqual(odd, [['Gespiegelte', 1]], 'nur der Pfeil nach unten mit Text lässt sich nicht abbilden');
  }
  console.log('Importe aus PowerPoint und draw.io: bestanden');
  console.log('Visio-Export: bestanden');
  await require('./vsdx-import-cases')();
  await require('./stencil-cases')();
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
