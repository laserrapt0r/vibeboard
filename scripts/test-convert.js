'use strict';
// Prüft public/js/convert.js (Umwandeln, Frames, Form in Linie, Inhalte leeren, Notizformat, Lasso, gerade Striche) und die Farben zu einem
// eigenen Board-Hintergrund ohne Browser. Aufruf: npm run test:convert
const assert = require('assert');
require('./dom-stub');

(async () => {
  const c = await import('../public/js/convert.js');
  const { safeEl, renderElement, renderSvgDocument, connectorGeom, SHAPES, shapeGeom, cornerRadius } = await import('../public/js/render.js');
  const u = await import('../public/js/util.js');
  const same = (a, b, m) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), m);
  const near = (a, b, m, d = 0.01) => assert.ok(Math.abs(a - b) <= d, `${m}: ${a} statt ${b}`);
  const mid = (e) => [e.x + e.w / 2, e.y + e.h / 2];

  /* ---- Umwandeln ---- */
  const shared = { id: 'e1', x: 100, y: 100, w: 200, h: 200, z: 5, text: 'Fett und mehr', runs: [{ s: 0, e: 4, b: true }], italic: true, font: 'serif', author: 'Kim', tags: ['a'], reactions: { '👍': ['1'] }, link: 'https://example.org', layer: 'l_eins', groupId: 'g', locked: false };
  const note = { ...shared, type: 'sticky', fill: '#ffcee0', fontSize: 'auto' };
  const kept = ['id', 'z', 'text', 'runs', 'italic', 'font', 'author', 'reactions', 'link', 'layer', 'groupId'];
  for (const to of ['shape', 'text']) {
    const { el } = c.convertEl(note, to);
    assert.strictEqual(el.type, to);
    for (const k of kept) assert.deepStrictEqual(el[k], note[k], `Notiz → ${to}: ${k}`);
    assert.strictEqual(el.align, 'center', 'Ausrichtung bleibt, wie sie aussah');
    same(mid(el), mid(note), 'Mitte bleibt');
    assert.ok(safeEl(el) && !/NaN|undefined/.test(renderElement(safeEl(el))), 'lässt sich zeichnen');
  }
  // Wendekarte: Die obere Seite bleibt, die andere wird als Verlust genannt
  const cardNote = { ...note, tags: [], back: 'Antwort', tapAll: true };
  for (const [flipped, text, lost] of [[undefined, 'Fett und mehr', 'Rückseite'], [true, 'Antwort', 'Vorderseite']]) {
    for (const r of [c.convertEl({ ...cardNote, flipped }, 'shape'), c.convertEl({ ...cardNote, flipped }, 'text')]) same([r.el.text, r.lost, 'back' in r.el, 'flipped' in r.el, 'tapAll' in r.el, !!r.el.runs], [text, [lost], false, false, false, !flipped]);
    const r = c.frameFrom({ ...cardNote, flipped }, { title: 'F' });
    assert.ok(r.el.title === text && r.lost.includes(lost) && !('back' in r.el) && !('flipped' in r.el));
  }
  same(c.convertEl({ ...cardNote, back: '' }, 'shape').lost, [], 'leere Rückseite ist kein Verlust');
  const form = c.convertEl(note, 'shape');
  same([form.lost, form.el.tags, form.el.fill, form.el.shape], [[], ['a'], '#ffcee0', 'rect'], 'Notiz → Form verliert nichts');
  same(c.convertEl(note, 'text').lost, ['Schlagwörter'], 'Text kennt keine Schlagwörter: genannt');
  assert.ok(!('tags' in c.convertEl(note, 'text').el) && typeof c.convertEl(note, 'text').el.fontSize === 'number');
  same(c.convertEl({ ...note, tags: [] }, 'text').lost, [], 'leere Liste ist kein Verlust');
  // Hin und zurück bleibt der Inhalt, wie er war
  const back = c.convertEl(form.el, 'sticky');
  same(back.lost, []);
  for (const k of [...kept, 'tags', 'fill', 'x', 'y', 'w', 'h']) assert.deepStrictEqual(back.el[k], note[k], `hin und zurück: ${k}`);
  assert.ok(!['shape', 'stroke', 'strokeWidth', 'radius', 'dash'].some((k) => k in back.el), 'keine Reste der Form');
  const star = c.convertEl({ ...shared, type: 'shape', shape: 'star', fill: '#ffffff', stroke: '#ff0000', strokeWidth: 3, radius: 9 }, 'sticky');
  assert.strictEqual(star.lost.length, 2, 'Form und Rahmen werden genannt');
  same(c.convertEl({ ...shared, type: 'shape', shape: 'rect', radius: 20, fill: '#ffffff', stroke: 'none' }, 'sticky').lost, ['runde Ecken']);
  const free = { id: 't', type: 'text', x: 0, y: 0, w: 300, h: 40, text: 'Hallo', fontSize: 24, color: '#e03131', align: 'left' };
  same([c.convertEl(free, 'sticky').el.textColor, c.convertEl(free, 'sticky').el.fontSize, c.convertEl(free, 'sticky', '#93d275').el.fill, c.convertEl(free, 'sticky').el.align], ['#e03131', 24, '#93d275', 'left']);
  assert.ok(!('textColor' in c.convertEl({ ...free, color: '#1a1a1a' }, 'sticky').el), 'automatische Farbe bleibt automatisch');
  same([c.convertEl(free, 'shape').el.fill, c.convertEl(free, 'shape').el.stroke], ['transparent', '#1a1a1a'], 'Text → Form ist zu erkennen');
  assert.strictEqual(c.convertEl({ id: 'k', type: 'table' }, 'text').el.type, 'table', 'andere Arten bleiben');
  assert.strictEqual(c.convertEl(note, 'image').el, note, 'nur in bekannte Arten');

  /* ---- Karten ---- */
  const plain = { ...note, runs: undefined, italic: undefined, text: '\n Titel \nZeile 2\n\nZeile 4 ' };
  const task = c.convertEl(plain, 'card');
  same([task.lost, task.el.type, task.el.title, task.el.description, task.el.color], [[], 'card', 'Titel', 'Zeile 2\n\nZeile 4', '#ffcee0'], 'Notiz → Karte');
  for (const k of ['id', 'z', 'font', 'author', 'reactions', 'link', 'layer', 'groupId', 'tags', 'x', 'y', 'w', 'h']) assert.deepStrictEqual(task.el[k], plain[k], `Notiz → Karte: ${k}`);
  assert.ok(!['text', 'runs', 'fill', 'fontSize', 'align'].some((k) => k in task.el), 'keine Reste der Notiz');
  assert.ok(safeEl(task.el) && !/NaN|undefined/.test(renderElement(safeEl(task.el))));
  const again = c.convertEl(task.el, 'sticky');
  same([again.lost, again.el.text, again.el.fill, again.el.w, 'title' in again.el, 'color' in again.el], [[], 'Titel\nZeile 2\n\nZeile 4', '#ffcee0', 200, false, false], 'und zurück');
  const styledNote = c.convertEl({ ...note, runs: [{ s: 0, e: 4, l: 'https://example.org' }], rotation: 10, opacity: 0.5, statusCol: true }, 'card');
  same(c.convertEl({ ...free, level: 1 }, 'card').lost, ['Schriftformat', 'Überschrift'], 'farbige Überschrift');
  same(styledNote.lost, ['Schriftformat', 'Statusspalte', 'Links im Text', 'Drehung', 'Deckkraft'], 'Verluste genannt');
  assert.ok(!['rotation', 'opacity', 'statusCol', 'italic'].some((k) => k in styledNote.el));
  same(c.convertEl({ ...shared, runs: undefined, italic: undefined, type: 'shape', shape: 'star', fill: '#ffffff', stroke: 'none' }, 'card').el.color, '#4262ff', 'Weiß wäre als Kartenfarbe nicht zu sehen');
  // Lange erste Zeile: nichts geht verloren, an der Wortgrenze oder ohne halbes Zeichenpaar
  const words = 'Wort '.repeat(60).trim(), split = c.cardParts(words);
  assert.ok(split.title.length <= 100 && split.title.endsWith('Wort') && `${split.title} ${split.description}` === words);
  const solid = c.cardParts('x'.repeat(99) + '😀y');
  same(solid, { title: 'x'.repeat(99), description: '😀y' });
  same([c.cardParts('  '), c.cardParts(undefined)], [{ title: '', description: '' }, { title: '', description: '' }]);
  const small = c.convertEl({ ...free, w: 2000 }, 'card').el;
  same([small.w, small.h, mid(small)], [360, 140, mid({ ...free, w: 2000 })], 'Größe begrenzt, Mitte bleibt');
  const full = { id: 'k', type: 'card', x: 0, y: 0, w: 300, h: 140, title: 'T', description: 'D', color: '#4262ff', tags: ['x'], status: 'Offen', assignee: 'Kim', assigneeId: '4', due: '2026-02-01', priority: 'high', points: '5', key: 'VB-1', ext: { c: '1' }, blockedBy: ['b'], action: true, cf_eins: 'Wert' };
  const off = c.convertEl(full, 'sticky', '#93d275');
  same(off.lost, ['Status', 'Zuständige', 'Termine', 'Priorität', 'Story Points', 'Ticket', 'Blockiert durch', 'Maßnahme', 'Eigene Felder']);
  same(Object.keys(off.el).sort(), ['fill', 'fontSize', 'h', 'id', 'tags', 'text', 'type', 'w', 'x', 'y'], 'keine Reste der Karte');
  same([off.el.fill, off.el.h], ['#93d275', 160]);
  same(c.convertEl({ ...full, status: '', assignee: '', assigneeId: undefined, due: '', tags: [], blockedBy: [], action: false, priority: undefined, points: undefined, key: '', ext: undefined, cf_eins: '' }, 'text').lost, [], 'leere Felder sind kein Verlust');
  for (const to of ['text', 'shape']) {
    const { el, lost } = c.convertEl({ ...full, color: '#e03131' }, to);
    same([el.type, el.text, el.fill, lost.includes('Schlagwörter')], [to, 'T\nD', '#e03131', to === 'text']);
    assert.ok(!/NaN|undefined/.test(renderElement(safeEl(el))));
  }
  // Helle Kartenfarben: Status und Kürzel bleiben lesbar
  const chips = (color) => renderElement(safeEl({ ...full, color }));
  assert.ok(chips('#fff9b1').includes('fill="#495057">Offen') && chips('#4262ff').includes('fill="#4262ff">Offen'));

  /* ---- Zum Frame ---- */
  const f = c.frameFrom({ ...note, text: ' Ziele\n2027 ' }, { title: 'Frame 1', order: 3 });
  same([f.el.type, f.el.title, f.el.order, f.el.fill, f.el.id], ['frame', 'Ziele 2027', 3, '#ffcee0', 'e1']);
  assert.ok(!['text', 'runs', 'tags', 'reactions', 'fontSize', 'italic'].some((k) => k in f.el) && f.lost.length === 3, 'Format, Schlagwörter, Reaktionen genannt: ' + f.lost);
  assert.strictEqual(c.frameFrom({ ...note, text: '  ' }, { title: 'Frame 7' }).el.title, 'Frame 7', 'ohne Text ein freier Name');
  const long = c.frameFrom({ ...note, runs: undefined, italic: undefined, font: undefined, text: 'x'.repeat(199) + '😀 Rest' }, {});
  assert.ok(long.el.title.length === 199 && long.lost[0].includes('200'), 'kein halbes Zeichenpaar, Kürzung genannt');
  const slim = c.frameFrom({ ...free, rotation: 90 }, {}).el;
  assert.ok(slim.w >= 100 && slim.h >= 100 && !slim.rotation);
  near(mid(slim)[0], 150, 'Mitte bleibt auch gedreht');

  /* ---- Form in Linie ---- */
  const line = { id: 'k', type: 'connector', from: { x: 0, y: 0 }, to: { x: 1000, y: 0 }, routing: 'straight', stroke: '#e03131', strokeWidth: 4, dash: true, arrowStart: 'circle', arrowEnd: 'triangle', label: 'ja', labelPos: 0.2, waypoints: [{ x: 200, y: 100 }, { x: 800, y: 100 }], layer: 'l_eins', z: 3 };
  const box = { id: 'neu', type: 'shape', shape: 'rect', x: 0, y: 0, w: 160, h: 100 };
  const cut = c.splitLine(line, box, { x: 500, y: 100 }, () => null, 'k2');
  same([cut.first.id, cut.second.id, cut.first.to, cut.second.from, cut.first.from, cut.second.to], ['k', 'k2', { id: 'neu' }, { id: 'neu' }, line.from, line.to]);
  for (const part of [cut.first, cut.second]) for (const k of ['stroke', 'strokeWidth', 'dash', 'routing', 'arrowStart', 'arrowEnd', 'layer']) assert.strictEqual(part[k], line[k], `Stil bleibt: ${k}`);
  same([cut.first.label, cut.second.label, cut.first.waypoints, cut.second.waypoints], ['ja', '', [{ x: 200, y: 100 }], [{ x: 800, y: 100 }]], 'Beschriftung einmal, Knickpunkte bei ihrem Teil');
  near(mid(cut.shape)[0], 500, 'Form auf der Linie', 1);
  near(mid(cut.shape)[1], 100, 'Form auf der Linie', 1);
  assert.strictEqual(cut.shape.layer, 'l_eins');
  assert.strictEqual(c.splitLine({ ...line, labelPos: 0.9 }, box, { x: 500, y: 100 }, () => null, 'k2').second.label, 'ja', 'Beschriftung am hinteren Teil');
  const short = c.splitLine({ ...line, waypoints: undefined, to: { x: 120, y: 0 } }, box, null, () => null, 'k2');
  assert.ok(short.shape.w < 160 && short.shape.w >= 50, 'kurze Linie, kleinere Form');
  assert.strictEqual(c.splitLine({ ...line, from: { id: 'weg' } }, box, null, () => undefined, 'k2'), null, 'Linie ohne Ziel');
  for (const part of [short.first, short.second]) assert.ok(connectorGeom(part, (id) => id === 'neu' && short.shape));

  /* ---- Inhalt leeren ---- */
  const card = { id: 'c', type: 'card', title: 'T', description: 'D', tags: ['x'], assignee: 'Kim', assigneeId: '4', coAssignees: [{ name: 'B' }], start: '2026-01-01', due: '2026-02-01', cf_eins: 'Wert' };
  same(c.cleared(card, ['people', 'dates']), { id: 'c', type: 'card', title: 'T', description: 'D', tags: ['x'], cf_eins: 'Wert' }, 'nur das Gewählte');
  same(c.cleared(note, ['text']).text, '');
  assert.ok(!('runs' in c.cleared(note, ['text'])) && c.cleared(note, ['text']).tags.length === 1);
  assert.strictEqual(c.cleared(free, ['text', 'tags']), free, 'freie Texte bleiben, sie wären unauffindbar');
  assert.strictEqual(c.cleared(note, ['reactions']), note, 'Reaktionen entfernt nur der Server');
  same(['text', 'tags', 'people', 'dates', 'reactions'].map((k) => [note, card, free].map((e) => c.hasContent(e, k))), [[true, true, false], [true, true, false], [false, true, false], [false, true, false], [true, false, false]]);

  /* ---- Notizformat ---- */
  const wide = c.noteFormat(note, 'wide');
  near(wide.w / wide.h, 1.6, 'Verhältnis', 0.02);
  near(wide.w * wide.h, 40000, 'Fläche', 600);
  same(mid(wide), mid(note));
  assert.strictEqual(c.noteFormat(note, 'square'), note, 'schon quadratisch: unverändert');

  /* ---- Lasso: ab 90 % ---- */
  const loop = (x, y, w, h) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
  const hit = (el, path, get) => c.inLasso([el], path, get).length === 1;
  const sq = { id: 'q', type: 'shape', shape: 'rect', x: 0, y: 0, w: 100, h: 100 };
  same([100, 91, 89, 50].map((w) => hit(sq, loop(-10, -10, 10 + w, 120), () => null)), [true, true, false, false], 'Schwelle bei 90 %');
  assert.ok(hit(sq, loop(-10, -10, 120, 120).reverse(), () => null), 'Richtung ist gleichgültig');
  assert.ok(hit({ ...sq, rotation: 45 }, [{ x: 50, y: -25 }, { x: 125, y: 50 }, { x: 50, y: 125 }, { x: -25, y: 50 }], () => null), 'gedreht zählt die gedrehte Fläche');
  assert.ok(!hit({ ...sq, rotation: 45 }, loop(0, 0, 100, 100), () => null));
  const straight = { ...line, waypoints: undefined };
  same([950, 850].map((w) => hit(straight, loop(-5, -5, w, 10), () => null)), [true, false], 'Linien zählen nach Länge');
  assert.ok(hit({ id: 'p', type: 'pen', x: 0, y: 0, w: 10, h: 10, points: [[0, 0], [10, 10]] }, loop(-5, -5, 20, 20), () => null));
  assert.ok(!hit(sq, loop(-10, -10, 120, 120).slice(0, 2), () => null), 'zwei Punkte umschließen nichts');
  // Skizzen zählen nach Länge: ein dichter Kringel gegen eine lange Gerade mit nur zwei Punkten
  const curl = Array.from({ length: 100 }, (_, i) => [Math.cos(i / 5) * 20 + 20, Math.sin(i / 5) * 20 + 20]);
  const sketch = { id: 'p', type: 'pen', x: 0, y: 0, w: 2000, h: 40, points: [...curl, [2000, 20]] };
  same([hit(sketch, loop(-10, -10, 70, 70), () => null), hit(sketch, loop(-10, -10, 2020, 70), () => null), hit(sketch, loop(50, -10, 1960, 70), () => null)], [false, true, false], 'Skizzen zählen nach Länge');
  assert.ok(hit({ ...sketch, points: [[5, 5]] }, loop(0, 0, 10, 10), () => null) && !hit({ ...sketch, points: [] }, loop(0, 0, 10, 10), () => null), 'Punkt und leere Skizze');
  assert.ok(!hit({ ...straight, from: { id: 'weg' } }, loop(-5, -5, 2000, 10), () => undefined), 'Linie ohne Ziel');
  // Aufwand: geprüfte Kanten statt Zeit. Ohne Vorauswahl wären es je Element ein Vielfaches davon.
  const ring = (n, x, y, r) => Array.from({ length: n }, (_, i) => ({ x: x + Math.cos((i / n) * 2 * Math.PI) * r, y: y + Math.sin((i / n) * 2 * Math.PI) * r }));
  const at = (i, d) => ({ x: (i % 50) * d, y: Math.floor(i / 50) * d });
  const many = {
    Skizzen: Array.from({ length: 2000 }, (_, i) => ({ id: 'p' + i, type: 'pen', ...at(i, 50), w: 40, h: 40, points: Array.from({ length: 400 }, (_, k) => [Math.cos(k / 10) * 20 + 20, Math.sin(k / 10) * 20 + 20]) })),
    Linien: Array.from({ length: 2000 }, (_, i) => ({ id: 'l' + i, type: 'connector', from: at(i, 50), to: { x: at(i, 50).x + 40, y: at(i, 50).y + 30 }, routing: 'straight' })),
    Gedrehte: Array.from({ length: 2000 }, (_, i) => ({ id: 'n' + i, type: 'sticky', ...at(i, 50), w: 40, h: 40, rotation: 10, text: '' })),
  };
  for (const [name, els] of Object.entries(many)) {
    const cost = (path) => {
      const work = { steps: 0 };
      const n = c.inLasso(els, path, () => null, work).length;
      return [n, work.steps];
    };
    const far = cost(ring(1500, -5000, -5000, 300)), all = cost(ring(1500, 1250, 1000, 3000)), half = cost(ring(1500, 1250, 1000, 700));
    console.log(`Lasso, 2000 ${name}: fern ${far}, alles ${all}, teils ${half} (Treffer, geprüfte Kanten)`);
    same([far, all[0]], [[0, 0], 2000], `${name}: fern ohne Aufwand, umfasst alle`);
    assert.ok(all[1] < 2000 * 1600 && half[0] > 0 && half[0] < 2000 && half[1] < 2000 * 2500, `${name}: Aufwand bleibt begrenzt`);
  }
  const lengthy = { steps: 0 };
  assert.ok(c.inLasso(many.Gedrehte, ring(50000, 1250, 1000, 3000), () => null, lengthy).length === 2000 && lengthy.steps < 2000 * 4000, 'sehr lange Schlinge wird ausgedünnt');

  /* ---- Gerade Striche ---- */
  same(c.straightEnd({ x: 0, y: 0 }, { x: 100, y: 40 }), { x: 100, y: 40 }, 'freier Winkel');
  near(c.straightEnd({ x: 0, y: 0 }, { x: 100, y: 5 }).y, 0, 'rastet waagerecht ein');
  const diagonal = c.straightEnd({ x: 0, y: 0 }, { x: 100, y: 95 });
  near(diagonal.x, diagonal.y, 'rastet bei 45° ein');

  /* ---- Eckenradius: ohne eigenen Wert alles wie bisher ---- */
  for (const [k] of SHAPES) assert.strictEqual(shapeGeom(k, 1, 2, 80, 60, false, undefined), shapeGeom(k, 1, 2, 80, 60), k);
  assert.match(shapeGeom('rect', 0, 0, 80, 60, false, 1e6), /rx="30"/);
  same([cornerRadius(sq), cornerRadius({ ...sq, shape: 'roundrect' }), cornerRadius({ ...sq, radius: 12 })], [0, 15, 12]);
  same([5, -3, 1e9, NaN, '7', null].map((radius) => safeEl({ ...sq, radius }).radius), [5, 0, 500, undefined, undefined, undefined], 'fremde Werte begrenzt');
  assert.strictEqual(safeEl({ ...sq, shape: 'star', radius: 5 }).radius, undefined);

  /* ---- Hintergrundfarbe: Kontrast auf jedem Ton ---- */
  const lum = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  let worst = 99, grid = 99;
  for (let r = 0; r < 256; r += 17) for (let g = 0; g < 256; g += 17) for (let b = 0; b < 256; b += 17) {
    const bg = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
    worst = Math.min(worst, ratio(bg, u.inkOn(bg)), ratio(bg, u.titleInkOn(bg)));
    grid = Math.min(grid, ratio(bg, u.gridOn(bg)));
  }
  console.log(`Kleinster Kontrast über 4096 Farben: Schrift ${worst.toFixed(2)}, Raster ${grid.toFixed(2)}`);
  assert.ok(worst >= 4.5 && grid >= 1.25);
  const doc = (board) => renderSvgDocument([{ ...free, color: '#1a1a1a' }, { ...line, id: 'l', stroke: '#1a1a1a' }], { board }).svg;
  assert.strictEqual(doc(null), renderSvgDocument([{ ...free, color: '#1a1a1a' }, { ...line, id: 'l', stroke: '#1a1a1a' }]).svg, 'ohne Farbe unverändert');
  assert.ok(doc('#10203a').includes('#10203a') && !doc('#10203a').includes('#1a1a1a') && doc(null).includes('#1a1a1a'), 'Schrift und Linie folgen der Fläche');
  same([null, {}, { background: 'red' }, { background: '#12345' }, { background: '#10203A' }].map((s) => u.boardBackground(s)), [null, null, null, null, '#10203A']);
  console.log('Umwandeln und Leinwand: bestanden');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
