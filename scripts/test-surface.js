'use strict';
// Arbeiten auf der Fläche: Striche teilweise radieren (ink.js), Mindmaps ordnen (layout.js), Nachbarn finden (spatial.js).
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
  const { withRuns, fitsText, KEEP_MIN } = await import('../public/js/text-sync.js');
  const said = [], offered = [];
  const T = (s, ...v) => (Array.isArray(s) ? s.reduce((a, part, i) => a + part + (v[i] ?? ''), '') : s);
  const texts = { leave: () => null, overlay: (el) => el, dropBuffered() {}, close() {} };
  const app = { els: new Map(), sel: new Set(), mine: new Set(), sync: { upsert() {}, remove() {}, texts }, emit() {}, viewOnly: false, editing: null };
  const editor = { value: '', style: {}, blur() {} };
  const none = () => {}, same = (x) => x;
  const core = require('./limit-cases').fromCore([
    'begin', 'commit', 'act', 'record', 'mayWrite', 'ownNote', 'setEl', 'updateEl', 'deleteEl', 'deleteEls', 'withOwnChanges', 'applySnapshot', 'maySteps', 'skippedLines', 'noteCurrent', 'undo', 'takeBack', 'redo', 'absorbForeign',
    'applyRemoteOp', 'closeLostEdit', 'typedInto', 'abortEdit', 'cancelEditUI', 'createAndEdit', 'addAndType', 'finishEdit', 'deleteFramesWithContent', 'addElements', 'MAX_PASTE_LINES', 'pasteText', 'refuseEdit', 'ownBox', 'placeholder',
  ], {
    app, T, tx: null, drag: null, maxZ: 0, orderDirty: false, undoStack: [], redoStack: [], editor, plainEditor: editor, clone: (o) => JSON.parse(JSON.stringify(o)), getEl: (id) => app.els.get(id),
    toast: (text, ms, action) => said.push({ text, action }), offerLost: (text, why) => offered.push([text, why]), fitsText, withRuns, KEEP_MIN, TextOps: globalThis.TextOps, TextRuns: globalThis.TextRuns, TEXT_KEYS: ['text', 'title', 'label', 'description'],
    BLOCKED: Symbol('blocked'), tableUndoPatch: () => null, isLocked: (e) => !!e?.locked, layerLocked: () => false, reviewLocked: () => false, offLayer: () => false, confirmDialog: async () => true,
    selectedEls: () => [...app.sel].map((id) => app.els.get(id)), frameChildren: (f) => [...app.els.values()].filter((e) => e.in === f.id), setSelection: (ids) => (app.sel = new Set(ids)),
    startEdit(id, opts) {
      core.begin();
      app.editing = { id, field: 'text', plain: '', plainRuns: [], drop: !!opts.drop };
    },
    withinLimits: (l) => Object.assign([...l], { left: 0 }), layerOf: none, getActiveLayer: none, onActiveLayer: () => ({}), translated: same, twinShift: () => 0, makeElement: (type, x, y, o) => ({ id: 'neu' + app.els.size + Math.random(), type, x, y, ...o }), embedUrl: none, pasteUrlText: none,
    autoMind: none, followAnchors: none, scheduleSaveThumb: none, selectionChanged: none, markDirty: none, scheduleRender: none, renderOrder: () => false, placeOnLayer: same, fillFrameOrder: none, autoHeight: same, endComposition: none, newCardInUse: none, pauseKeys: none, layoutEditor: none, moveTyped: none,
    formatClosed: none, escXml: String,
  });
  const put = (...list) => list.forEach((el) => app.els.set(el.id, { type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: '', ...el }));
  return { ...core, app, editor, said, offered, put, get: (id) => app.els.get(id), other: (id) => core.applyRemoteOp({ op: 'delete', id }), last: () => said.at(-1)?.text || '' };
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
    d.app.editing = { id: 'a', field: 'text', plain: '', plainRuns: [], dirty: true };
    d.begin();
    d.updateEl('a', { text });
    d.editor.value = text;
    d.other('a');
    check(d.offered.length === offer && (!offer || (d.offered[0][0] === text && d.offered[0][1] === 'gone')) && !d.app.editing && /gelöscht/.test(d.last()), 'beim Tippen gelöscht: ' + JSON.stringify(d.offered));
    d.undo();
    check(!d.get('a'), 'und nicht wieder belebt');
  }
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
  const { mindTree, MIND_GAP } = await import('../public/js/layout.js');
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
  await history();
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
