'use strict';
// Arbeiten auf der Fläche: Striche teilweise radieren (ink.js), Mindmaps ordnen (layout.js), Nachbarn finden (spatial.js),
// Frames mit ihren Linien bewegen, Anordnen und Größe ändern (core.js), Linienenden auf dem Umriss (render.js).
// Aufruf: npm run test:surface
const { sanitizeElement } = require('../lib/sanitize');

let failed = 0;
const check = (ok, msg) => {
  if (ok) return;
  failed++;
  if (failed <= 10) console.error('✗ ' + msg);
};
function random(seed) {
  let s = seed * 7919 + 1;
  return () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
}

// Ein Board im Speicher mit den echten Funktionen aus core.js: Änderungen, Verlauf und was andere tun
async function desk() {
  require('./dom-stub');
  globalThis.TextOps ||= require('../public/js/text-ops.js');
  globalThis.TextRuns ||= require('../public/js/text-runs.js');
  const { withRuns, fitsText, KEEP_MIN, TextSessions } = await import('../public/js/text-sync.js');
  const limits = require('../public/js/element-limits.js');
  const said = [], offered = [], pending = [];
  const T = (s, ...v) => (Array.isArray(s) ? s.reduce((a, part, i) => a + part + (v[i] ?? ''), '') : s);
  const sent = [], texts = new TextSessions((o) => sent.push(o), () => 1);
  const app = { els: new Map(), sel: new Set(), mine: new Set(), sync: { upsert: (el) => sent.push({ op: 'upsert', el }), remove() {}, texts, textSettled: () => app.settled !== false, op() {}, refuses: () => false, tableSeq: () => 0, pendingOps: () => pending }, emit() {}, viewOnly: false, editing: null };
  const editor = { value: '', style: {}, blur() {} };
  const none = () => {}, same = (x) => x;
  const core = require('./limit-cases').fromCore([
    'begin', 'commit', 'joinStep', 'joinTo', 'act', 'record', 'mayWrite', 'ownNote', 'setEl', 'updateEl', 'deleteEl', 'deleteEls', 'withOwnChanges', 'setWithText', 'writeEl', 'stepText', 'showEditedText', 'runsOf', 'cellValid', 'MAX_TYPED_CELLS', 'onlyTyped', 'applySnapshot', 'maySteps', 'skippedLines', 'noteCurrent', 'undo', 'takeBack', 'redo', 'absorbForeign',
    'applyRemoteOp', 'closeLostEdit', 'typedInto', 'abortEdit', 'cancelEditUI', 'createAndEdit', 'addAndType', 'finishEdit', 'deleteFramesWithContent', 'addElements', 'MAX_PASTE_LINES', 'pasteText', 'refuseEdit', 'ownBox', 'placeholder', 'cellsOut', 'clampCells',
    'cellLook', 'sameLooks', 'tableUndoPatch', 'FOLLOW_CELLS', 'otherSize', 'holdTable', 'followSteps', 'passOrder', 'holdOrders', 'dropFrom', 'dropOrder', 'stepOrder', 'selOrdered', 'tableOrder', 'holdSteps', 'dropUndone', 'checkSteps', 'LIST_KEYS', 'withOwnEntries', 'lockedSince', 'applyRemoteTableOp', 'applyRemoteStructs', 'tablePatch', 'tableStruct', 'tableWhole',
  ], {
    app, T, LOCALE: 'de', tx: null, drag: null, maxZ: 0, orderDirty: false, undoStack: [], redoStack: [], editor, plainEditor: editor, clone: (o) => JSON.parse(JSON.stringify(o)), getEl: (id) => app.els.get(id),
    toast: (text, ms, action) => said.push({ text, action }), offerLost: (text, why) => offered.push([text, why]), fitsText, withRuns, KEEP_MIN, TextOps: globalThis.TextOps, TextRuns: globalThis.TextRuns, TEXT_KEYS: ['text', 'title', 'label', 'description'],
    BLOCKED: Symbol('blocked'), TableOps: require('../public/js/table-ops.js'), uid: () => 'o' + Math.random(), followStruct() {}, isLocked: (e) => !!e?.locked, layerLocked: () => false, reviewLocked: () => false, offLayer: () => false, confirmDialog: async () => true,
    selectedEls: () => [...app.sel].map((id) => app.els.get(id)), frameChildren: (f) => [...app.els.values()].filter((e) => e.in === f.id), setSelection: (ids) => (app.sel = new Set(ids)),
    startEdit(id, opts) {
      core.begin();
      app.editing = { id, field: 'text', plain: '', plainRuns: [], drop: !!opts.drop, session: {} };
    },
    withinLimits: (l) => Object.assign([...l], { left: 0 }), layerOf: none, getActiveLayer: none, onActiveLayer: () => ({}), translated: same, twinShift: () => 0, makeElement: (type, x, y, o) => ({ id: 'neu' + app.els.size + Math.random(), type, x, y, ...o }), embedUrl: none, pasteUrlText: none,
    autoMind: none, followAnchors: none, scheduleSaveThumb: none, selectionChanged: none, markDirty: none, scheduleRender: none, renderOrder: () => false, placeOnLayer: same, fillFrameOrder: none, autoHeight: (el) => (el.type === 'text' ? { ...el, h: 8 + 20 * String(el.text).split('\n').length } : el), endComposition: none, newCardInUse: none, pauseKeys: none, layoutEditor: none, moveTyped: none,
    formatClosed: none, escXml: String, maxOf: (t) => limits.MAX[t.cell ? 'cell' : t.field],
  });
  const put = (...list) => list.forEach((el) => app.els.set(el.id, { type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: '', ...el }));
  return { ...core, app, sent, texts, editor, said, pending, offered, put, get: (id) => app.els.get(id), other: (id) => core.applyRemoteOp({ op: 'delete', id }), last: () => said.at(-1)?.text || '' };
}

