// Diagramme in PlantUML-Schreibweise lesen: ein fester Teil der Sequenz-, Klassen-, Aktivitäts-, Zustands-, Komponenten- und
// Use-Case-Diagramme. Eigene Umsetzung: Es wird nichts nachgeladen (!include), nichts ausgeführt und kein Server gefragt.
// Heraus kommt derselbe Aufbau wie aus der Mermaid-Schreibweise, gezeichnet wird in diagram-parse.js.
// Was nicht dazugehört, wird übersprungen und mit seiner Zeilennummer genannt. Jede Zeile wird von links nach rechts einmal gelesen.
import { T } from './i18n.js';
import { cleanLabel, MAX_EDGES, MAX_NODES } from './diagram-parse.js';
import { boxed, graph, HEADS, LEFT, line, NOTE, readState, RIGHT, withCounts } from './diagram-kinds.js';

export const PLANTUML_EXAMPLE = T`@startuml
actor Kunde
participant "Web-App" as Web
database Lager
Kunde -> Web : Bestellung absenden
Web -> Lager : Bestand prüfen
Lager --> Web : verfügbar
alt genug auf Lager
  Web --> Kunde : Bestätigung
else ausverkauft
  Web --> Kunde : Hinweis
end
note over Web, Lager : täglicher Abgleich
@enduml`;

const MAX_LINE = 1000, MAX_DEPTH = 40, MAX_NOTES = 50;
const MAX_OPEN = 200000; // so oft dürfen offene Enden eines Ablaufs insgesamt weitergereicht werden

const NAME = /[\p{L}\p{N}_]+(?:(?:\.|::)[\p{L}\p{N}_]+)*/uy;
const space = (s, i) => {
  while (s[i] === ' ' || s[i] === '\t') i++;
  return i;
};
const nameAt = (s, i) => {
  NAME.lastIndex = i;
  return NAME.exec(s)?.[0] || '';
};
// Text zwischen Klammern, innere Klammern zählen mit: [Inhalt, Stelle dahinter] oder null
function pair(s, i, open, close) {
  if (s[i] !== open) return null;
  for (let k = i, depth = 0; k < s.length; k++) {
    if (s[k] === open) depth++;
    else if (s[k] === close && --depth === 0) return [s.slice(i + 1, k).trim(), k + 1];
  }
  return null;
}
const quoted = (s, i) => {
  const end = s[i] === '"' ? s.indexOf('"', i + 1) : -1;
  return end < 0 ? null : [s.slice(i + 1, end), end + 1];
};
// Auszeichnungen im Text: Umbruch bleibt, Farben, Größen und Fettschrift entfallen
const TAGS = /<\/?(?:b|i|u|s|w|color|size|back|font|plain)(?:[:=][^<>]{0,40})?>/gi;
const label = (t) => cleanLabel(String(t || '').replace(/\\[nlr]/g, '\n').replace(TAGS, '').replace(/\*\*([^*\n]+)\*\*/g, '$1'));

/* ---------------- Vorbereitung ---------------- */

const LOOK = /^(?:skinparam|hide|show|scale|skin|remove|restore|autoactivate|allowmixing|allow_mixing|page|set|sprite)\b/i;
const HEADINGS = /^(?:title|header|footer|caption|legend|mainframe|(?:left|right|center) (?:header|footer))\b/i;

const braces = (s) => s.split('{').length - s.split('}').length;

