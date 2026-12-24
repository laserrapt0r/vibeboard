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

  /* ---------------- Aufwand und Grenzen ---------------- */
  await require('./overload-cases').browser();

  if (failed) {
    console.error(`${failed} Prüfungen fehlgeschlagen`);
    process.exit(1);
  }
  console.log('Radierer, Mindmap-Ordnung und Nachbarn: alles in Ordnung');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