// Lage und Größe mit den echten Funktionen aus core.js: bewegen, anordnen, kopieren, Größe ziehen
async function geometry() {
  require('./dom-stub');
  const { elBounds, waypointsOf, connectorGeom, rotOf, centerOfBox, rotatePoint, sideAnchor, shapeGeom } = await import('../public/js/render.js');
  const { unionRect, rectContains } = await import('../public/js/util.js');
  const spatial = await import('../public/js/spatial.js');
  globalThis.ReviewArea ||= require('../public/js/review-area.js');
  // Gesperrt sind die Ebene „zu“ und was die Prüfungen in holds festhalten
  const board = (els, sel, holds = []) => {
    const said = [], app = { reviewHolds: holds, els: new Map(els.map((e) => [e.id, { type: 'shape', shape: 'rect', w: 100, h: 100, ...e }])), sel: new Set(sel), view: { z: 1 }, settings: {} };
    const getEl = (id) => app.els.get(id), none = () => {}, drag = {}, undoStack = [];
    // Wie begin und commit: was sich geändert hat, wird ein Schritt oder gehört noch zum letzten
    const act = (fn) => {
      const before = new Map(app.els);
      fn();
      const changed = [...app.els].filter(([id, e]) => before.get(id) !== e), was = new Map(changed.map(([id]) => [id, before.get(id) || null]));
      if (changed.length && !core.joinStep(was, new Map(changed))) undoStack.push({ before: was, after: new Map(changed) });
    };
    const core = require('./limit-cases').fromCore([
      'frameChildren', 'withGroups', 'selectedEls', 'sizable', 'translated', 'resized', 'scaleEl', 'localResize', 'pageOfMovedFrame', 'insideMovedFrames', 'hasOwnPlace', 'carryLines', 'dotsOn', 'movingWithSel', 'nudge', 'joinStep', 'nudged', 'joinTo', 'collectForCopy', 'freeLooseEnds',
      'isLocked', 'layerLocked', 'reviewLocked', 'arrangeUnits', 'unitBox', 'moveUnits', 'along', 'lineUp', 'alignSel', 'distributeSel', 'packSel', 'snapSelToGrid', 'setGeometry',
    ], {
      app, drag, undoStack, guides: [], getEl, setEl: (el) => app.els.set(el.id, el), act, bounds: (e) => elBounds(e, getEl), elBounds, waypointsOf, connectorGeom, rotOf, centerOfBox, unionRect, rectContains, rotatePoint, ...spatial,
      clone: (o) => JSON.parse(JSON.stringify(o)), layerOf: (e) => (e.layer === 'zu' ? { locked: true } : null), followersOf: () => new Set(), reanchorMoved: none, foldedBelow: () => [], autoHeight: (e) => e,
      gridSize: () => 20, toast: (m) => said.push(m), T: String, applyGeom: (o, n) => app.els.set(o.id, n),
    });
    return { ...core, app, drag, said, undoStack, get: getEl, at: (id) => [getEl(id).x, getEl(id).y] };
  };
  const eq = (got, want, msg) => check(JSON.stringify(got) === JSON.stringify(want), `${msg}: ${JSON.stringify(got)}`);
  const line = (id, from, to, waypoints) => ({ id, type: 'connector', from, to, ...(waypoints ? { waypoints } : {}) });
  const F = { id: 'f', type: 'frame', x: 0, y: 0, w: 600, h: 400 };
  const A = { id: 'a', x: 50, y: 50 }, B = { id: 'b', x: 400, y: 50 }, out = { id: 'o', x: 900, y: 50 };

  // Gehaltene Pfeiltaste
  {
    const b = board([A, B], ['a']);
    b.nudge(1, 0);
    for (let i = 0; i < 400; i++) b.nudge(1, 0, true);
    eq([b.undoStack.length, b.undoStack[0].before.get('a').x, b.undoStack[0].after.get('a').x], [1, 50, 451], 'gehaltene Pfeiltaste ist ein Schritt');
    b.nudge(1, 0);
    eq(b.undoStack.length, 2, 'ein neuer Druck ist ein neuer Schritt');
    b.app.els.set('a', { ...b.get('a'), text: 'von jemand anderem' });
    b.nudge(1, 0, true);
    eq([b.undoStack.length, b.undoStack[2].before.get('a').text], [3, 'von jemand anderem'], 'fremde Änderung beendet den Schritt');
    b.undoStack.push({ before: new Map(), after: new Map() });
    b.nudge(1, 0, true);
    eq(b.undoStack.length, 5, 'nach einem anderen Schritt beginnt ein neuer');
  }

  // Zellauswahl, nachdem das eigene Rückgängigmachen Zeilen oder Spalten weggenommen hat
  {
    const cellSel = { id: 't', r0: 3, c0: 1, r1: 5, c1: 4 }, app = { cellSel, emit() {} };
    const cells = require('./limit-cases').fromCore(['cellsOut', 'clampCells'], { app, getEl: () => ({ type: 'table', rows: 4, cols: 3 }) });
    eq(cells.cellsOut(), 1, 'Auswahl ragt hinaus');
    cells.clampCells();
    eq([app.cellSel, cells.cellsOut()], [{ id: 't', r0: 3, c0: 1, r1: 3, c1: 2 }, 0], 'Auswahl endet am Rand');
    app.cellSel = { ...cellSel, r0: 4 };
    eq(cells.cellsOut(), 2, 'nichts davon übrig');
    cells.clampCells();
    eq(app.cellSel, { id: 't', r0: 3, c0: 1, r1: 3, c1: 2 }, 'letzte Zeile');
  }

  // Pfeil mit einem angedockten und einem freien Ende
  const free = line('p', { id: 'a' }, { x: 300, y: 300 });
  const ways = { Pfeiltasten: (b) => b.nudge(100, 0), 'X-Eingabe': (b) => b.setGeometry({ x: 100 }) };
  for (const [name, go] of Object.entries(ways)) {
    let b = board([F, A, free], ['f']);
    go(b);
    eq([b.at('a'), b.get('p').to], [[150, 50], { x: 400, y: 300 }], `freies Ende im Frame wandert mit (${name})`);
    // Das freie Ende liegt außerhalb: Es bleibt stehen, wie ein Element dort
    b = board([F, A, line('p', { id: 'a' }, { x: 700, y: 300 })], ['f']);
    go(b);
    eq([b.at('a'), b.get('p').to], [[150, 50], { x: 700, y: 300 }], `freies Ende außerhalb bleibt (${name})`);
    // Knickpunkte zwischen Inhalten, auch gesperrte Linien; zu einem Element außerhalb bleiben sie
    b = board([F, A, B, out, line('ab', { id: 'a' }, { id: 'b' }, [{ x: 200, y: 300 }]), line('ao', { id: 'a' }, { id: 'o' }, [{ x: 200, y: 300 }]), { ...line('l', { id: 'a' }, { id: 'b' }, [{ x: 200, y: 200 }]), locked: true }], ['f']);
    go(b);
    eq([b.get('ab').waypoints, b.get('ao').waypoints, b.get('l').waypoints], [[{ x: 300, y: 300 }], [{ x: 200, y: 300 }], [{ x: 300, y: 200 }]], `Knickpunkte (${name})`);
    // Was die Moderation sperrt, bleibt liegen, und mit ihm der Pfeil daran
    b = board([F, { ...A, modLock: true }, B, free, { ...line('m', { id: 'b' }, { x: 300, y: 300 }), modLock: true }], ['f']);
    go(b);
    eq([b.at('a'), b.at('b'), b.get('p').to, b.get('m').to], [[50, 50], [500, 50], { x: 300, y: 300 }, { x: 300, y: 300 }], `Gesperrtes bleibt (${name})`);
  }
  let b = board([F, A, B, out, free, line('q', { id: 'a' }, { x: 700, y: 300 }), line('ao', { id: 'a' }, { id: 'o' }), line('ab', { id: 'a' }, { id: 'b' })], ['f']);
  eq(b.frameChildren(b.get('f')).map((e) => e.id), ['a', 'b', 'p', 'ab'], 'Inhalt des Frames');
  eq(b.collectForCopy(['f']).map((e) => e.id).sort(), ['a', 'ab', 'b', 'f', 'p'], 'Kopie des Frames');
  eq(b.collectForCopy(['a']).map((e) => e.id), ['a'], 'ohne Frame bleibt der Pfeil zurück');
  eq([b.movingWithSel().ids, b.movingWithSel(true).ids], [['f', 'a', 'b', 'p'], ['f', 'a', 'b', 'p', 'ab']], 'gezogen wird nur, was eine eigene Lage hat, kopiert alles');
  // Ausrichten: gleicher Weg nimmt den Knick mit, verschiedene Wege nicht
  const bent = line('ab', { id: 'a' }, { id: 'b' }, [{ x: 200, y: 300 }]);
  b = board([A, { ...B, x: 50, y: 300 }, { id: 'c', x: 0, y: 600 }, bent], ['a', 'b', 'c']);
  b.alignSel('left');
  eq([b.at('a'), b.at('b'), b.get('ab').waypoints], [[0, 50], [0, 300], [{ x: 150, y: 300 }]], 'Ausrichten mit gleichem Weg');
  b = board([A, { ...B, x: 80 }, { id: 'c', x: 0, y: 600 }, bent], ['a', 'b', 'c']);
  b.alignSel('left');
  eq(b.get('ab').waypoints, [{ x: 200, y: 300 }], 'Ausrichten mit verschiedenen Wegen');

  // Aneinanderreihen: Gruppen als Einheit, Gedrehtes nach seiner Hülle
  b = board([{ id: 's', x: 0, y: 0, w: 200, groupId: 'g' }, { id: 't', x: 50, y: 20, groupId: 'g' }, { id: 'c', x: 300, y: 0 }], ['s', 't', 'c']);
  b.packSel('h', 0);
  eq(['s', 't', 'c'].map(b.at), [[0, 0], [50, 20], [200, 0]], 'Lückenlos mit Gruppe');
  b = board([{ id: 'r', x: 0, y: 0, w: 200, rotation: 90 }, { id: 'c', x: 300, y: 0 }], ['r', 'c']);
  b.packSel('h', 10);
  eq(Math.round(b.get('c').x), 160, 'fester Abstand neben Gedrehtem');

  // Raster: Frame mit Inhalt, Gruppe als Ganzes; selbst Ausgewähltes im Frame rückt für sich
  const near = [{ ...F, x: 9, y: 9, w: 605 }, { id: 'a', x: 50, y: 53 }];
  b = board(near, ['f']);
  b.snapSelToGrid();
  eq([b.at('f'), b.get('f').w, b.at('a')], [[0, 0], 600, [41, 44]], 'Raster mit Frame-Inhalt');
  b = board(near, ['f', 'a']);
  b.snapSelToGrid();
  eq([b.at('f'), b.at('a')], [[0, 0], [40, 40]], 'Raster mit ausgewähltem Inhalt');
  b = board([{ id: 's', x: 9, y: 9, w: 195, groupId: 'g' }, { id: 't', x: 58, y: 20, groupId: 'g' }, { id: 'c', x: 311, y: 0, w: 95 }], ['s', 't', 'c']);
  b.snapSelToGrid();
  eq([b.at('s'), b.at('t'), b.get('s').w, b.at('c'), b.get('c').w], [[0, 0], [49, 11], 195, [320, 0], 100], 'Raster mit Gruppe');

  // Freie Linien einer Gruppe gehen mit und zählen zur Hülle, gesperrte bleiben liegen
  const group = [{ id: 't', type: 'text', x: 309, y: 20, groupId: 'g' }, { ...line('l', { x: 289, y: 130 }, { x: 489, y: 130 }), groupId: 'g' }];
  const orders = { Lückenlos: (d) => d.packSel('h', 0), Links: (d) => d.alignSel('left'), Raster: (d) => d.snapSelToGrid() };
  const lands = { Lückenlos: 100, Links: 0, Raster: 280 };
  for (const [name, go] of Object.entries(orders)) {
    b = board([{ id: 'c', x: 0, y: 0 }, ...group], ['c', 't', 'l']);
    go(b);
    eq([b.get('l').from.x, b.get('l').to.x, b.at('t')[0], b.get('t').w], [lands[name], lands[name] + 200, lands[name] + 20, 100], `${name}: Gruppe mit freier Linie`);
    for (const lock of [{ locked: true }, { modLock: true }, { layer: 'zu' }]) {
      b = board([{ id: 'c', x: 0, y: 0 }, group[0], { ...group[1], ...lock }], ['c', 't', 'l']);
      go(b);
      eq([b.get('l').from.x, b.at('t')[0] < 309], [289, true], `${name}: gesperrte Linie der Gruppe bleibt ${JSON.stringify(lock)}`);
    }
    b = board([{ id: 'c', x: 0, y: 0 }, ...group], ['c', 't', 'l'], ['l']);
    go(b);
    eq(b.get('l').from.x, 289, `${name}: Linie in Prüfung bleibt`);
  }
  b = board([{ id: 'c', x: 0, y: 0 }, { ...out, x: 2000 }, group[0], { ...line('l', { id: 't' }, { id: 'o' }, [{ x: 700, y: 300 }]), groupId: 'g' }], ['c', 't', 'l']);
  b.packSel('h', 0);
  eq([b.at('t'), b.at('o')], [[100, 20], [2000, 50]], 'eine Linie nach außen macht die Gruppe nicht breiter');
  // Eine einzelne Gruppe: ihre Teile aneinanderreihen
  b = board([{ id: 's', x: 0, y: 0, groupId: 'g' }, { id: 't', x: 250, y: 20, groupId: 'g' }], ['s', 't']);
  b.packSel('h', 10);
  eq([b.at('t'), b.said], [[110, 20], []], 'Lückenlos in einer Gruppe');
  b = board([A], ['a']);
  b.packSel('h', 0);
  eq(b.said.length, 1, 'ein Element allein: Hinweis');

  // Ebenen- und Prüfungssperre: Linie und Element bleiben liegen, der Rest des Frames wandert
  const inner = { id: 'i', type: 'frame', x: 20, y: 20, w: 200, h: 350 }, deep = line('d', { id: 'a' }, { x: 100, y: 300 });
  for (const [name, go] of Object.entries(ways)) {
    b = board([F, A, B, { ...free, layer: 'zu' }, { ...bent, layer: 'zu' }], ['f']);
    go(b);
    eq([b.at('a'), b.get('p').to, b.get('ab').waypoints], [[150, 50], { x: 300, y: 300 }, [{ x: 200, y: 300 }]], `Linien auf gesperrter Ebene (${name})`);
    b = board([F, { ...A, layer: 'zu' }, B, free], ['f']);
    go(b);
    eq([b.at('a'), b.at('b'), b.get('p').to], [[50, 50], [500, 50], { x: 300, y: 300 }], `Element auf gesperrter Ebene (${name})`);
    b = board([F, inner, A, B, deep], ['f'], ['i']);
    go(b);
    eq([b.at('i'), b.at('a'), b.get('d').to, b.at('b')], [[20, 20], [50, 50], { x: 100, y: 300 }, [500, 50]], `geprüfter Frame im Frame (${name})`);
    // Selbst gewählte Linie nach außen: Ihr freies Ende geht mit, gesperrt nicht
    const away = line('q', { id: 'a' }, { x: 700, y: 300 });
    b = board([F, A, away], ['f', 'q']);
    go(b);
    eq([b.at('a'), b.get('q').to], [[150, 50], { x: 800, y: 300 }], `gewählte Linie nach außen (${name})`);
    b = board([F, A, { ...away, locked: true }], ['f', 'q']);
    go(b);
    eq(b.get('q').to, { x: 700, y: 300 }, `gesperrte gewählte Linie (${name})`);
  }

  // X und Größe zugleich bei Gedrehtem; nur eine Angabe wie bisher
  b = board([{ id: 'r', x: 30, y: 0, rotation: 90 }], ['r']);
  b.setGeometry({ x: 0, h: 200 });
  const hull = elBounds(b.get('r'), b.get);
  eq([Math.round(hull.x), Math.round(hull.w), b.get('r').h], [0, 200, 200], 'X und Höhe bei Gedrehtem');
  b = board([{ ...F, w: 200, h: 200 }, A, out], ['f']);
  b.setGeometry({ x: 100, w: 1000 });
  eq([b.at('f'), b.at('a'), b.at('o'), b.get('f').w], [[100, 0], [150, 50], [900, 50], 1000], 'Frame nimmt mit, was vor dem Vergrößern darin lag');

  // Flache Striche am Seitengriff
  const pull = (w, h, handle, dx, dy, shiftKey) => {
    const pen = { id: 'p', type: 'pen', x: 0, y: 0, w, h, points: [[0, 0], [w, h]] }, bd = board([pen], ['p']);
    Object.assign(bd.drag, { origs: [pen], handle });
    bd.localResize({ shiftKey }, { x: dx, y: dy }, { w: { x: 0, y: 0 } });
    return bd.get('p');
  };
  let p = pull(200, 1, 'e', 20, 0, true);
  eq([Math.round(p.w), p.h < 2], [220, true], 'waagerechter Strich mit Umschalt');
  p = pull(200, 3, 'e', 20, 0, false);
  eq([p.w, p.h, ...p.points[1]].map(Math.round), [220, 3, 220, 3], 'flacher Strich wird nur breiter');
  p = pull(200, 1, 'e', -100, 0, true);
  eq([p.w, p.h, ...p.points[1]].map(Math.round), [100, 1, 100, 1], 'flacher Strich lässt sich mit Umschalt verkleinern');
  p = pull(200, 8, 'e', -100, 0, true);
  eq([p.w, p.h, ...p.points[1]].map(Math.round), [100, 4, 100, 4], 'auch mit Seitenverhältnis');
  p = pull(200, 8, 'e', -500, 0, true);
  eq([p.w, p.h].map(Math.round), [10, 4], 'bis zum Mindestmaß der langen Seite');
  p = pull(200, 100, 'se', -500, -500, false);
  eq([p.w, p.h], [10, 10], 'Mindestmaß bleibt');
  p = pull(200, 100, 'e', -500, 0, true);
  eq([p.w, p.h], [20, 10], 'Mindestmaß mit Seitenverhältnis');
  eq(board([], []).resized({ id: 'p', type: 'pen', x: 0, y: 0, w: 200, h: 1, points: [[0, 0], [200, 1]] }, 300, 1).points[1], [300, 1], 'Breite eingeben streckt die Höhe nicht');

  // Notizen und Quadrate aufziehen
  const { boxFrom } = spatial;
  eq(boxFrom({ x: 20, y: 40 }, { x: 100, y: 200 }, true), { x: 20, y: 40, w: 160, h: 160 }, 'Quadrat nach rechts unten');
  eq(boxFrom({ x: 200, y: 200 }, { x: 100, y: 160 }, true), { x: 100, y: 100, w: 100, h: 100 }, 'Quadrat nach links oben');
  eq(boxFrom({ x: 200, y: 200 }, { x: 100, y: 160 }), { x: 100, y: 160, w: 100, h: 40 }, 'Rechteck');
  check(/draftRect = boxFrom\(\{ x: snapV\(s\.w\.x\), y: snapV\(s\.w\.y\) \}/.test(require('fs').readFileSync(require('path').join(__dirname, '../public/js/core.js'), 'utf8')), 'Aufziehen beginnt am Raster');

  // Linienenden liegen auf der gezeichneten Form: Abstand jeder Seitenmitte zum Pfad
  const trace = (d) => {
    const pts = [], n = (s) => s.match(/-?[\d.]+(?:e-?\d+)?/g)?.map(Number) || [];
    let x = 0, y = 0, sx = 0, sy = 0;
    const to = (fn, steps = 200) => { for (let i = 1; i <= steps; i++) pts.push(fn(i / steps)); [x, y] = pts.at(-1); };
    const straight = (ex, ey, ox = x, oy = y) => to((t) => [ox + (ex - ox) * t, oy + (ey - oy) * t]);
    for (const [, c, args] of d.matchAll(/([MHVLCQAZ])([^MHVLCQAZ]*)/g)) {
      const a = n(args), ox = x, oy = y;
      if (c === 'M') { [x, y] = [sx, sy] = a; pts.push([x, y]); }
      else if (c === 'H') straight(a[0], y);
      else if (c === 'V') straight(x, a[0]);
      else if (c === 'L') straight(a[0], a[1]);
      else if (c === 'Z') straight(sx, sy);
      else if (c === 'Q') to((t) => [0, 1].map((k) => (1 - t) ** 2 * [ox, oy][k] + 2 * t * (1 - t) * a[k] + t * t * a[2 + k]));
      else if (c === 'C') for (let i = 0; i < a.length; i += 6) { const [px, py] = [x, y]; to((t) => [0, 1].map((k) => (1 - t) ** 3 * [px, py][k] + 3 * t * (1 - t) ** 2 * a[i + k] + 3 * t * t * (1 - t) * a[i + 2 + k] + t ** 3 * a[i + 4 + k])); }
      else if (c === 'A') {
        // Nur der große Bogen der runden Sprechblase: Mittelpunkt aus ihren Maßen
        const [rx, ry] = a, cx = 100, cy = ry, from = Math.atan2((oy - cy) / ry, (ox - cx) / rx), span = 2 * Math.PI - (25 * Math.PI) / 180;
        to((t) => [cx + Math.cos(from + span * t) * rx, cy + Math.sin(from + span * t) * ry], 800);
      }
    }
    return pts;
  };
  for (const kind of ['callout', 'bubble', 'cloud', 'package', 'document']) {
    const pts = trace(/ d="([^"]+)"/.exec(shapeGeom(kind, 0, 0, 200, 200))[1]);
    for (const side of ['top', 'right', 'bottom', 'left']) {
      const q = sideAnchor({ x: 0, y: 0, w: 200, h: 200, shape: kind }, side);
      const gap = Math.min(...pts.map(([x, y]) => Math.hypot(x - q.x, y - q.y)));
      check(gap < 2, `${kind} ${side}: Linie endet ${gap.toFixed(1)} neben der Form`);
    }
  }
}

