// Organigramm aus eingerücktem Text oder einer CSV-Datei. Das Ergebnis ist eine gewöhnliche Mindmap nach unten: Sie lässt sich danach mit
// denselben Handgriffen umbauen, einklappen und ordnen. Rechnet nur (npm run test:cards), den Dialog zeigt org-chart.js.
import { T } from './i18n.js';
import { uid, wrap } from './util.js';
import { mindTree } from './layout.js';
import { parseCsv } from './csv.js';

export const MAX_PEOPLE = 300, MAX_DEPTH = 20;
export const MAX_TEXT = 120;
const WIDTH = 220, SIZE = 16, TREE_GAP = 80;
// Genau ein Leerzeichen auf jeder Seite, den Rest entfernt trim: Mit \s+ wüchse die Zeit bei langen Lücken im Quadrat
const SEPARATOR = /\s[–—|-]\s/;

const tooMany = () => new Error(T`Höchstens ${MAX_PEOPLE} Personen auf einmal.`);

/** Eine Person je Zeile, „Name – Rolle“; Einrückung heißt: berichtet an die Zeile darüber. Liefert [{ name, role, parent }] mit parent als Stelle. */
export function parseOutline(text) {
  const out = [], open = [];
  for (const line of String(text).split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (out.length >= MAX_PEOPLE) throw tooMany();
    const indent = /^\s*/.exec(line)[0].replace(/\t/g, '  ').length;
    while (open.length && open[open.length - 1].indent >= indent) open.pop();
    if (open.length >= MAX_DEPTH) throw new Error(T`Höchstens ${MAX_DEPTH} Ebenen.`);
    const clean = line.trim().replace(/^[-*•]\s+/, '');
    const at = SEPARATOR.exec(clean);
    const name = (at ? clean.slice(0, at.index) : clean).trim(), role = at ? clean.slice(at.index + at[0].length).trim() : '';
    out.push({ name: name.slice(0, MAX_TEXT), role: role.slice(0, MAX_TEXT), ...(Math.max(name.length, role.length) > MAX_TEXT ? { short: true } : {}), parent: open.length ? open[open.length - 1].at : -1 });
    open.push({ indent, at: out.length - 1 });
  }
  return out;
}

const HEADS = {
  id: /^(id|nr\.?|nummer|personalnummer|employee ?id|número|numéro|matricule)$/i,
  name: /^(name|mitarbeiter(\/?in)?|person|employee|full ?name|nombre|nom)$/i,
  role: /^(rolle|position|funktion|titel|stelle|role|title|job ?title|cargo|puesto|rol|poste|fonction|rôle)$/i,
  boss: /^(vorgesetzte[r]?|vorgesetzte\/?r|leitung|berichtet an|manager|manager ?id|reports ?to|supervisor|superior|jefe|jefa|responsable)$/i,
};

// Ein Trenner im Namen läse sich sonst als Beginn der Rolle. Einen Strich am Anfang schützt ein zweiter, den parseOutline als Aufzählung entfernt.
const safeName = (s) => (/^[-*•]\s/.test(s) ? '- ' : '') + `${s} `.replace(new RegExp(SEPARATOR, 'g'), '-').trim();

