// Weitere Diagrammarten in Mermaid-Schreibweise: Zustände, Klassen und Datenmodelle (ER). Liefert denselben Aufbau wie parseFlowchart in
// diagram-parse.js, gezeichnet wird dort. Eigene Umsetzung ohne Fremdbibliothek.
import { T } from './i18n.js';
import { measure } from './util.js';
import { cleanLabel, MAX_NODES } from './diagram-parse.js';

export const KIND_EXAMPLES = {
  state: T`stateDiagram-v2
  [*] --> Neu
  Neu --> InArbeit : zuweisen
  state "In Arbeit" as InArbeit {
    [*] --> Analyse
    Analyse --> Umsetzung
    Umsetzung --> [*]
  }
  state pruefung <<choice>>
  InArbeit --> pruefung : fertig
  pruefung --> Geschlossen : Abnahme
  pruefung --> InArbeit : Mängel
  Geschlossen --> [*]`,
  class: T`classDiagram
  class Fahrzeug {
    <<abstract>>
    +String kennzeichen
    +fahren() void
  }
  Fahrzeug <|-- Auto
  Fahrzeug <|-- Fahrrad
  Auto "1" *-- "4" Rad : hat
  Person "1" --> "0..*" Fahrzeug : besitzt
  Person : +String name`,
  er: T`erDiagram
  KUNDE ||--o{ BESTELLUNG : erteilt
  BESTELLUNG ||--|{ POSITION : enthält
  ARTIKEL ||--o{ POSITION : "kommt vor in"
  KUNDE {
    int id PK
    string name
    string email UK
  }
  BESTELLUNG {
    int id PK
    int kunde_id FK
    date datum
  }`,
};

const FONT_SIZE = 14, LINE = FONT_SIZE * 1.25;
const NAME = '[\\p{L}\\p{N}_][\\p{L}\\p{N}_.]*(?:-(?!-)[\\p{L}\\p{N}_.]+)*';

const unclear = (line) => new Error(T`Unverständlich: „${line.slice(0, 40)}“`);