async function history() {
  const line = (id, a, b) => ({ id, type: 'connector', from: { id: a }, to: { id: b } });
  const ends = (el) => el && [el.from.id, el.to.id].join('-');

  // Nur verschoben, von anderen gelöscht: bleibt gelöscht, bei Rückgängig wie bei Wiederholen
  let d = await desk();
  d.put({ id: 'a' }, { id: 'b' }, { id: 'c' });
  d.act(() => ['a', 'b', 'c'].forEach((id) => d.updateEl(id, { x: 50 })));
  d.other('a');
  d.other('b');
  d.undo();
  check(!d.get('a') && !d.get('b') && d.get('c').x === 0 && /^2 Elemente gibt es nicht mehr/.test(d.last()), 'fremd Gelöschtes bleibt gelöscht: ' + d.last());
  d.redo();
  check(!d.get('a') && d.get('c').x === 50, 'auch beim Wiederholen');

  // Selbst Gelöschtes kommt zurück, samt Verbindung; danach lässt es sich wieder löschen und zurückholen
  d = await desk();
  d.put({ id: 'a', text: 'A' }, { id: 'b' }, line('ab', 'a', 'b'));
  d.act(() => d.updateEl('a', { x: 5 }));
  d.deleteEls(['a']);
  check(!d.get('a') && !d.get('ab') && !!d.get('b'), 'gelöscht mit Verbindung');
  d.undo();
  check(d.get('a')?.text === 'A' && ends(d.get('ab')) === 'a-b' && !d.last(), 'selbst Gelöschtes ist zurück');
  d.undo();
  check(d.get('a').x === 0, 'der Schritt davor geht weiter');
  d.redo();
  d.redo();
  check(!d.get('a') && !d.get('ab'), 'wieder gelöscht');
  d.undo();
  check(!!d.get('a') && !!d.get('ab'), 'und wieder zurück');

  // Das andere Ende der eigenen gelöschten Verbindung ist inzwischen fort: keine unsichtbare Linie
  d = await desk();
  d.put({ id: 'a' }, { id: 'b' }, line('ab', 'a', 'b'));
  d.deleteEls(['a']);
  d.other('b');
  d.undo();
  check(!!d.get('a') && !d.get('ab') && !d.get('b'), 'Verbindung ohne zweites Ende kommt nicht zurück');

  // Umgehängte Verbindung: Das alte Ziel ist gelöscht, sie bleibt am neuen
  d = await desk();
  d.put({ id: 'a' }, { id: 'b' }, { id: 'c' }, line('l', 'a', 'b'));
  d.act(() => d.setEl(line('l', 'a', 'c')));
  d.other('b');
  d.undo();
  check(ends(d.get('l')) === 'a-c', 'Verbindung hängt nie an Gelöschtem: ' + ends(d.get('l')));

  // Gemischter Schritt: Eigenes zurück, fremd Gelöschtes nicht, Umgewandeltes ebenso wenig
  d = await desk();
  d.put({ id: 'a', groupId: 'g' }, { id: 'b', groupId: 'g' }, { id: 'c' });
  d.act(() => {
    d.deleteEl('c');
    d.updateEl('a', { groupId: undefined });
    d.setEl({ ...d.get('b'), type: 'frame', title: 'B', groupId: undefined });
  });
  d.other('b');
  d.undo();
  check(!!d.get('c') && d.get('a').groupId === 'g' && !d.get('b') && /^1 Element gibt/.test(d.last()), 'gemischter Schritt');

  // Während der eigenen Geste gelöscht: Der Schritt holt es nicht zurück
  d = await desk();
  d.put({ id: 'a' }, { id: 'b' });
  d.begin();
  d.updateEl('a', { x: 9 });
  d.updateEl('b', { x: 9 });
  d.other('a');
  d.commit();
  d.undo();
  check(!d.get('a') && d.get('b').x === 0, 'mitten in der Geste gelöscht');

  // Texte gehen als Eingabeschritte hinaus: Was andere schrieben und hier noch fehlt, bleibt stehen, samt Formatierung
  const bold = (s, e) => [{ s, e, b: true }];
  const typed = (list) => list.filter((o) => o.op === 'ttext');
  for (const [el, field, own, theirs, want] of [
    [{ type: 'sticky', text: 'Einkauf' }, 'text', 'Einkauf Milch', 'Einkauf Milch heute', 'Einkauf heute'],
    [{ type: 'frame', title: 'Woche' }, 'title', 'Woche 3', 'Meine Woche 3', 'Meine Woche'],
    [{ type: 'card', title: 'T', description: 'Rest' }, 'description', 'Rest neu', 'Der Rest neu', 'Der Rest'],
    [{ type: 'connector', label: 'ja', from: { x: 0 }, to: { x: 1 } }, 'label', 'ja klar', 'ja klar doch', 'ja doch'],
  ]) {
    d = await desk();
    d.put({ id: 'a', ...el });
    d.act(() => d.updateEl('a', { [field]: own }));
    d.sent.length = 0;
    d.undo();
    check(d.get('a')[field] === el[field] && !d.sent.some((o) => o.op === 'upsert' && o.el[field] !== own && o.el[field] !== el[field]), `${field}: sofort zurückgenommen`);
    check(d.sent.find((o) => o.op === 'upsert').el[field] === own && d.sent.some((o) => o.op === 'tsync'), `${field}: nicht als ganzes Feld gesendet`);
    const [s] = d.texts.of('a');
    d.texts.onSync({ key: `a|f|${field}`, seq: 5, text: theirs, ...(field === 'text' ? { runs: bold(14, 19) } : {}) });
    const [step] = typed(d.sent);
    check(s.value === want && globalThis.TextOps.apply(theirs, step.ops) === want, `${field}: Fremdes bleibt: ${s.value}`);
    if (field === 'text') check(JSON.stringify(s.runs) === JSON.stringify(bold(8, 13)), 'auch fett: ' + JSON.stringify(s.runs));
  }
  // Nur die Formatierung zurückgenommen, und beides zugleich
  d = await desk();
  d.put({ id: 'a', text: 'eins zwei', runs: bold(0, 4) });
  d.act(() => d.setEl({ ...d.get('a'), text: 'eins zwei drei', runs: bold(5, 9) }));
  d.undo();
  check(d.get('a').text === 'eins zwei' && JSON.stringify(d.get('a').runs) === JSON.stringify(bold(0, 4)), 'Text und Formatierung zurück: ' + JSON.stringify(d.get('a')));
  d.redo();
  check(d.get('a').text === 'eins zwei drei' && JSON.stringify(d.get('a').runs) === JSON.stringify(bold(5, 9)), 'und wiederholt: ' + JSON.stringify(d.get('a')));
  // Text über der Grenze gibt es nur im Ganzen, gelöschte Elemente behalten keine offene Eingabe
  d = await desk();
  d.put({ id: 'a', text: 'x'.repeat(100001) });
  d.act(() => d.updateEl('a', { text: 'kurz' }));
  d.undo();
  check(d.get('a').text.length === 100001 && !d.texts.of('a').length, 'zu langer Text kommt im Ganzen zurück');
  // Eine eigene ganze Änderung ist noch offen: Auch die nächste geht im Ganzen, und keine Sitzung mit altem Stand bleibt zurück
  d = await desk();
  d.put({ id: 'a', type: 'shape', text: 'A' });
  d.act(() => d.updateEl('a', { text: 'Alpha Beta' }));
  d.undo();
  check(d.texts.of('a').length === 1, 'als Schritt zurückgenommen');
  d.app.settled = false;
  d.sent.length = 0;
  d.redo();
  check(!d.texts.of('a').length && d.sent.some((o) => o.op === 'upsert' && o.el.text === 'Alpha Beta'), 'danach im Ganzen wiederholt: ' + JSON.stringify(d.sent));
  // Der zweite Schritt an einer Tabelle lässt den ersten in einer anderen Zelle stehen
  d = await desk();
  d.put({ id: 't', type: 'table', rows: 1, cols: 2, cells: [['K', 'b']] });
  d.act(() => d.tablePatch(d.get('t'), { cells: [[0, 1, '=1']] }));
  d.act(() => d.tablePatch(d.get('t'), { cells: [[0, 0, 'K neu']] }));
  d.undo();
  d.undo();
  check(d.get('t').cells[0].join() === 'K,b' && d.texts.of('t').length === 1 && d.texts.of('t')[0].value === 'K', 'zwei Tabellenschritte: ' + JSON.stringify(d.get('t').cells));
  // Zellen: reiner Text als Schritte, Formeln im Ganzen
  for (const [now, steps] of [['neu', 1], ['=1+1', 0]]) {
    d = await desk();
    d.put({ id: 't', type: 'table', rows: 1, cols: 2, cells: [['alt', 'b']] });
    d.act(() => d.tablePatch(d.get('t'), { cells: [[0, 0, now]] }));
    d.undo();
    check(d.get('t').cells[0][0] === 'alt' && d.texts.of('t').length === steps, `Zelle zurück (${now})`);
  }

  // Neu angelegt und von anderen gelöscht: Rückgängig und Wiederholen bringen es nicht wieder
  d = await desk();
  d.act(() => d.setEl({ id: 'n', type: 'sticky', text: 'neu' }));
  d.undo();
  d.redo();
  check(!!d.get('n'), 'Anlegen wiederholt');
  d.other('n');
  d.undo();
  d.redo();
  check(!d.get('n'), 'fremd gelöscht, nicht wiederholt');

  // Zwischendurch fort und wieder da (verborgen und aufgedeckt, gelöscht und zurückgeholt): Der Schritt löscht es nicht
  const back = (el) => d.applyRemoteOp({ op: 'upsert', el: { type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: '', ...el } });
  d = await desk();
  d.act(() => d.setEl({ id: 'n', type: 'sticky' }));
  d.other('n');
  d.undo();
  back({ id: 'n', text: 'wieder da' });
  d.redo();
  check(d.get('n')?.text === 'wieder da', 'Anlegen wiederholt: Aufgedecktes bleibt');
  d.undo();
  check(!!d.get('n'), 'auch danach');
  d = await desk();
  d.act(() => ['p', 'q', 'r'].forEach((id) => d.setEl({ id, type: 'sticky' })));
  d.other('q');
  d.undo();
  back({ id: 'q' });
  d.redo();
  check(['p', 'q', 'r'].every(d.get), 'drei eingefügt, eines zwischendurch fort');
  d = await desk();
  d.put({ id: 'n' });
  d.deleteEls(['n']);
  d.undo();
  d.other('n');
  d.redo();
  back({ id: 'n' });
  d.undo();
  check(!!d.get('n'), 'Rückgängig eines Löschens löscht nie');
  // Einer mitgelöschten Linie fehlt nur vorübergehend ein Ende: Sie kommt beim nächsten Mal wieder
  d = await desk();
  d.put({ id: 'a' }, { id: 'b' }, line('ab', 'a', 'b'));
  d.deleteEls(['a']);
  d.other('b');
  d.undo();
  check(!d.get('ab'), 'ohne Ende keine Linie');
  back({ id: 'b' });
  d.redo();
  d.undo();
  check(ends(d.get('ab')) === 'a-b', 'mit beiden Enden ist sie wieder da');
  d = await desk();
  d.put({ id: 'a' }, { id: 'b' });
  d.act(() => d.setEl(line('ab', 'a', 'b')));
  d.deleteEls(['ab']);
  d.other('b');
  d.undo();
  back({ id: 'b' });
  d.undo();
  d.redo();
  check(ends(d.get('ab')) === 'a-b', 'auch über zwei Schritte');
  // Danach löscht sie jemand anders: Dabei bleibt es
  d.other('ab');
  d.redo();
  d.undo();
  check(!!d.get('a') && !d.get('ab'), 'fremd gelöschte Linie bleibt gelöscht');

  // Eine fremde Linie am eigenen neuen Element geht mit und kommt mit ihm wieder
  d = await desk();
  d.put({ id: 'b' });
  d.act(() => d.setEl({ id: 'n', type: 'sticky' }));
  d.put(line('nb', 'n', 'b'));
  d.undo();
  check(!d.get('n') && !d.get('nb'), 'Linie geht mit');
  d.redo();
  check(!!d.get('n') && ends(d.get('nb')) === 'n-b', 'und kommt wieder');
  d.undo();
  check(!d.get('n') && !d.get('nb'), 'und geht wieder mit');

  // Der Knopf in der Meldung meint sein Löschen, nicht den letzten Schritt
  d = await desk();
  d.put({ id: 'f', type: 'frame' }, { id: 'in', in: 'f' }, { id: 'k', type: 'comment', in: 'f' }, { id: 'x' });
  d.app.sel = new Set(['f']);
  await d.deleteFramesWithContent();
  const { action } = d.said.at(-1);
  check(!d.get('f') && !d.get('in') && !!d.get('k') && !!action, 'Frame samt Inhalt gelöscht');
  d.act(() => d.updateEl('x', { x: 70 }));
  action.onClick();
  check(!!d.get('f') && !!d.get('in') && d.get('x').x === 70, 'Knopf holt den Frame zurück und lässt das Spätere');
  d.undo();
  check(!!d.get('f') && d.get('x').x === 0, 'danach geht es normal weiter');
  action.onClick();
  check(d.get('x').x === 0 && !!d.get('f'), 'schon Zurückgenommenes bleibt');

  // Anlegen und Tippen sind ein Schritt
  d = await desk();
  d.addAndType({ id: 'n', type: 'sticky', text: '' });
  d.updateEl('n', { text: 'Hallo' });
  d.finishEdit();
  check(d.get('n').text === 'Hallo', 'getippt');
  d.undo();
  check(!d.get('n'), 'ein Rückgängig nimmt beides zurück');

  // Beim Tippen gelöscht: Längeres wird zum Kopieren angeboten, der Verlauf bleibt heil
  for (const [text, offer] of [['kurz', 0], ['Ein längerer Text, den niemand gern noch einmal schreibt.', 1]]) {
    d = await desk();
    d.put({ id: 'a' });
    d.app.editing = { session: {}, id: 'a', field: 'text', plain: '', plainRuns: [], dirty: true };
    d.begin();
    d.updateEl('a', { text });
    d.editor.value = text;
    d.other('a');
    check(d.offered.length === offer && (!offer || (d.offered[0][0] === text && d.offered[0][1] === 'gone')) && !d.app.editing && /gelöscht/.test(d.last()), 'beim Tippen gelöscht: ' + JSON.stringify(d.offered));
    d.undo();
    check(!d.get('a'), 'und nicht wieder belebt');
  }
}