/** CSV mit Kopfzeile (Name, Rolle, Vorgesetzte) in den eingerückten Text des Dialogs übersetzen. onNameless(Anzahl): Zeilen mit Angaben, aber ohne Namen, fehlen darin */
export function csvToOutline(csv, onNameless = () => {}) {
  const rows = parseCsv(csv);
  const col = Object.fromEntries(Object.entries(HEADS).map(([k, re]) => [k, (rows[0] || []).findIndex((x) => re.test(x))]));
  if (col.name < 0 || col.boss < 0) throw new Error(T('Die erste Zeile muss die Spalten „Name“ und „Vorgesetzte“ nennen, dazu gern „Rolle“.'));
  if (rows.length - 1 > MAX_PEOPLE) throw tooMany();
  const cell = (r, k) => (col[k] < 0 ? '' : String(r[col[k]] ?? '').replace(/\s+/g, ' ').trim());
  const listed = rows.slice(1).map((r) => ({ id: cell(r, 'id'), name: cell(r, 'name'), role: cell(r, 'role'), boss: cell(r, 'boss'), kids: [] }));
  const people = listed.filter((p) => p.name), nameless = listed.filter((p) => !p.name && (p.id || p.role || p.boss));
  const byId = new Map(), byName = new Map();
  for (const p of people) {
    const id = p.id.toLowerCase();
    if (id) byId.set(id, byId.has(id) ? null : p);
    const n = p.name.toLowerCase();
    byName.set(n, byName.has(n) ? null : p);
  }
  const top = [];
  for (const p of people) {
    const ref = p.boss.toLowerCase();
    if (ref && byId.get(ref) === null) throw new Error(T`Die ID „${p.boss}“ steht bei mehreren Personen. Jede Person braucht eine eigene ID.`);
    const boss = byId.get(ref) ?? byName.get(ref);
    if (ref && boss === null) throw new Error(T`„${p.boss}“ kommt mehrfach vor. Eine Spalte „ID“ macht die Angabe eindeutig.`);
    if (ref && !boss && nameless.some((x) => x.id.toLowerCase() === ref)) throw new Error(T`„${p.boss}“ steht bei „${p.name}“ als Vorgesetzte, in der Zeile mit dieser ID fehlt aber der Name.`);
    if (ref && !boss) throw new Error(T`„${p.boss}“ steht bei „${p.name}“ als Vorgesetzte, kommt in der Datei aber nicht vor.`);
    (boss ? boss.kids : top).push(p);
  }
  const lines = [], stack = top.reverse().map((p) => [p, 0]);
  while (stack.length) {
    const [p, depth] = stack.pop();
    if (depth >= MAX_DEPTH) throw new Error(T`Höchstens ${MAX_DEPTH} Ebenen.`);
    lines.push('  '.repeat(depth) + safeName(p.name) + (p.role ? ` – ${p.role}` : ''));
    stack.push(...p.kids.reverse().map((k) => [k, depth + 1]));
  }
  // Wer im Kreis berichtet, hängt an keiner Spitze
  if (lines.length < people.length) throw new Error(T('In der Datei berichten Personen im Kreis aneinander.'));
  if (nameless.length) onNameless(nameless.length);
  return lines.join('\n');
}

const LOOK = [{ fill: '#4262ff', stroke: 'none' }, { fill: '#eaf3fd', stroke: '#4262ff' }, { fill: '#ffffff', stroke: '#4262ff' }];

/** Elemente zum eingerückten Text: Formen und Mindmap-Verbinder. Mehrere Spitzen stehen nebeneinander. mind: gewöhnliche Mindmap mit Ästen nach beiden Seiten */
export function orgElements(text, { mind = false } = {}) {
  const people = parseOutline(text);
  const depth = [];
  people.forEach((p) => depth.push(p.parent < 0 ? 0 : depth[p.parent] + 1));
  const lineCount = (t, bold) => (t ? wrap(t, WIDTH - 24, SIZE, bold).length : 0);
  const height = Math.max(64, ...people.map((p) => Math.ceil((lineCount(p.name, true) + lineCount(p.role, false)) * SIZE * 1.3 + 20)));
  // x hält die Reihenfolge der Geschwister fest, danach ordnet mindTree
  const nodes = people.map((p, i) => ({
    id: uid(), type: 'shape', shape: 'roundrect', x: i, y: depth[i], w: WIDTH, h: height, z: i + 1, mind: true, strokeWidth: 2, fontSize: SIZE, align: 'center', valign: 'middle',
    ...LOOK[Math.min(depth[i], LOOK.length - 1)],
    text: p.role ? `${p.name}\n${p.role}` : p.name, runs: p.name ? [{ s: 0, e: p.name.length, b: true }] : undefined,
    ...(p.parent < 0 ? { ...(mind ? {} : { mindDir: 'down' }), mindAuto: true } : {}),
  }));
  const kids = new Map();
  people.forEach((p, i) => {
    if (p.parent < 0) return;
    const boss = nodes[p.parent].id;
    if (!kids.has(boss)) kids.set(boss, []);
    kids.get(boss).push(nodes[i].id);
  });
  const boxes = new Map(nodes.map((n) => [n.id, n]));
  let right = 0;
  const at = new Map();
  people.forEach((p, i) => {
    if (p.parent >= 0) return;
    const tree = [...mindTree(boxes, kids, nodes[i].id, mind ? { dir: 'both', was: 'down', spread: true } : { dir: 'down' })];
    const left = tree.reduce((m, [, q]) => Math.min(m, q.x), Infinity), end = tree.reduce((m, [, q]) => Math.max(m, q.x + WIDTH), -Infinity);
    for (const [id, q] of tree) at.set(id, { x: Math.round(q.x - left + right), y: Math.round(q.y) });
    right += end - left + TREE_GAP;
  });
  for (const n of nodes) Object.assign(n, at.get(n.id));
  const lines = people.flatMap((p, i) => (p.parent < 0 ? [] : [{
    id: uid(), type: 'connector', from: { id: nodes[p.parent].id }, to: { id: nodes[i].id }, z: 0, stroke: '#4262ff', strokeWidth: 2, routing: mind ? 'curve' : 'elbow', arrowEnd: false, mind: true,
  }]));
  return [...lines, ...nodes];
}