// Zeilen ohne Kommentare und ohne „:::stil“. Ein „{ … }“ in einer Zeile wird auf mehrere verteilt.
const STYLE = /(?<=[\p{L}\p{N}_`"~\]}])\s*:::[\p{L}\p{N}_]+(?:-(?!-)[\p{L}\p{N}_]+)*/gu;
function linesOf(text) {
  return text.split('\n').slice(1).map((l) => l.replace(/%%.*$/, '').replace(STYLE, '').trim())
    .flatMap((l) => {
      const i = l.endsWith('}') ? l.indexOf('{') : -1, head = l.slice(0, Math.max(0, i)), body = l.slice(i + 1, -1);
      return i > 0 && !head.includes('"') && /[^|o}\s-]/.test(head) ? [`${head.trim()} {`, ...body.split(';').map((x) => x.trim()), '}'] : [l];
    })
    .filter(Boolean);
}

// Angaben, die nur Aussehen oder Verhalten betreffen. So heißen darf ein Element trotzdem: Dann folgt ein Pfeil, ein Doppelpunkt oder eine Klammer.
const STYLED = new RegExp(`^class\\s+${NAME}(?:\\s*,\\s*${NAME})*\\s+${NAME}$`, 'u');
const cosmetic = (l) => STYLED.test(l) || /^acc(?:Title|Descr)\s*:/.test(l) ||
  /^(?:classDef|style|linkStyle|cssClass|click|link|callback|title|hide|scale)\s+(?!(?:"[^"]*"\s*)?[<*o|}()]{0,2}(?:--|\.\.)|[:{])/.test(l);

const unclosed = (l) => new Error(T`Nicht abgeschlossen: „${l.slice(0, 40)}“`);

export function graph() {
  const g = { dir: 'TB', nodes: new Map(), order: [], edges: [], groups: [] };
  g.add = (id, props = {}) => {
    if (!g.nodes.has(id)) {
      if (g.nodes.size >= MAX_NODES) throw new Error(T`Höchstens ${MAX_NODES} Knoten je Diagramm`);
      g.nodes.set(id, { id, label: id, shape: 'roundrect' });
      g.order.push(id);
    }
    return Object.assign(g.nodes.get(id), props);
  };
  g.direction = (line) => {
    const m = /^direction\s+(TB|TD|BT|LR|RL)$/i.exec(line);
    if (m) g.dir = m[1].toUpperCase().replace('TD', 'TB');
    return !!m;
  };
  return g;
}

export const NOTE = { shape: 'note', style: ['#fff9b1', '#c9a800'] };
export const line = (from, to, o = {}) => ({ from, to, arrow: 'none', arrowStart: 'none', label: '', ...o });

/* ---------------- Zustände ---------------- */

export const parseState = (text) => readState(linesOf(text));

/** Zeilen ohne Kommentare und ohne Kopfzeile; auch plantuml-parse.js schreibt seine Zustände so auf */
export function readState(lines) {
  const g = graph();
  const scopes = [];           // offene zusammengesetzte Zustände
  const composite = new Map(); // Kennung → Gruppe
  const raw = [];
  const titles = new Map();
  let marks = 0, note = null;
  const scope = () => scopes.at(-1) || g;
  const see = (id, props) => {
    g.add(id, props);
    // Ein vorher außerhalb genannter Zustand gehört in den Rahmen, in dem er vorkommt
    if (scopes.length && g.groups.every((s) => !s.ids.has(id) || scopes.includes(s))) for (const s of scopes) s.ids.add(id);
    return id;
  };
  // [*]: links vom Pfeil der Anfang, rechts das Ende, je einmal in jedem zusammengesetzten Zustand
  const end = (name, source) => {
    if (name !== '[*]') return composite.has(name) ? name : see(name);
    const key = source ? 'start' : 'stop';
    return (scope()[key] ||= see(`[*]${++marks}`, source ? { label: '', shape: 'initial', size: { w: 36, h: 36 }, style: ['#1a1a1a', '#1a1a1a'] } : { label: '', shape: 'final', size: { w: 40, h: 40 }, style: ['#ffffff', '#1a1a1a'] }));
  };
  const addNote = (at, t) => {
    const id = see(`[note]${++marks}`, { ...NOTE, label: t });
    raw.push(line(end(at, true), id, { dashed: true }));
  };
  const edge = new RegExp(`^(\\[\\*\\]|${NAME})\\s*-->\\s*(\\[\\*\\]|${NAME})\\s*(?::\\s*(.*))?$`, 'u');
  const open = new RegExp(`^state\\s+(?:"([^"]*)"\\s+as\\s+)?(${NAME})\\s*(\\{|<<(\\w+)>>|\\[\\[(\\w+)\\]\\])?$`, 'u');
  const about = new RegExp(`^(${NAME})\\s*(?::\\s*(.+))?$`, 'u');
  for (const l of lines) {
    let m;
    if (note) {
      if (/^end note$/i.test(l)) {
        addNote(note.at, note.lines.join('\n'));
        note = null;
      } else note.lines.push(l);
    } else if (cosmetic(l) || g.direction(l) || /^-{2,}$/.test(l)) continue;
    else if ((m = edge.exec(l))) raw.push(line(end(m[1], true), end(m[2], false), { arrow: 'arrow', label: cleanLabel(m[3] || '') }));
    else if ((m = /^note\s+(?:left|right)\s+of\s+(\S+?)\s*(?::\s*(.*))?$/i.exec(l))) {
      if (m[2]) addNote(m[1], cleanLabel(m[2]));
      else note = { at: m[1], lines: [], open: l };
    } else if ((m = open.exec(l))) {
      const [, title, id, tail, kind, kind2] = m;
      if (tail === '{') {
        const s = { title: title || titles.get(id) || g.nodes.get(id)?.label || id, ids: new Set(), parent: scopes.at(-1), open: l };
        if (g.groups.length >= MAX_NODES) throw new Error(T`Höchstens ${MAX_NODES} Knoten je Diagramm`);
        composite.set(id, s);
        g.groups.push(s);
        scopes.push(s);
      } else {
        const k = (kind || kind2 || '').toLowerCase();
        if (k === 'choice') see(id, { label: '', shape: 'diamond', size: { w: 60, h: 60 } });
        else if (k === 'fork' || k === 'join') see(id, { label: '', shape: 'forkbar', size: { w: 180, h: 10 }, style: ['#1a1a1a', '#1a1a1a'] });
        else see(id, title ? { label: cleanLabel(title) } : {});
        if (title) titles.set(id, title);
      }
    } else if (l === '}') {
      if (!scopes.pop()) throw unclear(l);
    } else if ((m = about.exec(l))) {
      if (composite.has(m[1])) {
        if (m[2]) composite.get(m[1]).title = cleanLabel(m[2]);
      } else {
        const n = g.nodes.get(see(m[1]));
        if (m[2]) n.label = n.described || n.label !== n.id ? `${n.label}\n${cleanLabel(m[2])}` : cleanLabel(m[2]);
        if (m[2]) n.described = true;
      }
    } else throw unclear(l);
  }
  if (note || scopes.length) throw unclosed((note || scopes.at(-1)).open);
  // Ein zusammengesetzter Zustand ist ein Rahmen: Pfeile an ihm enden an seinem Anfang bzw. beginnen an seinem Ende.
  // Leere bleiben gewöhnliche Zustände.
  const real = (s) => [...s.ids].filter((id) => !composite.has(id) || !composite.get(id).ids.size);
  for (const [id, s] of composite) {
    if (!real(s).length) {
      g.groups.splice(g.groups.indexOf(s), 1);
      s.ids.clear();
      g.add(id, { label: s.title });
    } else if (g.nodes.delete(id)) {
      g.order.splice(g.order.indexOf(id), 1);
      for (const o of g.groups) o.ids.delete(id);
    }
  }
  const at = (id, source) => {
    const s = composite.get(id);
    if (!s || !s.ids.size) return id;
    return source ? s.stop || real(s).at(-1) : s.start || real(s)[0];
  };
  g.edges = raw.map((e) => ({ ...e, from: at(e.from, true), to: at(e.to, false) }));
  if (!g.nodes.size) throw new Error(T('Keine Zustände gefunden'));
  return g;
}

/* ---------------- Klassen und Datenmodelle: Kästen mit Abschnitten ---------------- */

export function boxed(n, shape, sections, style) {
  const text = sections.map((s) => s.join('\n')).join('\n--\n');
  const all = sections.flat();
  const w = Math.max(160, Math.min(460, Math.ceil(Math.max(...all.map((l) => measure(l, FONT_SIZE, true)), 0)) + 28));
  const h = Math.ceil(sections.reduce((s, l) => s + Math.max(1, l.length) * LINE + 12, 0)) + 4;
  return Object.assign(n, { label: text, shape, style, size: { w, h }, props: { fontSize: FONT_SIZE, align: 'left', valign: 'top' } });
}

// Beschriftung mit Vielfachheiten an beiden Enden: Ein Verbinder trägt nur einen Text
export const withCounts = (label, a, b) => [cleanLabel(label), a || b ? `(${a || '–'} : ${b || '–'})` : ''].filter(Boolean).join(' ');

export const HEADS = { '<|': 'triangle', '|>': 'triangle', '*': 'diamondFilled', o: 'diamond', '<': 'open', '>': 'open', '()': 'circle' };

export function parseClass(text) {
  const g = graph();
  const info = new Map();
  const groups = [];
  let cur = null, opened = '', marks = 0;
  const generic = (s) => s.replace(/~([^~]*)~/g, '<$1>');
  const cls = (name) => {
    const id = name.replace(/`/g, '').replace(/~.*$/, '');
    if (!info.has(id)) {
      g.add(id);
      info.set(id, { title: generic(name.replace(/`/g, '')), stereo: [], attrs: [], ops: [] });
      if (groups.length) groups.at(-1).ids.add(id);
    }
    return id;
  };
  const member = (id, t) => {
    const c = info.get(id), s = /^<<(.+)>>$/.exec(t);
    if (s) c.stereo.push(`«${s[1].trim()}»`);
    else (t.includes('(') ? c.ops : c.attrs).push(generic(t.replace(/\)[$*]/, ')').replace(/[$*]$/, '')));
  };
  const N = '(`[^`]+`|[\\p{L}\\p{N}_][\\p{L}\\p{N}_.]*(?:~[^~]*~)?)';
  const relation = new RegExp(`^${N}\\s*(?:"([^"]*)"\\s*)?(<\\||\\*|o|<|\\(\\))?(--|\\.\\.)(\\|>|\\*|o(?=[\\s"])|>|\\(\\))?\\s*(?:"([^"]*)"\\s*)?${N}\\s*(?::\\s*(.*))?$`, 'u');
  const declare = new RegExp(`^class\\s+${N}\\s*(?:\\["([^"]*)"\\])?\\s*(?:(\\{)\\s*(\\})?)?$`, 'u');
  const outside = new RegExp(`^${N}\\s*:\\s*(.+)$`, 'u');
  for (const l of linesOf(text)) {
    let m;
    if (cur) {
      if (l === '}') cur = null;
      else member(cur, l);
    } else if (cosmetic(l) || g.direction(l)) continue;
    else if ((m = declare.exec(l))) {
      const id = cls(m[1]);
      if (m[2]) info.get(id).title = cleanLabel(m[2]);
      if (m[3] && !m[4]) [cur, opened] = [id, l];
    } else if ((m = /^namespace\s+(\S+)\s*\{$/.exec(l))) {
      const s = { title: m[1], ids: new Set(), parent: groups.at(-1) };
      g.groups.push(s);
      groups.push(s);
    } else if (l === '}' && groups.length) groups.pop();
    else if ((m = /^<<(.+)>>\s*(\S+)$/.exec(l))) member(cls(m[2]), `<<${m[1]}>>`);
    else if ((m = /^note\s+(?:for\s+(\S+)\s+)?"([^"]*)"$/i.exec(l))) {
      const id = `[note]${++marks}`;
      g.add(id, { ...NOTE, label: cleanLabel(m[2]).replace(/\\n/g, '\n') });
      if (m[1]) g.edges.push(line(cls(m[1]), id, { dashed: true }));
    } else if ((m = relation.exec(l))) {
      g.edges.push(line(cls(m[1]), cls(m[7]), { dashed: m[4] === '..', arrowStart: HEADS[m[3]] || 'none', arrow: HEADS[m[5]] || 'none', label: withCounts(m[8] || '', m[2], m[6]) }));
    } else if ((m = outside.exec(l))) member(cls(m[1]), m[2].trim());
    else throw unclear(l);
  }
  if (cur) throw unclosed(opened);
  if (!info.size) throw new Error(T('Keine Klassen gefunden'));
  for (const [id, c] of info) boxed(g.nodes.get(id), 'umlclass', [[...c.stereo, c.title], c.attrs, c.ops], ['#ffffff', '#4262ff']);
  return g;
}