// Rückgängig, während andere am selben Board arbeiten
async function together() {
  const eq = (got, want, msg) => check(JSON.stringify(got) === JSON.stringify(want), `${msg}: ${JSON.stringify(got)}`);
  const table = async () => {
    const d = await desk(), cells = [['Kopf', 'Wert'], ['Miete', '100'], ['Strom', '50'], ['Gas', '70']];
    d.put({ id: 't', type: 'table', rows: 4, cols: 2, cells, styles: cells.map(() => [null, null]), w: 300, h: 200 });
    const patch = (p) => d.act(() => d.tablePatch(d.get('t'), p)), struct = (s) => d.act(() => d.tableStruct(d.get('t'), s));
    const they = (o) => d.applyRemoteTableOp({ id: 't', ...o });
    return { ...d, patch, struct, they, insert: (at) => they({ op: 'tstruct', action: 'insertRows', at, count: 1 }), cells: () => d.get('t').cells.map((r) => r.join(':')).join(' ') };
  };
  let d = await table();
  d.patch({ cells: [[2, 1, '55']] });
  d.they({ op: 'tstruct', action: 'deleteRows', at: 1, count: 1 });
  d.undo();
  eq(d.cells(), 'Kopf:Wert Strom:50 Gas:70', 'fremd gelöschte Zeile darüber');
  d.redo();
  eq(d.cells(), 'Kopf:Wert Strom:55 Gas:70', 'und wiederholt');

  d = await table();
  d.patch({ cells: [[1, 1, '']], styles: [[1, 1, { bold: true }]] });
  d.insert(1);
  d.they({ op: 'tpatch', cells: [[1, 0, 'Wasser'], [1, 1, '30']], styles: [[1, 1, { fill: '#f00' }]] });
  d.undo();
  eq([d.cells(), d.get('t').styles[1][1], d.get('t').styles[2][1]], ['Kopf:Wert Wasser:30 Miete:100 Strom:50 Gas:70', { fill: '#f00' }, null], 'fremd eingefügte Zeile darüber');
  d.insert(0);
  d.redo();
  eq(d.cells(), ': Kopf:Wert Wasser:30 Miete: Strom:50 Gas:70', 'auch der Stapel zum Wiederholen geht mit');

  d = await table();
  d.patch({ cells: [[2, 1, '55']] });
  d.they({ op: 'tstruct', action: 'deleteRows', at: 2, count: 1 });
  d.undo();
  eq(d.cells(), 'Kopf:Wert Miete:100 Gas:70', 'die eigene Zeile ist fort');

  // Hinter einem eigenen Umbau, der stehen bleibt, zählen frühere Schritte anders
  d = await table();
  d.patch({ cells: [[2, 1, '']] });
  d.struct({ action: 'insertRows', at: 1, count: 1 });
  d.they({ op: 'tpatch', cells: [[4, 0, 'Gas!']] });
  const stays = d.cells();
  d.undo();
  d.undo();
  eq([d.cells(), d.said.length], [stays, 2], 'eigener Umbau bleibt, der Schritt davor lässt die Zellen in Ruhe');
  check(/bleibt, wie sie ist/.test(d.last()), 'mit Hinweis: ' + d.last());
  d.redo();
  d.redo();
  eq(d.cells(), stays, 'auch beim Wiederholen');
  // Allein geht beides
  d = await table();
  d.patch({ cells: [[2, 1, '']] });
  d.struct({ action: 'insertRows', at: 1, count: 1 });
  d.undo();
  d.undo();
  eq([d.cells(), d.said.length], ['Kopf:Wert Miete:100 Strom:50 Gas:70', 0], 'ohne andere geht beides zurück');
  d.redo();
  d.redo();
  eq(d.cells(), 'Kopf:Wert : Miete:100 Strom: Gas:70', 'und wieder vor');

  // Als ganzer Stand, und nach dem Wiederverbinden
  for (const change of ['upsert', 'neu verbunden', 'unterwegs']) {
    d = await table();
    d.patch({ cells: [[2, 1, '55']] });
    const next = globalThis.TableOps.applyStruct(d.get('t'), { action: 'deleteRows', at: 1, count: 1 });
    if (change === 'upsert') d.applyRemoteOp({ op: 'upsert', el: next });
    else if (change === 'unterwegs') {
      d.pending.push({ op: 'tstruct', id: 't' });
      d.they({ op: 'tstruct', action: 'deleteRows', at: 1, count: 1 });
    } else {
      const before = new Map(d.app.els);
      d.app.els.set('t', next);
      d.checkSteps(before);
    }
    d.undo();
    eq([d.cells(), d.said.length], ['Kopf:Wert Strom:55 Gas:70', 1], change);
  }

  // Bleibt der eigene Umbau stehen, kommt danach Geschriebenes beim Wiederholen zurück
  d = await table();
  d.struct({ action: 'insertRows', at: 1, count: 1 });
  d.patch({ cells: [[1, 0, 'Wasser']] });
  d.they({ op: 'tpatch', cells: [[4, 1, '71']] });
  const full = d.cells();
  d.undo();
  d.undo();
  d.redo();
  d.redo();
  eq([d.cells(), d.said.length], [full, 1], 'Eingabe in der stehen gebliebenen Zeile');
  // Der Server lehnt den Umbau ab: Der Schritt davor geht noch zurück
  d = await table();
  d.patch({ cells: [[2, 1, '55']] });
  const kept = JSON.parse(JSON.stringify(d.get('t')));
  d.struct({ action: 'insertRows', at: 1, count: 1 });
  d.applyRemoteOp({ op: 'upsert', el: kept });
  d.undo();
  eq([d.cells(), d.said.length], ['Kopf:Wert Miete:100 Strom:50 Gas:70', 0], 'abgelehnter Umbau');
  // Eine fremde Zeile, die der Server vor dem schon bestätigten eigenen Umbau einordnete
  d = await table();
  d.struct({ action: 'insertRows', at: 1, count: 1 });
  d.patch({ cells: [[4, 1, '']] });
  d.applyRemoteTableOp({ op: 'tstruct', id: 't', action: 'insertRows', at: 4, count: 1 }, false, true);
  const before = d.cells();
  d.undo();
  eq([d.cells(), d.said.length], [before, 1], 'überholt: keine Zelle geändert');

  // Zeile eingefügt und gleich beschrieben: Der Server schickt den ganzen Stand und nennt den Umbau
  d = await table();
  d.patch({ cells: [[2, 1, '55']] });
  const st = { action: 'insertRows', at: 1, count: 1 }, TO = globalThis.TableOps, el = TO.applyPatch(TO.applyStruct(d.get('t'), st), { cells: [[1, 0, 'Wasser']] });
  d.applyRemoteStructs({ op: 'upsert', el, structs: [st] }, { op: 'upsert', el }, false);
  d.undo();
  eq([d.cells(), d.said.length], ['Kopf:Wert Wasser: Miete:100 Strom:50 Gas:70', 0], 'Umbau samt Eingabe');

  // Zellen trennen, jemand schreibt in die frei gewordene
  d = await table();
  d.patch({ styles: [[1, 0, { cs: 2 }]], cells: [[1, 1, '']] });
  d.patch({ styles: [[1, 0, null]] });
  d.undo();
  eq(d.get('t').styles[1][0], { cs: 2 }, 'getrennt und zurück');
  d.redo();
  d.they({ op: 'tpatch', cells: [[1, 1, 'fremd']] });
  d.undo();
  eq([d.get('t').styles[1][0], d.get('t').cells[1][1], d.said.length], [null, 'fremd', 1], 'fremder Text wird nicht verdeckt');

  // Eigene Zeile, fremde Farbe
  d = await table();
  d.struct({ action: 'insertRows', at: 1, count: 1 });
  d.they({ op: 'tpatch', styles: [[3, 0, { fill: '#f00' }]] });
  d.undo();
  eq([d.get('t').rows, d.get('t').styles[3][0]], [5, { fill: '#f00' }], 'fremde Zellfarbe bleibt');

  // Gelöschtes, das jemand zurückholte
  d = await desk();
  d.put({ id: 'a', text: 'alt' });
  d.deleteEls(['a']);
  d.applyRemoteOp({ op: 'upsert', el: { id: 'a', type: 'sticky', text: 'alt, weitergeschrieben' } });
  d.undo();
  eq(d.get('a').text, 'alt, weitergeschrieben', 'schon zurückgeholt');
  d = await desk();
  d.act(() => d.setEl({ id: 'a', type: 'sticky', text: 'neu' }));
  d.undo();
  d.applyRemoteOp({ op: 'upsert', el: { id: 'a', type: 'sticky', text: 'neu und mehr' } });
  d.redo();
  eq(d.get('a').text, 'neu und mehr', 'ebenso beim Wiederholen');

  // Inzwischen gesperrt
  d = await desk();
  d.put({ id: 'b', x: 0 });
  d.act(() => {
    d.setEl({ id: 'a', type: 'sticky', text: 'neu' });
    d.updateEl('b', { x: 9 });
  });
  d.applyRemoteOp({ op: 'upsert', el: { ...d.get('a'), text: 'neu, ergänzt', locked: true } });
  d.undo();
  eq([d.get('a')?.text, d.get('b').x, /Gesperrte/.test(d.last())], ['neu, ergänzt', 0, true], 'Gesperrtes bleibt, der Rest geht zurück');
  d.redo();
  eq([d.get('a').text, d.get('b').x], ['neu, ergänzt', 9], 'und beim Wiederholen');
  d.act(() => d.updateEl('b', { locked: true }));
  d.undo();
  check(!d.get('b').locked, 'eigenes Sperren lässt sich zurücknehmen');

  // Klebepunkte anderer an einer Notiz, deren Anlegen zurückgenommen wird
  d = await desk();
  d.act(() => d.setEl({ id: 'n', type: 'sticky', text: '' }));
  d.put({ id: 'p', type: 'emoji', glue: true, anchor: { id: 'n' } }, { id: 'q', type: 'emoji', glue: true, anchor: { id: 'x' } });
  d.undo();
  eq([...d.app.els.keys()], ['q'], 'der Punkt geht mit');
  d.redo();
  check(!!d.get('p') && !!d.get('n'), 'und kommt mit zurück');

  // Text mit fremden Zeilen, Listen mit fremden Einträgen
  d = await desk();
  d.put({ id: 'x', type: 'text', text: 'a', h: 28 }, { id: 'k', type: 'card', tags: ['x', 'weg'] });
  d.act(() => {
    d.updateEl('x', { text: 'a\nb', h: 48 });
    d.updateEl('k', { tags: ['x', 'eigen'] });
  });
  d.applyRemoteOp({ op: 'upsert', el: { ...d.get('x'), text: 'a\nb\nc\nd', h: 88 } });
  d.applyRemoteOp({ op: 'upsert', el: { ...d.get('k'), tags: ['x', 'eigen', 'fremd'] } });
  d.undo();
  eq([d.get('x').text, d.get('x').h, d.get('k').tags], ['a\nc\nd', 68, ['x', 'fremd', 'weg']], 'Höhe und Schlagwörter');
  d.redo();
  eq(d.get('k').tags, ['x', 'fremd', 'eigen'], 'Schlagwörter wieder vor');
}