// Zeilen mit Nummer, ohne Kommentare, Gestaltung und Überschriften
function prepare(text, skip) {
  const out = [];
  let dir = null, until = null, begun = null, done = false;
  const raw = text.split('\n');
  for (let k = 0; k < raw.length; k++) {
    const no = k + 1;
    let s = raw[k].trim();
    if (begun && begun.kind === 'comment') {
      const end = s.indexOf("'/");
      if (end < 0) continue;
      s = s.slice(end + 2).trim();
      begun = null;
    }
    if (s.startsWith("/'")) {
      const end = s.indexOf("'/", 2);
      if (end < 0) {
        begun = { kind: 'comment', no };
        continue;
      }
      s = s.slice(end + 2).trim();
    }
    if (!s || s[0] === "'") continue;
    if (s.length > MAX_LINE) {
      skip(no, T`Zeile länger als ${MAX_LINE} Zeichen`);
      continue;
    }
    if (until) {
      // Zahl: offene geschweifte Klammern
      if (typeof until === 'number') until += braces(s);
      if (typeof until === 'number' ? until <= 0 : until.test(s)) until = begun = null;
      continue;
    }
    if (done) {
      skip(no, T('Inhalt nach @enduml'));
      continue;
    }
    const start = /^@start([a-z]+)/i.exec(s);
    if (start) {
      if (start[1].toLowerCase() !== 'uml') throw new Error(T`Zeile ${no}: „@start${start[1].slice(0, 20)}“ wird nicht unterstützt`);
      continue;
    }
    if (/^@end/i.test(s)) done = true;
    else if (s[0] === '!') skip(no, T('Vorverarbeitung (!include, !define …) wird nicht ausgeführt'));
    else if (/^<style>/i.test(s)) {
      skip(no, T('Angaben zum Aussehen'));
      if (!/<\/style>/i.test(s)) [until, begun] = [/<\/style>/i, { no, s }];
    } else if (/^left to right direction$/i.test(s)) dir = 'LR';
    else if (/^top to bottom direction$/i.test(s)) dir = 'TB';
    // Ein Element darf so heißen: Dann folgt ein Pfeil oder ein Doppelpunkt
    else if ((LOOK.test(s) || HEADINGS.test(s)) && !/^\w+\s*(?:[<*o|]{0,2}(?:-[->[|]|\.\.)|:)/.test(s)) {
      const heading = HEADINGS.exec(s);
      skip(no, heading ? T('Titel, Kopfzeilen und Legenden') : T('Angaben zum Aussehen'));
      if (!heading && s.endsWith('{')) [until, begun] = [1, { no, s }];
      else if (heading && (/^legend\b/i.test(s) || s.length === heading[0].length)) [until, begun] = [/^end ?(?:title|header|footer|caption|legend)/i, { no, s }];
    } else out.push({ no, s });
  }
  if (begun) throw new Error(begun.s ? T`Zeile ${begun.no}: Nicht abgeschlossen: „${begun.s.slice(0, 40)}“` : T`Zeile ${begun.no}: Der Kommentar ist nicht abgeschlossen`);
  return { lines: out, dir };
}

// Teil vor der Beschriftung, ohne Text in Anführungszeichen: Nur er verrät die Diagrammart
const bare = (s) => s.replace(/"[^"]*"/g, '""').split(/\s:|:\s/, 1)[0];

function kindOf(lines) {
  let state = false, activity = false, sequence = false, cls = false, parts = false, relation = false, body = false;
  for (const { s } of lines) {
    // Im Rumpf einer Klasse stehen beliebige Namen
    if (body) {
      body = s !== '}';
      continue;
    }
    const b = bare(s);
    if (/^\(\*\)/.test(s)) throw new Error(T('Aktivitätsdiagramme bitte in der neuen Schreibweise: start, :Schritt;, stop'));
    if (/^(?:start|stop)$/i.test(s) || /^:[^:]*;$/.test(s) || /^(?:if|while|switch)\s*\(/i.test(s) || /^(?:repeat|fork)$/i.test(s)) activity = true;
    else if (b.includes('[*]') || /^state\s/i.test(b)) state = true;
    else if (/^(?:participant|collections|autonumber|activate|deactivate|return|alt|opt|loop|par|break|critical|group|create)\b/i.test(b) || /^==.*==$/.test(s) || /^note\s+over\b/i.test(b)) sequence = true;
    else if (/^(?:abstract|class|enum|annotation|struct)\b/i.test(b) || /^(?:interface|entity)\b.*\{$/i.test(b)) {
      cls = true;
      body = s.endsWith('{');
    }
    else if (/^(?:component|usecase|package|node|cloud|folder|frame|rectangle|artifact|storage|card|agent|file|stack|hexagon)\b/i.test(b) || /\([^()]*\)|\[[^[\]#*]+\]/.test(b) || /^:[^:]+:/.test(s)) parts = true;
    if (/<\|[-.]|[-.]\|>|\*[-.]{2}|[-.]{2}\*|\so[-.]{2}|[-.]{2}o\s|[|}][|o][-.]|[-.][|o][|{]/.test(b) || /^interface\s/i.test(b)) relation = true;
  }
  if (activity) return 'activity';
  if (state) return 'state';
  if (cls) return 'class';
  if (sequence) return 'sequence';
  if (parts) return 'component';
  return relation ? 'class' : 'sequence';
}

/* ---------------- Gemeinsames ---------------- */

const LEFT_HEAD = /<\||<<|\|\||\|o|\}o|\}\||\(\)|[<*o^]/y, RIGHT_HEAD = /\|>|>>|\|\||o\||o\{|\|\{|\(\)|>|\*|\^|o(?=[\s"[(:]|$)/y;
const BODY = /[-.=~]+(?:(?:\[[^\]]{0,60}\])?(?:left|right|up|down|le|ri|do|[lrud])?[-.=~]+)?/y;
const stickyAt = (re, s, i) => {
  re.lastIndex = i;
  return re.exec(s)?.[0] || '';
};

/**
 * Verbindung „A "1" <|-- "n" B : Text“. endAt(s, i) liest ein Ende: { i, … } oder null.
 * Liefert { a, b, left, right, dashed, thick, countA, countB, text } oder null, wenn die Zeile keine Verbindung ist.
 */
function link(s, endAt) {
  const a = endAt(s, 0);
  if (!a) return null;
  let i = space(s, a.i);
  const countA = quoted(s, i);
  if (countA) i = space(s, countA[1]);
  const left = stickyAt(LEFT_HEAD, s, i);
  i += left.length;
  const body = stickyAt(BODY, s, i);
  if (!body) return null;
  i += body.length;
  const right = stickyAt(RIGHT_HEAD, s, i);
  i = space(s, i + right.length);
  const countB = quoted(s, i);
  let b = null;
  // Anführungszeichen: Vielfachheit, wenn danach noch ein Name kommt, sonst selbst der Name
  if (countB && s[space(s, countB[1])] !== ':') b = endAt(s, space(s, countB[1]));
  const count = b ? countB[0] : '';
  b ||= endAt(s, i);
  if (!b) return null;
  i = space(s, b.i);
  if (i < s.length && s[i] !== ':') return null;
  const strokes = body.replace(/\[[^\]]*\]/, '');
  if (strokes.length < 2 && strokes !== '-' && !left && !right) return null;
  return { a, b, left, right, dashed: /[.~]/.test(strokes), thick: strokes.includes('='), countA: countA?.[0] || '', countB: count, text: label(s.slice(i + 1)) };
}

// Notizen: „note left of X : Text“, „note "Text" as N“ oder mehrzeilig bis „end note“
const noteAt = (s) => {
  const m = /^[hr]?note\s+(left|right|top|bottom|over)\b(.*)$/i.exec(s);
  if (!m) return null;
  const rest = m[2].replace(/^\s+of\b/i, ''), colon = rest.indexOf(':');
  const who = (colon < 0 ? rest : rest.slice(0, colon)).replace(/#\w+/g, '').trim();
  return { where: m[1].toLowerCase(), who, text: colon < 0 ? null : rest.slice(colon + 1).trim() };
};

function blockText(lines, k, end) {
  const from = k, out = [];
  for (k++; k < lines.length; k++) {
    if (end.test(lines[k].s)) return [out.join('\n'), k];
    out.push(lines[k].s);
  }
  throw new Error(T`Zeile ${lines[from].no}: Nicht abgeschlossen: „${lines[from].s.slice(0, 40)}“`);
}
const END_NOTE = /^end ?[hr]?note$/i;

const unsupported = () => T('Nicht unterstützt');
const at = (no, message) => new Error(T`Zeile ${no}: ${message}`);

/* ---------------- Sequenz ---------------- */

const SEQ_ARROW = /<<--|<<-|<--|<-|(?:-(?:\[[^\]]{0,60}\])?-?)(?:>>|>|\\\\|\\|\/\/|\/)?(?:[xo](?=\s))?/y;

function sequence(lines, skip) {
  const parts = new Map(), steps = [];
  let auto = false, last = null, depth = 0;
  const see = (id, text, actor) => {
    if (!parts.has(id)) {
      if (parts.size >= 100) throw new Error(T`Höchstens ${100} Teilnehmende je Diagramm`);
      parts.set(id, { id, label: text || id, actor: !!actor });
    } else if (text) parts.get(id).label = text;
    return id;
  };
  const aliases = new Map(); // Name in Anführungszeichen → Kürzel
  const who = (s, i) => {
    const q = quoted(s, i);
    if (q) return { id: aliases.get(q[0]) || q[0], text: label(q[0]), i: q[1] };
    const n = nameAt(s, i);
    return n ? { id: aliases.get(n) || n, i: i + n.length } : null;
  };
  const known = (e) => (parts.has(e.id) ? e.id : see(e.id, e.text));
  for (let k = 0; k < lines.length; k++) {
    const { no, s } = lines[k];
    let m;
    if ((m = /^(?:create\s+)?(participant|actor|boundary|control|entity|database|collections|queue)\s+/i.exec(s))) {
      const first = who(s, m[0].length);
      if (!first) {
        skip(no, unsupported());
        continue;
      }
      let i = space(s, first.i), id = first.id, text = first.text || '';
      if (/^as\s/i.test(s.slice(i, i + 3))) {
        const second = who(s, space(s, i + 2));
        if (second) {
          // „"Langer Name" as K“ und „K as "Langer Name"“ sind beide üblich
          if (second.text) text = second.text;
          else {
            text = text || label(first.id);
            aliases.set(first.text || first.id, second.id);
            id = second.id;
          }
          i = space(s, second.i);
        }
      }
      see(id, text, m[1].toLowerCase() === 'actor');
      if (/\border\b/i.test(s.slice(i))) skip(no, T('Reihenfolge der Teilnehmenden (order)'));
    } else if (/^autonumber\b/i.test(s)) {
      auto = true;
      if (s.length > 10) skip(no, T('Startwert und Format der Nummern'));
    } else if ((m = /^(alt|opt|loop|par|break|critical|group)\b\s*(.*)$/i.exec(s))) {
      if (++depth > 10) throw at(no, T('Blöcke sind zu tief verschachtelt'));
      steps.push({ kind: 'open', label: `${m[1].toLowerCase()}${m[2] ? ' ' + label(m[2]) : ''}` });
    } else if ((m = /^(?:else|also)\b\s*(.*)$/i.exec(s))) {
      if (depth) steps.push({ kind: 'else', label: label(m[1]) });
      else skip(no, unsupported());
    } else if (/^end$/i.test(s)) {
      if (!depth) throw at(no, T('„end“ ohne Anfang'));
      depth--;
      steps.push({ kind: 'close' });
    } else if ((m = /^==+([^=]*)==+$/.exec(s)) || (m = /^ref\s+over\b[^:]*:(.*)$/i.exec(s))) {
      steps.push({ kind: 'note', where: 'over', who: null, text: label(m[1]) });
    } else if ((m = noteAt(s))) {
      let text = m.text;
      if (text === null) [text, k] = blockText(lines, k, END_NOTE);
      const names = m.who ? m.who.split(',').map((n) => who(n.trim(), 0)).filter(Boolean).map(known) : last ? [last[m.where === 'left' ? 0 : 1]] : [];
      if (!names.length || !['left', 'right', 'over'].includes(m.where)) {
        skip(no, unsupported());
        continue;
      }
      steps.push({ kind: 'note', where: m.where === 'over' ? 'over' : `${m.where} of`, who: names, text: label(text) });
    } else if (/^(?:activate|deactivate|destroy)\b/i.test(s)) skip(no, T('Aktivierungen'));
    else if (/^(?:box\b.*|end ?box|newpage\b.*|\.\.\..*|\|\|.*\||create)$/i.test(s)) skip(no, T('Rahmen, Abstände und Seitenwechsel'));
    else {
      const a = who(s, 0);
      let i = a ? space(s, a.i) : 0;
      const arrow = a ? stickyAt(SEQ_ARROW, s, i) : '';
      i = space(s, i + arrow.length);
      const b = arrow ? who(s, i) : null;
      const tail = b ? /^\s*(?:(?:\+\+|--|\*\*|!!)\s*(?:#\w+)?\s*)?(?::(.*))?$/.exec(s.slice(b.i)) : null;
      const body = arrow.replace(/\[[^\]]*\]/, '');
      if (!tail || !/[<>\\/x]/.test(body)) {
        skip(no, unsupported());
        continue;
      }
      const back = body.startsWith('<'), from = known(a), to = known(b);
      last = back ? [to, from] : [from, to];
      if (/^\s*[+\-*!]/.test(s.slice(b.i))) skip(no, T('Aktivierungen'));
      steps.push({ kind: 'msg', from: last[0], to: last[1], dashed: body.includes('--'), cross: body.endsWith('x'), both: false, arrow: true, text: label(tail[1]) });
    }
  }
  if (depth) throw new Error(T('Ein Block wurde nicht mit „end“ abgeschlossen'));
  if (!parts.size) throw new Error(T('Keine Teilnehmer gefunden'));
  // Trenner und Verweise reichen über alle
  const list = [...parts.values()], ends = [list[0].id, list.at(-1).id];
  for (const x of steps) if (x.kind === 'note' && !x.who) x.who = ends;
  return { sequence: { parts: list, steps, auto } };
}

/* ---------------- Klassen ---------------- */

function classes(lines, skip, dir) {
  const g = graph(), info = new Map(), groups = [], notes = new Map();
  if (dir) g.dir = dir;
  let cur = null, last = null, marks = 0;
  const see = (id, title) => {
    if (!info.has(id)) {
      g.add(id);
      info.set(id, { title: title || id, stereo: [], attrs: [], ops: [] });
      for (const x of groups) x.ids.add(id);
    } else if (title) info.get(id).title = title;
    return id;
  };
  const end = (s, i) => {
    const q = quoted(s, i);
    if (q) return { id: q[0], title: label(q[0]), i: q[1] };
    const n = nameAt(s, i);
    return n ? { id: n, i: i + n.length } : null;
  };
  const member = (id, t, no) => {
    // Trennlinien: Attribute und Operationen haben eigene Abschnitte
    if (/^(?:--|\.\.|==|__)/.test(t)) {
      if (/[^\s\-.=_]/.test(t)) skip(no, T('Überschriften im Klassenrumpf'));
      return;
    }
    const text = label(t.replace(/\{(?:static|abstract|classifier|field|method)\}/gi, '')).trim();
    if (text) (text.includes('(') ? info.get(id).ops : info.get(id).attrs).push(text);
  };
  const addNote = (id, text) => {
    for (const x of groups) x.ids.add(id);
    g.add(id, { ...NOTE, label: label(text) });
  };
  for (let k = 0; k < lines.length; k++) {
    const { no, s } = lines[k];
    let m;
    if (cur) {
      if (s === '}') cur = null;
      else member(cur.id, s, no);
      continue;
    }
    if ((m = /^(abstract\s+class|abstract|class|interface|enum|annotation|entity|struct|exception)\s+/i.exec(s))) {
      const first = end(s, m[0].length);
      if (!first) {
        skip(no, unsupported());
        continue;
      }
      let i = first.i, id = first.id, title = first.title || first.id;
      // „Liste<T>“: gehört zum Namen, nicht zur Kennung
      const generic = () => {
        const g2 = s[i] === '<' && s[i + 1] !== '<' ? pair(s, i, '<', '>') : null;
        if (!g2) return;
        title += `<${g2[0]}>`;
        i = g2[1];
      };
      generic();
      i = space(s, i);
      if (/^as\s/i.test(s.slice(i, i + 3))) {
        const second = end(s, space(s, i + 2));
        if (second) {
          if (second.title) title = second.title;
          else id = second.id;
          i = second.i;
          generic();
          i = space(s, i);
        }
      }
      if (info.has(id) && !info.get(id).declared && title === id) title = '';
      see(id, title);
      const c = info.get(id), word = m[1].toLowerCase().split(/\s/)[0];
      c.declared = true;
      if (word !== 'class' && !c.stereo.length) c.stereo.push(`«${word === 'enum' ? 'enumeration' : word}»`);
      const stereo = s.indexOf('<<', i), close = stereo < 0 ? -1 : s.indexOf('>>', stereo);
      if (close > 0) {
        c.stereo.push(`«${s.slice(stereo + 2, close).replace(/\([^()]*\)/g, '').trim()}»`);
        i = Math.max(i, close + 2);
      }
      let rest = s.slice(i).replace(/#[\w:;|./\\-]+/g, ' ').trim();
      const opens = rest.endsWith('{');
      if (opens) rest = rest.slice(0, -1).trim();
      rest = rest.replace(/\{\s*\}$/, '');
      // „extends A implements B, C“
      const words = rest.split(/[\s,]+/).filter(Boolean);
      let how = null, odd = false;
      for (const w of words) {
        if (/^(?:extends|implements)$/i.test(w)) how = w.toLowerCase();
        else if (how && nameAt(w, 0)) g.edges.push(line(see(nameAt(w, 0)), id, { arrowStart: 'triangle', dashed: how === 'implements' }));
        else odd = true;
      }
      if (odd) skip(no, unsupported());
      if (opens) cur = { id, no, s };
      last = id;
    } else if ((m = /^(?:package|namespace|together)\b(.*)\{$/i.exec(s))) {
      if (groups.length >= MAX_DEPTH) throw at(no, T('Blöcke sind zu tief verschachtelt'));
      const x = { title: label((quoted(m[1], space(m[1], 0)) || [m[1].replace(/<<[^>]*>>|#\w+/g, '').trim()])[0]), ids: new Set(), parent: groups.at(-1), no, s };
      g.groups.push(x);
      groups.push(x);
    } else if (s === '}' && groups.length) groups.pop();
    else if ((m = /^note\s+"([^"]*)"\s+as\s+([\p{L}\p{N}_]+)$/iu.exec(s))) {
      const id = `[note]${++marks}`;
      notes.set(m[2], id);
      addNote(id, m[1]);
    } else if ((m = noteAt(s))) {
      let text = m.text;
      if (text === null) [text, k] = blockText(lines, k, END_NOTE);
      const target = m.who ? end(m.who, 0)?.id : last;
      const id = `[note]${++marks}`;
      if (target) g.edges.push(line(see(target), id, { dashed: true }));
      addNote(id, text);
    } else {
      const l = link(s, end);
      const colon = l ? -1 : s.indexOf(':'), one = colon > 0 ? end(s, 0) : null;
      if (l) {
        const a = notes.get(l.a.id) || see(l.a.id, l.a.title), b = notes.get(l.b.id) || see(l.b.id, l.b.title);
        const crow = (h, map) => map[h]?.[0], mult = (h, map) => map[h]?.[1] || '';
        const head = (h) => (h === '^' ? 'triangle' : HEADS[h] || 'none');
        g.edges.push(line(a, b, {
          dashed: l.dashed, thick: l.thick, arrowStart: crow(l.left, LEFT) || head(l.left), arrow: crow(l.right, RIGHT) || head(l.right),
          label: withCounts(l.text.replace(/^<\s|\s[<>]$/g, ''), l.countA || mult(l.left, LEFT), l.countB || mult(l.right, RIGHT)),
        }));
        if (info.has(l.b.id)) last = l.b.id;
      } else if (one && space(s, one.i) === colon) member(see(one.id, one.title), s.slice(colon + 1).trim());
      else skip(no, unsupported());
    }
  }
  const open = cur || groups.at(-1);
  if (open) throw at(open.no, T`Nicht abgeschlossen: „${open.s.slice(0, 40)}“`);
  if (!info.size) throw new Error(T('Keine Klassen gefunden'));
  for (const [id, c] of info) boxed(g.nodes.get(id), 'umlclass', [[...c.stereo, c.title], c.attrs, c.ops], ['#ffffff', '#4262ff']);
  return { graph: g };
}

/* ---------------- Komponenten, Anwendungsfälle, Verteilung ---------------- */

const PARTS = {
  component: { shape: 'component' }, usecase: { shape: 'ellipse' }, actor: { shape: 'actor', size: { w: 120, h: 130 }, style: ['#ffffff', '#1a1a1a'] },
  database: { shape: 'cylinder' }, queue: { shape: 'queue' }, cloud: { shape: 'cloud', size: { w: 220, h: 130 } }, node: { shape: 'umlnode' }, package: { shape: 'package' }, folder: { shape: 'package' },
  artifact: { shape: 'document' }, file: { shape: 'document' }, storage: { shape: 'storeddata' }, hexagon: { shape: 'hexagon' }, interface: { shape: 'ellipse', stereo: '«interface»' },
  frame: { shape: 'rect' }, rectangle: { shape: 'rect' }, card: { shape: 'rect' }, agent: { shape: 'rect' }, stack: { shape: 'rect' }, collections: { shape: 'rect' },
  boundary: { shape: 'rect', stereo: '«boundary»' }, control: { shape: 'rect', stereo: '«control»' }, entity: { shape: 'rect', stereo: '«entity»' },
};
const PART_WORD = new RegExp(`^(${Object.keys(PARTS).join('|')})\\b`, 'i');

function components(lines, skip, dir) {
  const g = graph(), groups = [], boxes = new Map(), alias = new Map();
  if (dir) g.dir = dir;
  let last = null, marks = 0;
  // declared: ausdrücklich vereinbart. Eine bloße Erwähnung ändert Art und Namen nicht mehr.
  const see = (e, declared = false) => {
    const id = alias.get(e.id) || e.id;
    if (boxes.has(id)) return id;
    const fresh = !g.nodes.has(id), p = PARTS[e.kind || 'component'];
    if (fresh || declared) {
      const { stereo, ...look } = p;
      g.add(id, { ...look, label: `${stereo ? stereo + '\n' : ''}${e.text || id}` });
    }
    if (fresh) for (const x of groups) x.ids.add(id);
    return id;
  };
  // Ende einer Verbindung: [Komponente], (Anwendungsfall), :Akteur:, () Schnittstelle, "Name" oder Name
  const end = (s, i) => {
    const c = s[i];
    if (c === '(' && s[i + 1] === ')') {
      const n = quoted(s, space(s, i + 2)) || ((x) => x && [x, space(s, i + 2) + x.length])(nameAt(s, space(s, i + 2)));
      return n ? { id: n[0], text: label(n[0]), kind: 'interface', i: n[1] } : null;
    }
    const p = c === '[' ? pair(s, i, '[', ']') : c === '(' ? pair(s, i, '(', ')') : null;
    if (p) return p[0] ? { id: p[0], text: label(p[0]), kind: c === '[' ? 'component' : 'usecase', i: p[1] } : null;
    if (c === ':') {
      const e = s.indexOf(':', i + 1);
      return e > i + 1 ? { id: s.slice(i + 1, e).trim(), text: label(s.slice(i + 1, e)), kind: 'actor', i: e + 1 } : null;
    }
    const q = quoted(s, i);
    if (q) return { id: q[0], text: label(q[0]), i: q[1] };
    const n = nameAt(s, i);
    return n ? { id: n, i: i + n.length } : null;
  };
  for (let k = 0; k < lines.length; k++) {
    const { no } = lines[k];
    let { s } = lines[k], m;
    if (s === '}') {
      const x = groups.pop();
      if (!x) throw at(no, T('„}“ ohne Anfang'));
      // Leer: ein gewöhnliches Element statt eines Rahmens
      if (!x.ids.size) {
        g.groups.splice(g.groups.indexOf(x), 1);
        boxes.delete(x.id);
        see({ id: x.id, text: x.title, kind: x.kind }, true);
      }
      continue;
    }
    if ((m = /^note\s+"([^"]*)"\s+as\s+([\p{L}\p{N}_]+)$/iu.exec(s))) {
      g.add(m[2], { ...NOTE, label: label(m[1]) });
      continue;
    }
    if ((m = noteAt(s))) {
      let text = m.text;
      if (text === null) [text, k] = blockText(lines, k, END_NOTE);
      const target = m.who ? end(m.who, 0) : last && { id: last };
      const id = `[note]${++marks}`;
      if (target) g.edges.push({ ...line(see(target), id, { dashed: true }), no });
      g.add(id, { ...NOTE, label: label(text) });
      continue;
    }
    const l = PART_WORD.test(s) && !/^\w+\s*[-.<]/.test(s) ? null : link(s, end);
    if (l) {
      const crow = (h) => (h === '<<' ? 'open' : h === '>>' ? 'open' : h === '^' ? 'triangle' : HEADS[h] || 'none');
      g.edges.push({ ...line(see(l.a), see(l.b), { dashed: l.dashed, thick: l.thick, arrowStart: crow(l.left), arrow: crow(l.right), label: withCounts(l.text, l.countA, l.countB) }), no });
      last = alias.get(l.b.id) || l.b.id;
      continue;
    }
    // Vereinbarung: „database "Lager" as L <<x>> #farbe {“
    m = PART_WORD.exec(s);
    const word = m?.[1].toLowerCase();
    let i = m ? space(s, m[0].length) : 0;
    const first = end(s, i);
    if (!first) {
      skip(no, unsupported());
      continue;
    }
    i = space(s, first.i);
    const e = { id: first.id, text: first.text || first.id, kind: word || first.kind };
    if (/^as\s/i.test(s.slice(i, i + 3))) {
      const second = end(s, space(s, i + 2));
      if (second) {
        if (second.text && !first.text) e.text = second.text;
        else {
          alias.set(first.id, second.id);
          e.id = second.id;
        }
        i = space(s, second.i);
      }
    }
    // Mehrzeilige Beschriftung: „component X [ … ]“
    if (word && s[i] === '[' && !s.includes(']', i)) {
      const [text, stop] = blockText(lines, k, /\]$/);
      e.text = label([s.slice(i + 1), text, lines[stop].s.slice(0, -1)].filter((x) => x.trim()).join('\n')) || e.text;
      k = stop;
      s = '';
      i = 0;
    }
    const rest = s.slice(i).replace(/<<[^<>]*>>/g, ' ').replace(/#[\w:;|./\\-]+/g, ' ').trim();
    if ((rest && rest !== '{') || !e.kind) {
      skip(no, unsupported());
      continue;
    }
    if (rest === '{') {
      if (groups.length >= MAX_DEPTH) throw at(no, T('Blöcke sind zu tief verschachtelt'));
      if (g.groups.length >= MAX_NODES) throw new Error(T`Höchstens ${MAX_NODES} Knoten je Diagramm`);
      const x = { id: e.id, title: e.text, kind: e.kind, ids: new Set(), parent: groups.at(-1), no, s };
      boxes.set(e.id, x);
      g.groups.push(x);
      groups.push(x);
    } else last = see(e, true);
  }
  if (groups.length) throw at(groups.at(-1).no, T`Nicht abgeschlossen: „${groups.at(-1).s.slice(0, 40)}“`);
  // Ein Rahmen ist kein Knoten: Verbindungen an ihm lassen sich nicht anordnen
  g.edges = g.edges.filter((e) => {
    if (g.nodes.has(e.from) && g.nodes.has(e.to)) return true;
    skip(e.no, T('Verbindungen an einem Rahmen'));
    return false;
  });
  if (!g.nodes.size) throw new Error(T('Keine Knoten gefunden'));
  return { graph: g };
}

/* ---------------- Zustände ---------------- */

function states(lines, skip, dir) {
  const out = dir ? [`direction ${dir}`] : [], open = [];
  const text = (t) => t.replace(/\\[nlr]/g, '<br>').replace(TAGS, '');
  const end = (s, i) => {
    if (s.startsWith('[*]', i)) return { id: '[*]', i: i + 3 };
    const n = nameAt(s, i);
    return n && !n.includes('::') ? { id: n, i: i + n.length } : null;
  };
  for (let k = 0; k < lines.length; k++) {
    const { no, s } = lines[k];
    let m;
    const l = link(s, end);
    if (l) {
      if (l.left && !l.right) out.push(`${l.b.id} --> ${l.a.id}`);
      else out.push(`${l.a.id} --> ${l.b.id}`);
      if (l.text) out[out.length - 1] += ` : ${l.text.replace(/\n/g, '<br>')}`;
    } else if (s === '}') {
      if (!open.pop()) throw at(no, T('„}“ ohne Anfang'));
      out.push(s);
    } else if ((m = noteAt(s))) {
      let t = m.text;
      if (t === null) [t, k] = blockText(lines, k, END_NOTE);
      const target = end(m.who, 0);
      if (target && target.id !== '[*]') out.push(`note right of ${target.id} : ${text(t).replace(/\n/g, '<br>') || ' '}`);
      else skip(no, unsupported());
    } else if (/^(?:--|\|\|)$/.test(s)) skip(no, T('Grenzen nebenläufiger Bereiche (der Inhalt bleibt)'));
    else if ((m = /^state\s+/i.exec(s))) {
      const q = quoted(s, m[0].length);
      let i = q ? space(s, q[1]) : m[0].length, title = q ? q[0] : '';
      if (q && /^as\s/i.test(s.slice(i, i + 3))) i = space(s, i + 2);
      let id = nameAt(s, i);
      i = space(s, i + id.length);
      if (id && !q && /^as\s+"/i.test(s.slice(i, i + 40))) {
        const q2 = quoted(s, s.indexOf('"', i));
        if (q2) [title, i] = [q2[0], space(s, q2[1])];
      }
      if (!id && q) id = q[0].replace(/[^\p{L}\p{N}_]+/gu, '_');
      const kind = /^<<(choice|fork|join|end|start)>>/i.exec(s.slice(i));
      if (kind) i = space(s, i + kind[0].length);
      const rest = s.slice(i).replace(/<<[^<>]*>>|#[\w:;|./\\-]+/g, ' ').trim();
      const colon = /^:\s*(.*)$/.exec(rest);
      if (!id || id.includes('::') || (rest && rest !== '{' && !colon)) {
        skip(no, unsupported());
        continue;
      }
      if (rest === '{') {
        if (open.length >= MAX_DEPTH) throw at(no, T('Blöcke sind zu tief verschachtelt'));
        open.push({ no, s });
      }
      const word = kind?.[1].toLowerCase();
      if (word === 'end' || word === 'start') skip(no, T('Eigene Anfangs- und Endzustände (als gewöhnlicher Zustand gezeichnet)'));
      out.push(`state ${title ? `"${text(title)}" as ` : ''}${id}${rest === '{' ? ' {' : ['choice', 'fork', 'join'].includes(word) ? ` <<${word}>>` : ''}`);
      if (colon?.[1]) out.push(`${id} : ${text(colon[1])}`);
    } else {
      const one = end(s, 0), i = one && one.id !== '[*]' ? space(s, one.i) : -1;
      if (i > 0 && s[i] === ':' && s.slice(i + 1).trim()) out.push(`${one.id} : ${text(s.slice(i + 1).trim())}`);
      else skip(no, unsupported());
    }
  }
  if (open.length) throw at(open.at(-1).no, T`Nicht abgeschlossen: „${open.at(-1).s.slice(0, 40)}“`);
  return { graph: readState(out) };
}

/* ---------------- Aktivitäten ---------------- */

function activities(lines, skip) {
  const g = graph(), stack = [], groups = [];
  let marks = 0, last = null;
  // Offene Enden, je Ausgang und Beschriftung nur einmal: Verschachtelte Verzweigungen verdoppelten sie sonst jedes Mal
  let ends = new Map();
  // no: Zeile, falls ein Zweig hier beginnt. Endet er ohne nächsten Schritt, wird sie genannt.
  let work = 0;
  const put = (map, from, text = '', no = 0) => {
    if (++work > MAX_OPEN) throw new Error(T('Der Ablauf hat zu viele offene Zweige'));
    if (map.size >= MAX_EDGES) throw new Error(T`Höchstens ${MAX_EDGES} Verbindungen je Diagramm`);
    map.set(`${from}\n${text}`, { from, label: text, no });
  };
  const only = (from, text, no) => {
    const m = new Map();
    put(m, from, text, no);
    return m;
  };
  const join = (into, more) => {
    for (const e of more.values()) put(into, e.from, e.label, e.no);
  };
  // Pfeiltext wird gesammelt und erst angehängt, wenn die offenen Enden gebraucht werden: Viele Zeilen davon kosten sonst je Zeile alle Enden
  let arrows = '', arrowNo = 0;
  const settle = () => {
    if (!arrows) return;
    const next = new Map();
    for (const e of ends.values()) put(next, e.from, [e.label, arrows].filter(Boolean).join('\n').slice(0, MAX_LINE), e.no || arrowNo);
    ends = next;
    arrows = '';
  };
  const drop = () => {
    for (const e of ends.values()) if (e.no) skip(e.no, T('Zweige ohne nächsten Schritt'));
    ends = new Map();
  };
  const connect = (id) => {
    for (const e of ends.values()) g.edges.push(line(e.from, id, { arrow: 'arrow', label: e.label }));
    if (g.edges.length > MAX_EDGES) throw new Error(T`Höchstens ${MAX_EDGES} Verbindungen je Diagramm`);
  };
  const node = (props) => {
    const id = `n${++marks}`;
    g.add(id, props);
    for (const x of groups) x.ids.add(id);
    for (let i = stack.length - 1; i >= 0; i--) if (stack[i].kind === 'repeat') stack[i].first ||= id;
    connect(id);
    ends = only(id);
    return (last = id);
  };
  const bar = () => node({ label: '', shape: 'forkbar', size: { w: 200, h: 10 }, style: ['#1a1a1a', '#1a1a1a'] });
  const choice = (text) => node({ label: label(text), shape: 'diamond' });
  const top = (no, kind) => {
    const f = stack.at(-1);
    if (f?.kind !== kind) throw at(no, T('Ende oder Zweig ohne passenden Anfang'));
    return f;
  };
  const push = (no, s, f) => {
    if (stack.length >= MAX_DEPTH) throw at(no, T('Blöcke sind zu tief verschachtelt'));
    stack.push({ no, s, ...f });
  };
  // „wort (Bedingung) then (ja)“ → [Bedingung, ja, Rest]
  const asked = (s, i) => {
    const cond = pair(s, space(s, i), '(', ')');
    if (!cond) return null;
    let k = space(s, cond[1]);
    const word = nameAt(s, k);
    if (/^(?:then|is|equals)$/i.test(word)) k = space(s, k + word.length);
    const yes = pair(s, k, '(', ')');
    return [cond[0], yes ? label(yes[0]) : '', s.slice(yes ? yes[1] : k).trim()];
  };
  for (let k = 0; k < lines.length; k++) {
    const { no, s } = lines[k];
    let m;
    if (!s.startsWith('->')) settle();
    if (/^start$/i.test(s)) node({ label: '', shape: 'initial', size: { w: 36, h: 36 }, style: ['#1a1a1a', '#1a1a1a'] });
    else if (/^(?:stop|end)$/i.test(s)) {
      node({ label: '', shape: 'final', size: { w: 40, h: 40 }, style: ['#ffffff', '#1a1a1a'] });
      ends = new Map();
    } else if (/^(?:kill|detach)$/i.test(s)) drop();
    else if (s[0] === ':' || /^#\w+:/.test(s)) {
      let text = s.slice(s.indexOf(':') + 1);
      // Ältere Schreibweise: Die letzte Klammer bestimmt die Form. Sie beendet den Schritt ebenfalls.
      if (!/[;|<>/\]}]$/.test(text)) {
        const [more, stop] = blockText(lines, k, /;$/);
        text = [text, more, lines[stop].s].filter(Boolean).join('\n');
        k = stop;
      }
      node({ label: label(text.replace(/[;|]$/, '')), shape: 'roundrect' });
    } else if ((m = /^(?:\([^()]*\)\s*)?else ?if\b/i.exec(s))) {
      const f = top(no, 'if'), a = asked(s, m[0].length), no2 = pair(s, 0, '(', ')');
      if (!a) throw at(no, T('Bedingung in Klammern erwartet'));
      if (f.other) throw at(no, T('Ende oder Zweig ohne passenden Anfang'));
      join(f.ends, ends);
      ends = only(f.from, no2 ? label(no2[0]) : '');
      f.from = choice(a[0]);
      ends = only(f.from, a[1], no);
    } else if ((m = /^if\b/i.exec(s))) {
      const a = asked(s, m[0].length);
      if (!a) throw at(no, T('Bedingung in Klammern erwartet'));
      push(no, s, { kind: 'if', ends: new Map() });
      const f = stack.at(-1);
      f.from = choice(a[0]);
      ends = only(f.from, a[1], no);
    } else if (/^else\b/i.test(s)) {
      const f = top(no, 'if'), text = pair(s, space(s, 4), '(', ')');
      if (f.other) throw at(no, T('Ende oder Zweig ohne passenden Anfang'));
      f.other = true;
      join(f.ends, ends);
      ends = only(f.from, text ? label(text[0]) : '', no);
    } else if (/^end ?if$/i.test(s)) {
      const f = top(no, 'if');
      stack.pop();
      join(f.ends, ends);
      if (!f.other) put(f.ends, f.from, '', f.no);
      ends = f.ends;
    } else if ((m = /^switch\b/i.exec(s))) {
      const cond = pair(s, space(s, m[0].length), '(', ')');
      if (!cond) throw at(no, T('Bedingung in Klammern erwartet'));
      push(no, s, { kind: 'switch', ends: new Map() });
      stack.at(-1).from = choice(cond[0]);
      ends = new Map();
    } else if ((m = /^case\b/i.exec(s))) {
      const f = top(no, 'switch'), text = pair(s, space(s, m[0].length), '(', ')');
      join(f.ends, ends);
      ends = only(f.from, text ? label(text[0]) : '', no);
    } else if (/^end ?switch$/i.test(s)) {
      const f = top(no, 'switch');
      stack.pop();
      join(f.ends, ends);
      ends = f.ends;
    } else if ((m = /^while\b/i.exec(s))) {
      const a = asked(s, m[0].length);
      if (!a) throw at(no, T('Bedingung in Klammern erwartet'));
      push(no, s, { kind: 'while' });
      stack.at(-1).from = choice(a[0]);
      ends = only(stack.at(-1).from, a[1], no);
    } else if ((m = /^end ?while\b/i.exec(s))) {
      const f = top(no, 'while'), text = pair(s, space(s, m[0].length), '(', ')');
      stack.pop();
      connect(f.from);
      ends = only(f.from, text ? label(text[0]) : '', no);
    } else if ((m = /^repeat ?while\b/i.exec(s))) {
      const f = top(no, 'repeat'), a = asked(s, m[0].length);
      if (!a) throw at(no, T('Bedingung in Klammern erwartet'));
      if (!f.first) throw at(no, T('Die Schleife hat keinen Inhalt'));
      stack.pop();
      const id = choice(a[0]), not = /^not\s*/i.exec(a[2]), out = not ? pair(a[2], not[0].length, '(', ')') : null;
      g.edges.push(line(id, f.first, { arrow: 'arrow', label: a[1] }));
      ends = only(id, out ? label(out[0]) : '', no);
    } else if ((m = /^repeat\b\s*(?::(.*);)?$/i.exec(s))) {
      push(no, s, { kind: 'repeat', first: null });
      if (m[1]) node({ label: label(m[1]), shape: 'roundrect' });
    } else if (/^fork$/i.test(s)) {
      const from = bar();
      push(no, s, { kind: 'fork', from, ends: new Map() });
    } else if (/^fork again$/i.test(s)) {
      const f = top(no, 'fork');
      join(f.ends, ends);
      ends = only(f.from, '', no);
    } else if (/^end ?(?:fork|merge)\b/i.test(s)) {
      const f = top(no, 'fork');
      stack.pop();
      join(f.ends, ends);
      ends = f.ends;
      if (!/merge/i.test(s) && ends.size) bar();
      if (/\{/.test(s)) skip(no, unsupported());
    } else if (/^split$/i.test(s)) push(no, s, { kind: 'split', start: ends, ends: new Map() });
    else if (/^split again$/i.test(s)) {
      const f = top(no, 'split');
      join(f.ends, ends);
      ends = f.start;
    } else if (/^end ?split$/i.test(s)) {
      const f = top(no, 'split');
      stack.pop();
      join(f.ends, ends);
      ends = f.ends;
    } else if ((m = /^(?:partition|group|package|rectangle|card)\b(.*)$/i.exec(s))) {
      if (groups.length >= MAX_DEPTH) throw at(no, T('Blöcke sind zu tief verschachtelt'));
      if (g.groups.length >= MAX_NODES) throw new Error(T`Höchstens ${MAX_NODES} Knoten je Diagramm`);
      const t = m[1].replace(/\{$/, '').replace(/#\w+/g, '').trim();
      const x = { title: label((quoted(t, 0) || [t])[0]), ids: new Set(), parent: groups.at(-1), no, s };
      g.groups.push(x);
      groups.push(x);
    } else if (s === '}' || /^end ?group$/i.test(s)) {
      if (!groups.pop()) throw at(no, T('„}“ ohne Anfang'));
    } else if ((m = /^->(.*);$/.exec(s))) {
      const text = label(m[1]);
      if (!ends.size) skip(no, T('Pfeiltext ohne Pfeil'));
      else if (text && arrows.length < MAX_LINE) {
        arrows += (arrows && '\n') + text;
        arrowNo = no;
      }
    } else if ((m = noteAt(s))) {
      let text = m.text;
      if (text === null) [text, k] = blockText(lines, k, END_NOTE);
      const id = `[note]${++marks}`;
      g.add(id, { ...NOTE, label: label(text) });
      if (last) g.edges.push(line(last, id, { dashed: true }));
    } else if (/^\|.*\|$/.test(s)) skip(no, T('Schwimmbahnen (der Inhalt bleibt)'));
    else skip(no, unsupported());
  }
  settle();
  const open = stack.at(-1) || groups.at(-1);
  if (!open) drop();
  if (open) throw at(open.no, T`Nicht abgeschlossen: „${open.s.slice(0, 40)}“`);
  if (!g.nodes.size) throw new Error(T('Keine Knoten gefunden'));
  return { graph: g };
}

/* ---------------- Einstieg ---------------- */

export const isPlantUml = (text) => /^@start[a-z]/i.test(text);

/** { graph } oder { sequence }, dazu notes: Übersprungenes als [{ text, lines: [Nummern], more }] */
export function parsePlantUml(text) {
  const notes = new Map();
  const skip = (no, reason) => {
    if (!notes.has(reason)) notes.set(reason, { text: reason, lines: [], more: 0 });
    const n = notes.get(reason);
    if (n.lines.includes(no)) return;
    if (n.lines.length < MAX_NOTES) n.lines.push(no);
    else n.more++;
  };
  const { lines, dir } = prepare(text, skip);
  if (!lines.length) throw new Error(T('Zwischen @startuml und @enduml steht kein Diagramm'));
  const kind = kindOf(lines);
  const read = { sequence, class: classes, component: components, state: states, activity: activities }[kind];
  return { kind, ...read(lines, skip, dir), notes: [...notes.values()] };
}