// Zeichen am Linienende → [Linienende, Vielfachheit]
export const LEFT = { '|o': ['bar', '0..1'], '||': ['bar', '1'], '}o': ['crow', '0..*'], '}|': ['crow', '1..*'] };
export const RIGHT = { 'o|': LEFT['|o'], '||': LEFT['||'], 'o{': LEFT['}o'], '|{': LEFT['}|'] };

export function parseEr(text) {
  const g = graph();
  const info = new Map();
  let cur = null, opened = '';
  const entity = (name, title) => {
    const id = name.replace(/"/g, '');
    if (!info.has(id)) {
      g.add(id);
      info.set(id, { title: id, rows: [] });
    }
    if (title) info.get(id).title = cleanLabel(title);
    return id;
  };
  const N = `("[^"]+"|${NAME})`, ALIAS = '(?:\\[([^\\]]+)\\])?';
  const relation = new RegExp(`^${N}\\s*(\\|o|\\|\\||\\}o|\\}\\|)(--|\\.\\.)(o\\||\\|\\||o\\{|\\|\\{)\\s*${N}\\s*(?::\\s*(.*))?$`, 'u');
  const declare = new RegExp(`^${N}\\s*${ALIAS}\\s*(\\{)?\\s*(\\})?$`, 'u');
  for (const l of linesOf(text)) {
    let m;
    if (cur) {
      if (l === '}') cur = null;
      else {
        // Auch mehrere Attribute in einer Zeile: Typ, Name, Schlüssel, Bemerkung
        const row = /\s*([^\s"]+)\s+([^\s"]+)(?:\s+((?:PK|FK|UK)(?:\s*,\s*(?:PK|FK|UK))*)(?=\s|$))?(?:\s+"[^"]*")?(?=\s|$)/y;
        while (row.lastIndex < l.length) {
          const from = row.lastIndex;
          if (!(m = row.exec(l))) throw unclear(l.slice(from));
          info.get(cur).rows.push(`${m[2]}: ${m[1]}${m[3] ? ` ${m[3]}` : ''}`);
        }
      }
    } else if (cosmetic(l) || g.direction(l)) continue;
    else if ((m = relation.exec(l))) {
      const [a, b] = [LEFT[m[2]], RIGHT[m[4]]];
      g.edges.push(line(entity(m[1]), entity(m[5]), { dashed: m[3] === '..', arrowStart: a[0], arrow: b[0], label: withCounts(m[6] || '', a[1], b[1]) }));
    } else if ((m = declare.exec(l))) {
      const id = entity(m[1], m[2]);
      if (m[3] && !m[4]) [cur, opened] = [id, l];
    } else throw unclear(l);
  }
  if (cur) throw unclosed(opened);
  if (!info.size) throw new Error(T('Keine Entitäten gefunden'));
  for (const [id, e] of info) boxed(g.nodes.get(id), 'ertable', [[e.title], e.rows], ['#ffffff', '#12b886']);
  return g;
}