// Zeilen ordnen, zurücknehmen und wiederholen, während andere an der Tabelle arbeiten
async function ordering() {
  const eq = (got, want, msg) => check(JSON.stringify(got) === JSON.stringify(want), `${msg}: ${JSON.stringify(got)}`);
  const table = async (names = ['Miete', 'Strom', 'Gas'], more = {}) => {
    const d = await desk(), cells = [['Kopf', 'Wert'], ...names.map((n) => [n, ''])];
    d.put({ id: 't', type: 'table', rows: cells.length, cols: 2, cells, w: 300, h: 200, ...more });
    const list = () => d.get('t').cells.map((r) => r.join(':')).join(' ');
    return { ...d, list, sort: (desc = false) => d.tableOrder('t', [{ c: 0, desc }]), patch: (cells) => d.act(() => d.tablePatch(d.get('t'), { cells })), struct: (st) => d.act(() => d.tableStruct(d.get('t'), st)), they: (o) => d.applyRemoteTableOp({ id: 't', ...o }) };
  };
  let d = await table();
  d.sort();
  eq(d.list(), 'Kopf:Wert Gas: Miete: Strom:', 'geordnet');
  d.they({ op: 'tpatch', cells: [[1, 1, '70'], [3, 1, '50']] });
  d.undo();
  eq(d.list(), 'Kopf:Wert Miete: Strom:50 Gas:70', 'zurück, fremde Eingaben bleiben bei ihrer Zeile');
  d.they({ op: 'tpatch', cells: [[1, 1, '100']] });
  d.redo();
  eq(d.list(), 'Kopf:Wert Gas:70 Miete:100 Strom:50', 'und wieder geordnet');
  // Fremde Zeile danach: Auch der Schritt vor dem Ordnen trifft seine Zelle
  d = await table();
  d.patch([[2, 1, '55']]);
  d.sort();
  d.they({ op: 'tstruct', action: 'insertRows', at: 1, count: 1 });
  d.they({ op: 'tpatch', cells: [[1, 0, 'Wasser']] });
  eq(d.list(), 'Kopf:Wert Wasser: Gas: Miete: Strom:55', 'fremde Zeile');
  d.undo();
  eq(d.list(), 'Kopf:Wert Wasser: Miete: Strom:55 Gas:', 'Ordnen zurück');
  d.undo();
  eq([d.list(), d.said.filter((x) => /anderen geändert/.test(x.text)).length], ['Kopf:Wert Wasser: Miete: Strom: Gas:', 0], 'Eingabe davor zurück');
  d.they({ op: 'tstruct', action: 'deleteRows', at: 2, count: 1 });
  d.redo();
  d.redo();
  eq(d.list(), 'Kopf:Wert Wasser: Gas: Strom:55', 'beides wieder vor, fremd Gelöschtes bleibt fort');
  // Jemand ordnet danach anders: Das gilt, und der Schritt davor zählt trotzdem richtig
  d = await table();
  d.patch([[2, 1, '55']]);
  d.sort();
  d.they({ op: 'tstruct', action: 'orderRows', at: 1, order: [2, 1, 0] });
  d.undo();
  eq([d.list(), /inzwischen von anderen geändert/.test(d.last())], ['Kopf:Wert Strom:55 Miete: Gas:', true], 'fremde Reihenfolge bleibt');
  d.undo();
  eq(d.list(), 'Kopf:Wert Strom: Miete: Gas:', 'die eigene Eingabe geht zurück');
  // Abgelehnt: Der Schritt entfällt, was davor und danach kam, geht zurück
  d = await table();
  d.patch([[2, 1, '55']]);
  const plain = d.get('t');
  let opId = null;
  d.app.sync.op = (o) => (opId = o.action === 'orderRows' ? o.opId : opId);
  d.sort();
  d.patch([[1, 1, '70']]);
  d.dropOrder('t', [{ action: 'orderRows', at: 1, order: [2, 0, 1] }], [opId]);
  d.applyRemoteOp({ op: 'upsert', el: { ...plain, cells: plain.cells.map((r) => (r[0] === 'Gas' ? ['Gas', '70'] : r)) } });
  d.undo();
  eq(d.list(), 'Kopf:Wert Miete: Strom:55 Gas:', 'danach Geschriebenes');
  d.undo();
  eq([d.list(), d.undoStack?.length], ['Kopf:Wert Miete: Strom: Gas:', undefined], 'davor Geschriebenes');
  const rest = d.list();
  d.undo();
  eq(d.list(), rest, 'von der Umordnung ist nichts übrig');
  // Als Ganzes ersetzt: Niemand weiß, wo die Zeilen stehen
  d = await table();
  d.sort();
  d.holdOrders('t');
  d.undo();
  eq([d.list(), /inzwischen von anderen geändert/.test(d.last())], ['Kopf:Wert Gas: Miete: Strom:', true], 'ersetzt');
  // Hinweise statt einer Änderung
  for (const [more, names, want] of [[{}, ['a', 'b'], /schon in dieser/], [{}, ['a'], /mindestens zwei/], [{ styles: [[], [null, { rs: 2 }]] }, ['c', 'b', 'a'], /verbunden/], [{ cells: [['K', 'W'], ['c', '1'], ['a', '2'], ['b', '=1+SUMME(B2:B3)'], ['d', '4']] }, ['c', 'a', 'b', 'd'], /Formel/]]) {
    d = await table(names, more);
    const sent = [];
    d.app.sync.op = (o) => sent.push(o);
    const was = d.list();
    eq([d.sort(), d.list() === was, sent.length, want.test(d.last())], [false, true, 0, true], `Hinweis ${want}: ${d.last()}`);
  }
  // Auswahl
  const sel = (order, r0, r1) => Object.values(d.selOrdered({ action: 'orderRows', at: 1, order }, { id: 't', r0, c0: 0, r1, c1: 1 })).slice(1).join();
  eq([sel([2, 0, 1], 1, 2), sel([2, 1, 0], 1, 2), sel([2, 0, 1], 2, 3), sel([1, 0, 2], 0, 3), sel([2, 0, 1], 0, 3)], ['1,1,1,1', '3,0,2,1', '1,0,2,1', '0,0,3,1', '2,1,2,1'], 'Zellauswahl');

  // Zufällige Folgen: Jede Eingabe bleibt bei ihrer Zeile. Alles zurück und alles wieder vor führt zum selben Stand, solange nichts stehen bleiben musste.
  // Ohne die Buchstaben, wer etwas schrieb: Tippen zwei in dieselbe Zelle, führt TextOps die Texte zusammen
  let clean = 0, foreign = 0;
  const runs = Number(process.env.RUNS) || 300, names = (list) => list.replace(/:\S*/g, '');
  for (let n = 0; n < runs; n++) {
    const rnd = random(n + 9000), k = (m) => Math.floor(rnd() * m), others = n % 3 > 0;
    d = await table(Array.from({ length: 5 }, (_, i) => `z${(i * 3) % 5}`));
    d.app.settled = false; // Eingabeschritte brauchten den Abgleich, der hier fehlt
    const first = d.list(), mix = (m) => {
      const left = Array.from({ length: m }, (_, i) => i), order = [...left].map(() => left.splice(k(left.length), 1)[0]);
      return order.every((v, i) => v === i) ? mix(m) : order;
    };
    const change = () => {
      const { rows } = d.get('t'), at = 1 + k(rows - 1), m = Math.min(rows - at, 2 + k(3));
      const what = k(4);
      return what === 0 ? { action: 'insertRows', at, count: 1 } : what === 1 && rows > 3 ? { action: 'deleteRows', at, count: 1 } : m > 1 ? { action: 'orderRows', at, order: mix(m) } : null;
    };
    const write = (who) => {
      const r = 1 + k(d.get('t').rows - 1), [name, v] = d.get('t').cells[r];
      return name && [[r, 1, `${v}${name}${who}`]];
    };
    let made = 0;
    const steps = () => {
      for (let i = 0; i < 6; i++) {
        if (others && !k(3)) {
          const p = k(2) ? write('f') : null, st = p ? null : change();
          if (p) d.they({ op: 'tpatch', cells: p });
          else if (st) d.they({ op: 'tstruct', ...st });
        } else if (k(2)) {
          const p = write(String.fromCharCode(65 + made++));
          if (p) d.patch(p);
        } else {
          const st = change();
          if (st) d.struct(st);
        }
        if (others && !k(5)) d[k(2) ? 'undo' : 'redo']();
      }
    };
    steps();
    const full = d.list(), said = d.said.length, all = (what) => {
      for (let i = 0; i < 20; i++) d[what]();
    };
    const right = () => d.get('t').cells.slice(1).every(([name, v]) => (name || !v) && (v.match(/\d/g) || []).every((x) => x === name[1]));
    check(right(), `Folge ${n}: ${full}`);
    all('undo');
    const back = d.list();
    check(right(), `Folge ${n} zurück: ${full} → ${back}`);
    if (!others) check(back === first && d.said.length === said, `Folge ${n}: ${first} statt ${back}`);
    all('redo');
    check(right(), `Folge ${n} wieder vor: ${d.list()}`);
    if (d.said.length > said) continue;
    clean++;
    if (others) foreign++;
    // Nur eigene Schritte, die jetzt im Verlauf stehen, kommen wieder: Vorher schon Zurückgenommenes käme sonst dazu
    all('undo');
    check(names(d.list()) === names(back), `Folge ${n}: noch einmal zurück ${d.list()} statt ${back}`);
  }
  check(clean > runs * 0.5 && foreign > runs * 0.2, `zu wenige Folgen ohne Hinweis: ${clean}, mit anderen ${foreign}`);
}

async function inserting() {
  let d = await desk();
  const lines = (n) => Array.from({ length: n }, (_, i) => 'Zeile ' + i).join('\n');
  d.pasteText(lines(401), { x: 0, y: 0 });
  check(d.app.els.size === 0 && /401/.test(d.last()), 'Zu viele Zeilen: nichts eingefügt, Zahl genannt: ' + d.last());
  d.pasteText(lines(400), { x: 0, y: 0 });
  check(d.app.els.size === 400 && d.last() === '400 Notizen erstellt', 'an der Grenze: ' + d.last());
  d = await desk();
  d.app.viewOnly = true;
  d.pasteText(lines(3), { x: 0, y: 0 });
  check(d.app.els.size === 0 && !d.said.length && !d.app.sel.size, 'ohne Schreibrecht keine Erfolgsmeldung');
  // Dialoge: Fehlt das Element oder ist es gesperrt, bleibt die Eingabe stehen und der Grund steht da
  d = await desk();
  check(d.refuseEdit({ id: 'a' }) === false && !d.said.length, 'darf übernommen werden');
  check(d.refuseEdit(null) && /nicht mehr/.test(d.last()) && d.refuseEdit({ locked: true }) && /gesperrt/.test(d.last()), 'Gründe');
  d.app.viewOnly = true;
  check(d.refuseEdit({ id: 'a' }), 'Bearbeiten gesperrt');
  check(/x="1" y="2" width="30" height="0"/.test(d.placeholder({ x: 1, y: 2, w: 30, h: '"><' })), 'Platzhalter in der Größe des Elements');
}

(async () => {
  const { eraseStroke } = await import('../public/js/ink.js');
  const { mindTree, nested, MIND_GAP } = await import('../public/js/layout.js');
  const { neighbour } = await import('../public/js/spatial.js');

  /* ---------------- Radierer ---------------- */
  const P = (x, y) => ({ x, y });
  const line = [[0, 0], [100, 0]];
  const near = (a, b) => Math.abs(a - b) < 0.01;
  let r = eraseStroke(line, P(50, 0), P(50, 0), 10);
  check(r?.length === 2 && near(r[0][1][0], 40) && near(r[1][0][0], 60) && r[1][1][0] === 100, 'Mitte radiert: ' + JSON.stringify(r));
  check(eraseStroke(line, P(50, 11), P(50, 11), 10) === null, 'daneben ändert nichts');
  r = eraseStroke(line, P(0, 0), P(0, 0), 10);
  check(r?.length === 1 && near(r[0][0][0], 10), 'Anfang radiert');
  check(eraseStroke(line, P(0, 0), P(100, 0), 5)?.length === 0, 'ganz überstrichen');
  r = eraseStroke(line, P(50, -500), P(50, 500), 10);
  check(r?.length === 2 && near(r[0][1][0], 40), 'schnelle Bewegung quer über den Strich');
  r = eraseStroke([[0, 0, 0.2], [100, 0, 1]], P(50, 0), P(50, 0), 10);
  check(near(r[0][1][2], 0.52) && near(r[1][0][2], 0.68), 'Stiftdruck am Schnitt');
  check(eraseStroke([[5, 5]], P(0, 0), P(0, 0), 10)?.length === 0 && eraseStroke([[50, 5]], P(0, 0), P(0, 0), 10) === null, 'einzelner Punkt');
  check(eraseStroke([], P(0, 0), P(0, 0), 10) === null, 'leerer Strich');
  r = eraseStroke(line, P(0, 0), P(100, 0), 5, 1, [{ x: 40, y: -10, w: 20, h: 20 }]);
  check(r?.length === 1 && near(r[0][0][0], 40) && near(r[0].at(-1)[0], 60), 'Verdecktes bleibt stehen: ' + JSON.stringify(r));
  check(eraseStroke(line, P(50, 0), P(50, 0), 5, 1, [{ x: 0, y: -10, w: 100, h: 20 }]) === null, 'ganz verdeckt: unberührt');
  r = eraseStroke(line, P(0, 0), P(100, 0), 5, 1, [{ x: 40, y: -20, w: 20, h: 40, deg: 90 }]);
  check(r?.length === 1 && near(r[0][0][0], 30) && near(r[0].at(-1)[0], 70), 'gedrehte Abdeckung');
  check(eraseStroke([[5, 5]], P(0, 0), P(0, 0), 10, 1, [{ x: 0, y: 0, w: 10, h: 10 }]) === null, 'verdeckter Punkt');
  // Zufällige Striche: Kein Rest liegt unter dem Radierer, und von außerhalb fehlt nichts
  const dist = (p, a, b) => {
    const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((p[0] - a.x) * dx + (p[1] - a.y) * dy) / l)) : 0;
    return Math.hypot(p[0] - a.x - t * dx, p[1] - a.y - t * dy);
  };
  const samples = (pts) => pts.slice(1).flatMap((q, i) => Array.from({ length: 21 }, (_, k) => [pts[i][0] + ((q[0] - pts[i][0]) * k) / 20, pts[i][1] + ((q[1] - pts[i][1]) * k) / 20]));
  for (let n = 0; n < 400; n++) {
    const rnd = random(n);
    const pts = Array.from({ length: 2 + Math.floor(rnd() * 12) }, () => [rnd() * 300, rnd() * 300]);
    const a = P(rnd() * 300, rnd() * 300), b = rnd() < 0.3 ? a : P(rnd() * 300, rnd() * 300), rad = 3 + rnd() * 40;
    const lid = rnd() < 0.5 ? null : { x: rnd() * 200, y: rnd() * 200, w: 20 + rnd() * 150, h: 20 + rnd() * 150 };
    const under = (p, pad) => !!lid && p[0] > lid.x - pad && p[0] < lid.x + lid.w + pad && p[1] > lid.y - pad && p[1] < lid.y + lid.h + pad;
    const rest = eraseStroke(pts, a, b, rad, 0, lid ? [lid] : []);
    const outside = samples(pts).filter((p) => dist(p, a, b) > rad + 0.01 || under(p, -0.01));
    if (!rest) {
      check(samples(pts).every((p) => dist(p, a, b) >= rad - 0.01 || under(p, 0.01)), `Strich ${n}: Berührung übersehen`);
      continue;
    }
    check(rest.every((s) => s.length > 1 && samples(s).every((p) => dist(p, a, b) >= rad - 0.01 || under(p, 0.01))), `Strich ${n}: Rest unter dem Radierer`);
    const segs = rest.flatMap((s) => s.slice(1).map((q, i) => [P(...s[i]), P(...q)]));
    check(outside.every((p) => segs.some(([u, v]) => dist(p, u, v) < 0.02)), `Strich ${n}: zu viel radiert`);
  }

  /* ---------------- Mindmap ---------------- */
  const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  for (let n = 0; n < 200; n++) {
    const rnd = random(n + 1000);
    const count = 2 + Math.floor(rnd() * 40);
    const boxes = new Map(), kids = new Map();
    for (let i = 0; i < count; i++) {
      boxes.set('k' + i, { x: rnd() * 1000, y: rnd() * 1000, w: 60 + rnd() * 240, h: 30 + rnd() * 120 });
      if (i) {
        const p = 'k' + Math.floor(rnd() * i);
        kids.set(p, [...(kids.get(p) || []), 'k' + i]);
      }
    }
    for (const dir of ['both', 'right', 'left', 'down']) {
      const pos = mindTree(boxes, kids, 'k0', { dir });
      const list = [...pos].map(([id, p]) => ({ ...boxes.get(id), ...p, id }));
      check(list.length === count, `Mindmap ${n} ${dir}: ${list.length} statt ${count} Knoten`);
      check(!list.some((a, i) => list.some((b, j) => j > i && overlap(a, b))), `Mindmap ${n} ${dir}: Knoten überlappen`);
      check(pos.get('k0').x === boxes.get('k0').x && pos.get('k0').y === boxes.get('k0').y, `Mindmap ${n} ${dir}: Wurzel bewegt`);
      // Noch einmal geordnet ändert sich nichts mehr
      const again = mindTree(new Map(list.map((b) => [b.id, b])), kids, 'k0', { dir });
      check(list.every((b) => Math.abs(again.get(b.id).x - b.x) < 0.01 && Math.abs(again.get(b.id).y - b.y) < 0.01), `Mindmap ${n} ${dir}: zweites Ordnen verschiebt`);
    }
  }
  /* ---------------- Anordnen mit Rahmen ---------------- */
  {
    const N = (id, x, y, w = 160, h = 54, frame = true) => ({ id, x, y, w, h, frame });
    const holds = (a, b) => a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h;
    const nodes = [N('E', -40, -82, 510, 154), N('L', 540, -82, 510, 154), N('e1', 0, -32), N('e2', 270, -32), N('l1', 580, -32), N('l2', 850, -32), N('frei', 1200, 0)];
    const edges = [['e1', 'e2'], ['e2', 'l1'], ['l1', 'l2'], ['l2', 'frei']].map(([from, to]) => ({ from, to }));
    for (const mode of ['LR', 'TB', 'tree']) {
      const at = nested(nodes, edges, mode), g = (id) => at.get(id);
      check(holds(g('E'), g('e1')) && holds(g('E'), g('e2')) && holds(g('L'), g('l1')) && holds(g('L'), g('l2')), `Anordnen ${mode}: Inhalt außerhalb des Rahmens`);
      check(!overlap(g('E'), g('L')) && !overlap(g('L'), g('frei')) && !overlap(g('E'), g('frei')) && !overlap(g('e1'), g('e2')), `Anordnen ${mode}: überlappt`);
      check(nodes.every((n, i) => n.x === [-40, 540, 0, 270, 580, 850, 1200][i]), 'Anordnen ändert die Eingabe');
    }
    // Rahmen im Rahmen, Kante zum Rahmen selbst und vom Rahmen zum eigenen Inhalt
    const deep = nested([N('A', 0, 0, 900, 500), N('B', 50, 50, 500, 300), N('b1', 80, 100), N('b2', 300, 100), N('a1', 700, 100), N('x', 1000, 0)],
      [{ from: 'b1', to: 'b2' }, { from: 'B', to: 'a1' }, { from: 'A', to: 'b1' }, { from: 'x', to: 'A' }], 'TB');
    check(holds(deep.get('A'), deep.get('B')) && holds(deep.get('B'), deep.get('b2')) && holds(deep.get('A'), deep.get('a1')) && deep.get('b2').y > deep.get('b1').y && deep.get('A').y > deep.get('x').y, 'verschachtelte Rahmen');
    check(nested(nodes, [], 'tree') === null && nested([N('a', 0, 0), N('b', 0, 0)], [], 'LR').size === 2, 'ohne Verbindungen');
    // Ein Rahmen um alles: Die Mindmap entsteht darin, Loses fällt nicht unter die Äste, freier Platz bleibt
    const inner = [N('F', 0, 0, 2000, 1200), N('a', 100, 100), N('b', 110, 300), N('c', 120, 500)], star = [{ from: 'a', to: 'b' }, { from: 'a', to: 'c' }];
    const map = nested(inner, star, 'tree');
    check(map && holds(map.get('F'), map.get('b')) && holds(map.get('F'), map.get('c')) && map.get('b').x > map.get('a').x + 160 && !overlap(map.get('b'), map.get('c')), 'Mindmap im Rahmen');
    check(map.get('F').x === 0 && map.get('F').w === 2000 && map.get('F').y + map.get('F').h === 1200, 'große Fläche schrumpft oder wandert: ' + JSON.stringify(map.get('F')));
    const wide = nested([N('F', 0, 0, 2000, 1200), N('a', 900, 500), N('b', 910, 700)], [{ from: 'a', to: 'b' }], 'LR').get('F');
    check([wide.x, wide.y, wide.w, wide.h].join() === '0,0,2000,1200', 'große Fläche wandert: ' + JSON.stringify(wide));
    const beside = nested([...inner, N('p', 3000, 0), N('q', 4000, 300)], star, 'tree');
    check(beside.get('p').x === 3000 && beside.get('q').x === 4000 && beside.get('q').y === 300, 'Loses neben der Fläche bleibt liegen');
    const loose = nested([...inner, N('d', 400, 700)], star, 'tree');
    check(['a', 'b', 'c'].every((id) => !overlap(loose.get('d'), loose.get(id))), 'Loses im Rahmen überlappt');
    // Ein Titel darüber ändert die Form der Mindmap nicht
    const titled = nested([...inner, N('T', 100, 20)], star, 'tree');
    check(['b', 'c'].every((id) => titled.get(id).x - titled.get('a').x === map.get(id).x - map.get('a').x && titled.get(id).y - titled.get('a').y === map.get(id).y - map.get('a').y), 'Titel im Rahmen: andere Form');
    check(titled.get('T').y + 54 <= Math.min(...['a', 'b', 'c'].map((id) => titled.get(id).y)) && holds(titled.get('F'), titled.get('T')), 'Titel liegt nicht darüber');
    const twins = nested([...inner, N('p', 100, 110), N('q', 110, 310)], [...star, { from: 'p', to: 'q' }], 'tree');
    check(!['a', 'b', 'c', 'p', 'q'].some((x, i, l) => l.slice(i + 1).some((y) => overlap(twins.get(x), twins.get(y)))), 'zwei Mindmaps in einer Fläche überlappen');
    // Nur Unverbundenes in einer Fläche
    const plain = nested([N('F', 0, 0, 900, 900), N('a', 100, 100), N('b', 130, 120), N('c', 500, 600)], [], 'LR');
    check(!overlap(plain.get('a'), plain.get('b')) && !overlap(plain.get('b'), plain.get('c')) && ['a', 'b', 'c'].every((id) => holds(plain.get('F'), plain.get(id))), 'Fläche samt losem Inhalt');
    // Ohne Rahmen wie bisher, gleich große übereinander halten sich nicht gegenseitig fest
    check(nested([N('a', 0, 0), N('b', 300, 80)], [{ from: 'b', to: 'a' }], 'LR').get('a').x === 260, 'ohne Rahmen');
  }

  const box = (x, y) => ({ x, y, w: 100, h: 40 });
  const kidsOf = new Map([['r', ['a', 'b', 'c']]]);
  let pos = mindTree(new Map([['r', box(0, 0)], ['a', box(200, 80)], ['b', box(200, 0)], ['c', box(200, 40)]]), kidsOf, 'r', { dir: 'down', was: 'both' });
  check(pos.get('b').x < pos.get('c').x && pos.get('c').x < pos.get('a').x && pos.get('a').y === 100, 'Richtung wechseln: Reihenfolge bleibt');
  check(pos.get('c').x - pos.get('b').x === 100 + MIND_GAP, 'Abstand zwischen Geschwistern');
  pos = mindTree(new Map([['r', box(0, 0)], ['a', box(200, 0)], ['b', box(200, 50)], ['c', box(200, 100)]]), kidsOf, 'r', { dir: 'both', spread: true });
  check(pos.get('a').x > 0 && pos.get('b').x < 0 && pos.get('c').x > 0, 'auf beide Seiten verteilen');
  pos = mindTree(new Map([['r', box(0, 0)], ['a', box(200, 0)]]), new Map([['r', ['a']], ['a', ['r', 'a']]]), 'r');
  check(pos.size === 2, 'Kreis in den Verbindungen');

  const clean = (o) => sanitizeElement({ id: 'n', type: 'shape', x: 0, y: 0, w: 1, h: 1, ...o });
  check(clean({ mindDir: 'down', mindAuto: true }).mindDir === 'down' && clean({ mindAuto: true }).mindAuto === true, 'Server: gültige Angaben');
  for (const v of ['up', 1, null, '<b>', {}, '__proto__']) check(!('mindDir' in clean({ mindDir: v })), 'Server: mindDir ' + JSON.stringify(v));
  for (const v of [1, 'true', false, null]) check(!('mindAuto' in clean({ mindAuto: v })), 'Server: mindAuto ' + JSON.stringify(v));

  /* ---------------- Nachbarn ---------------- */
  const grid = [];
  for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) grid.push({ id: `${x}${y}`, x: x * 150, y: y * 150, w: 100, h: 100 });
  const go = (id, dir) => neighbour(grid.find((g) => g.id === id), grid.filter((g) => g.id !== id), dir)?.id;
  check(go('11', 'left') === '01' && go('11', 'right') === '21' && go('11', 'up') === '10' && go('11', 'down') === '12', 'Raster');
  check(go('00', 'left') === undefined && go('00', 'up') === undefined, 'am Rand');
  for (let n = 0; n < 200; n++) {
    const rnd = random(n + 5000);
    const list = Array.from({ length: 12 }, (_, i) => ({ id: i, x: rnd() * 900, y: rnd() * 900, w: 20 + rnd() * 200, h: 20 + rnd() * 200 }));
    const [from, ...rest] = list;
    check(rest.every((o) => ['left', 'right', 'up', 'down'].some((d) => neighbour(from, [o], d))), `Nachbarn ${n}: in keiner Richtung erreichbar`);
  }

  /* ---------------- Rückgängig zu mehreren (core.js) ---------------- */
  await geometry();
  await history();
  await together();
  await ordering();
  await inserting();

  /* ---------------- Achsen von Diagrammen ---------------- */
  {
    const { axisNumber } = await import('../public/js/render.js');
    const marks = (low, range) => Array.from({ length: 5 }, (_, i) => axisNumber(low + (range * i) / 4, range / 4)).join(' ');
    check(marks(0, 0.01) === '0 0,0025 0,005 0,0075 0,01', 'kleine Werte: ' + marks(0, 0.01));
    check(marks(0, 10) === '0 2,5 5 7,5 10', 'Komma: ' + marks(0, 10));
    check(marks(0, 5000) === '0 1.250 2.500 3.750 5.000', 'große Werte: ' + marks(0, 5000));
    check(marks(-0.3, 0.4) === '-0,3 -0,2 -0,1 0 0,1', 'unter null, ohne -0: ' + marks(-0.3, 0.4));
    check(marks(-10 / 3, 40 / 3) === '-3,33 0 3,33 6,67 10', 'krumme Abstände: ' + marks(-10 / 3, 40 / 3));
    check(axisNumber(1e-30, 1e-30) === '0' && axisNumber(1e25, 1e24).length > 20, 'Äußerstes');
  }

  /* ---------------- Aufwand und Grenzen ---------------- */
  await require('./limit-cases').browser();

  if (failed) {
    console.error(`${failed} Prüfungen fehlgeschlagen`);
    process.exit(1);
  }
  console.log('Radierer, Mindmap-Ordnung und Nachbarn: alles in Ordnung');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
