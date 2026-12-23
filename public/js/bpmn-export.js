// Export als BPMN 2.0 (.bpmn): Ablauf und Lage der BPMN-Formen, Pools, Lanes und Verbinder als XML samt Diagrammteil (BPMNDI).
// Aufbau und Reihenfolge der Elemente folgen den Schemadateien der OMG (BPMN20.xsd, Semantic.xsd, BPMNDI.xsd, Namensräume 20100524).
// Reine Berechnung: Was hinausdarf, entscheidet exportable in ui.js. Was BPMN nicht kennt, steht mit Anzahl in „notes“.
import { T } from './i18n.js';
import { connectorGeom, headType, labelBelow, rotOf, shapeTextBox } from './render.js';
import { x } from './pptx-export.js';

const MAX_SHAPES = 5000, MAX_LINES = 10000; // darüber hielte die Zuordnung zu Pools und Lanes den Browser auf
const MAX_DEPTH = 8; // Lanes in Lanes

// Zeilenumbrüche überstehen in einem Attribut nur als Verweis
const attr = (s) => x(s).replace(/\r\n?|\n/g, '&#10;').replace(/\t/g, '&#9;');
const num = (v) => String(Math.round((Number.isFinite(v) ? v : 0) * 100) / 100);
const tag = (name, attrs = {}, kids = []) => {
  const a = Object.entries(attrs).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => ` ${k}="${attr(v)}"`).join('');
  return kids.length ? [`<${name}${a}>`, ...kids.flat().map((l) => '  ' + l), `</${name}>`] : [`<${name}${a}/>`];
};
const leaf = (name, text) => `<${name}>${x(text)}</${name}>`;

// Auslöser, die es an der jeweiligen Stelle gibt. Ein Start durch Fehler oder ein Ende durch Zeit kennt BPMN im einfachen Prozess nicht,
// Abbruch nur in Transaktionen: Solche Ereignisse kommen ohne Auslöser.
const TRIGGER = { msg: 'message', timer: 'timer', error: 'error', signal: 'signal' };
const START = new Set(['msg', 'timer', 'signal']), END = new Set(['msg', 'error', 'signal']), CATCH = new Set(['msg', 'timer', 'signal']);
const EVENTS = { event: ['start'], eventinter: ['inter'], eventend: ['end'] };
for (const [prefix, cls] of [['event', 'start'], ['inter', 'inter'], ['end', 'end']]) for (const t of ['msg', 'timer', 'error', 'signal', 'cancel']) EVENTS[prefix + t] = [cls, t];
const ACTIVITIES = { roundrect: 'task', taskuser: 'userTask', taskservice: 'serviceTask', taskscript: 'scriptTask', tasksend: 'sendTask', taskreceive: 'receiveTask', taskmanual: 'manualTask', bpmnsub: 'subProcess' };
const GATEWAYS = { gatewayx: 'exclusiveGateway', gatewayplus: 'parallelGateway', gatewayo: 'inclusiveGateway', gatewayevent: 'eventBasedGateway', gatewaycomplex: 'complexGateway' };
const DATA = { dataobject: 'dataObjectReference', datastore: 'dataStoreReference' };
const NOTES = new Set(['annotleft', 'annotright']);

const has = (o, k) => Object.hasOwn(o, k);
function kindOf(el) {
  const s = el.type === 'shape' ? el.shape || 'rect' : '';
  if (has(EVENTS, s)) return 'event';
  if (has(ACTIVITIES, s)) return 'activity';
  if (has(GATEWAYS, s)) return 'gateway';
  if (has(DATA, s)) return 'data';
  return NOTES.has(s) ? 'note' : s === 'pool' || s === 'lane' ? s : null;
}

const cx = (e) => e.x + e.w / 2, cy = (e) => e.y + e.h / 2, area = (e) => e.w * e.h;
const inside = (e, box) => cx(e) >= box.x && cx(e) <= box.x + box.w && cy(e) >= box.y && cy(e) <= box.y + box.h;
// Mitte des Ereignisses nahe am Rand der Aktivität
function onEdge(e, box) {
  const r = Math.min(e.w, e.h) / 2, dx = Math.min(cx(e) - box.x, box.x + box.w - cx(e)), dy = Math.min(cy(e) - box.y, box.y + box.h - cy(e)), d = Math.min(dx, dy);
  return d >= -r / 2 && d <= r / 2;
}

/**
 * els: Elemente des Ausschnitts. name: Name des Prozesses.
 * Liefert { xml, count, notes: [{ text, n }] }; count zählt Formen, Pools, Lanes und Verbindungen in der Datei.
 */
export function buildBpmn(els, name = '') {
  const notes = new Map();
  const note = (text) => notes.set(text, (notes.get(text) || 0) + 1);
  const shapes = [], lines = [];
  for (const el of els) {
    if (el.type === 'connector') lines.push(el);
    else if (kindOf(el)) shapes.push({ el, id: '', kind: kindOf(el), x: el.x, y: el.y, w: Math.max(1, el.w), h: Math.max(1, el.h) });
    else if (el.type !== 'frame' && el.type !== 'comment') note(T('Elemente, die keine BPMN-Formen sind'));
  }
  if (shapes.length > MAX_SHAPES || lines.length > MAX_LINES) throw new Error(T('Zu viele Elemente für eine BPMN-Datei. Exportiere einen Frame oder eine Auswahl.'));

  /* ---- Pools, Lanes und was darin liegt ---- */
  const of = (...kinds) => shapes.filter((s) => kinds.includes(s.kind));
  const bySize = (list) => list.sort((a, b) => area(b) - area(a));
  const pools = bySize(of('pool')), lanes = bySize(of('lane'));
  // Das kleinste umgebende Feld: list ist nach Fläche sortiert, darum gilt das letzte, das passt
  const holder = (s, list, end = list.length) => {
    for (let i = end - 1; i >= 0; i--) if (list[i] !== s && inside(s, list[i])) return list[i];
    return null;
  };
  let nodes = of('event', 'activity', 'gateway', 'data', 'note');
  // Eine abgerundete Form um andere Formen herum ist ein Rahmen, keine Aufgabe
  const frames = new Set(nodes.filter((s) => s.el.shape === 'roundrect' && nodes.some((o) => o !== s && area(o) < area(s) && inside(o, s) && !(o.kind === 'event' && onEdge(o, s)))));
  for (let i = frames.size; i > 0; i--) note(T('Abgerundete Rechtecke, die andere Formen umschließen'));
  nodes = nodes.filter((s) => !frames.has(s));

  const processes = [];
  // all: jede Lane, nach Fläche sortiert. lanes: nur die obersten
  const outside = { nodes: [], lanes: [], all: [], pool: null };
  for (const p of pools) processes.push(p.process = { nodes: [], lanes: [], all: [], pool: p });
  lanes.forEach((l, i) => {
    l.pool = holder(l, pools);
    l.process = (l.pool || { process: outside }).process;
    l.kids = [];
    l.process.all.push(l);
    l.refs = [];
    // Nur größere Lanes desselben Pools kommen als Eltern infrage, Kreise sind damit ausgeschlossen
    l.parent = null;
    for (let k = i - 1; k >= 0 && !l.parent; k--) if (lanes[k].pool === l.pool && inside(l, lanes[k]) && area(lanes[k]) > area(l)) l.parent = lanes[k];
    if (l.parent && l.parent.depth >= MAX_DEPTH) {
      l.parent = l.parent.parent;
      note(T('Zu tief verschachtelte Lanes (eine Ebene höher eingeordnet)'));
    }
    l.depth = l.parent ? l.parent.depth + 1 : 1;
    (l.parent ? l.parent.kids : l.process.lanes).push(l);
  });
  const activities = nodes.filter((s) => s.kind === 'activity');
  for (const s of nodes) {
    if (s.kind === 'event') {
      const [cls, type] = EVENTS[s.el.shape];
      const host = cls === 'inter' && has(TRIGGER, type || '') ? activities.find((a) => onEdge(s, a)) : null;
      const valid = cls === 'start' ? START.has(type) : cls === 'end' ? END.has(type) : host ? true : CATCH.has(type);
      if (type && !valid) note(T('Ereignisse, deren Auslöser BPMN dort nicht kennt (ohne Auslöser ausgegeben)'));
      s.trigger = type && valid ? TRIGGER[type] : null;
      s.host = host || null;
      // Ohne Auslöser ist ein Zwischenereignis nach der Norm ein auslösendes
      s.tag = { start: 'startEvent', end: 'endEvent', inter: host ? 'boundaryEvent' : s.trigger ? 'intermediateCatchEvent' : 'intermediateThrowEvent' }[cls];
    } else if (s.kind === 'activity') s.tag = ACTIVITIES[s.el.shape];
    else if (s.kind === 'gateway') s.tag = GATEWAYS[s.el.shape];
    else s.tag = s.kind === 'data' ? DATA[s.el.shape] : 'textAnnotation';
  }
  for (const s of nodes) {
    const at = s.host || s;
    s.process = (holder(at, pools) || { process: outside }).process;
    // Anmerkungen neben allen Pools gehören zum Diagramm, sie brauchen keinen eigenen Prozess
    if (s.kind === 'note' && s.process === outside && pools.length) s.process = null;
    else s.process.nodes.push(s);
    s.in = [];
    s.out = [];
    s.data = [];
    if (s.kind === 'note' || s.kind === 'data') continue;
    // Nur in der innersten Lane: Die umgebenden ergeben sich aus der Verschachtelung
    holder(at, s.process.all)?.refs.push(s);
  }
  if (outside.nodes.length || outside.lanes.length || !pools.length) processes.push(outside);

  /* ---- Kennungen: fortlaufend, die des Boards bleiben draußen ---- */
  const known = new Map();
  let n = 0;
  for (const s of [...pools, ...lanes, ...nodes]) {
    s.id = `${s.kind === 'pool' ? 'Participant' : s.kind === 'lane' ? 'Lane' : s.kind === 'activity' ? 'Activity' : s.kind === 'event' ? 'Event' : s.kind === 'gateway' ? 'Gateway' : s.kind === 'data' ? 'Data' : 'Note'}_${++n}`;
    known.set(s.el.id, s);
    if (s.el.link || s.el.linkTo || s.el.runs?.some?.((r) => r.l)) note(T('Links an Formen'));
    if (rotOf(s.el)) note(T('Gedrehte Formen (ohne Drehung ausgegeben)'));
  }
  processes.forEach((p, i) => {
    p.id = `Process_${i + 1}`;
    p.artifacts = [];
    p.flows = [];
  });

  /* ---- Verbindungen ---- */
  const messages = [], loose = [], edges = [];
  const get = (id) => known.get(id)?.el;
  const flowNode = (s) => s.kind === 'event' || s.kind === 'activity' || s.kind === 'gateway';
  const sends = (s) => s.kind === 'pool' || s.kind === 'activity' || s.tag === 'endEvent' || s.tag === 'intermediateThrowEvent';
  const takes = (s) => s.kind === 'pool' || s.kind === 'activity' || ['startEvent', 'intermediateCatchEvent', 'boundaryEvent'].includes(s.tag);
  const wrong = T('Verbindungen, die BPMN zwischen diesen Formen nicht erlaubt');
  lines.forEach((line, i) => {
    let from = known.get(line.from?.id), to = known.get(line.to?.id);
    if (!from || !to) return note(T('Linien, die nicht an zwei BPMN-Formen hängen'));
    const start = headType(line.arrowStart, 'none') !== 'none', end = headType(line.arrowEnd, 'arrow') !== 'none';
    const g = connectorGeom(line, get);
    let points = g && (line.routing === 'straight' || line.routing === 'elbow' ? g.poly : g.keys);
    if (start && !end) {
      [from, to] = [to, from];
      points = points && [...points].reverse();
    }
    const id = `Flow_${i + 1}`, label = String(line.label || '');
    const put = (name, list, attrs) => {
      list.push(tag(name, { id, ...attrs }));
      edges.push({ id, points: points || [{ x: cx(from), y: cy(from) }, { x: cx(to), y: cy(to) }], label: attrs.name && g ? g.mid : null });
    };
    if (from.kind === 'note' || to.kind === 'note') {
      if (from.kind === 'lane' || to.kind === 'lane') return note(wrong);
      if (label) note(T('Beschriftungen an Linien zu Anmerkungen und Daten'));
      const home = from.process === to.process && from.kind !== 'pool' && to.kind !== 'pool' ? from.process : null;
      return put('association', home ? home.artifacts : loose, { sourceRef: from.id, targetRef: to.id });
    }
    if (from.kind === 'data' || to.kind === 'data') {
      const data = from.kind === 'data' ? from : to, other = data === from ? to : from;
      const input = data === from;
      // Aufgaben lesen und schreiben Daten, eintretende Ereignisse liefern sie nur, auslösende nehmen sie nur
      const fits = other.kind === 'activity' || (other.kind === 'event' && (input ? ['endEvent', 'intermediateThrowEvent'] : ['startEvent', 'intermediateCatchEvent', 'boundaryEvent']).includes(other.tag));
      if (!fits || other.process !== data.process) return note(wrong);
      if (label) note(T('Beschriftungen an Linien zu Anmerkungen und Daten'));
      if (start && end) note(T('Linien mit Pfeilen an beiden Enden (nur eine Richtung ausgegeben)'));
      other.data.push({ id, input, ref: data.id });
      edges.push({ id, points: points || [{ x: cx(from), y: cy(from) }, { x: cx(to), y: cy(to) }], label: null });
      return undefined;
    }
    if (from.kind === 'lane' || to.kind === 'lane') return note(wrong);
    if (flowNode(from) && flowNode(to) && from.process === to.process) {
      if (from.tag === 'endEvent' || to.tag === 'startEvent' || to.tag === 'boundaryEvent') return note(wrong);
      from.out.push(id);
      to.in.push(id);
      put('sequenceFlow', from.process.flows, { name: label, sourceRef: from.id, targetRef: to.id });
    } else {
      // Nachrichten laufen nur zwischen verschiedenen Pools
      if (from.process === to.process || !sends(from) || !takes(to)) return note(wrong);
      put('messageFlow', messages, { name: label, sourceRef: from.id, targetRef: to.id });
    }
    if (start && end) note(T('Linien mit Pfeilen an beiden Enden (nur eine Richtung ausgegeben)'));
    return undefined;
  });

  /* ---- Prozesse ---- */
  const nodeXml = (s) => {
    const text = String(s.el.text || '');
    if (s.kind === 'note') return tag('textAnnotation', { id: s.id }, text ? [leaf('text', text)] : []);
    if (s.tag === 'dataObjectReference') return [...tag('dataObject', { id: `${s.id}_object` }), ...tag(s.tag, { id: s.id, name: text, dataObjectRef: `${s.id}_object` })];
    if (s.kind === 'data') return tag(s.tag, { id: s.id, name: text });
    const kids = [...s.in.map((f) => leaf('incoming', f)), ...s.out.map((f) => leaf('outgoing', f))];
    // Das Schema verlangt für eingehende Daten ein Ziel innerhalb der Aufgabe
    const inputs = s.data.filter((d) => d.input), outputs = s.data.filter((d) => !d.input);
    if (inputs.length) kids.push(...tag('property', { id: `${s.id}_input`, name: 'input' }));
    for (const d of inputs) kids.push(...tag('dataInputAssociation', { id: d.id }, [leaf('sourceRef', d.ref), leaf('targetRef', `${s.id}_input`)]));
    for (const d of outputs) kids.push(...tag('dataOutputAssociation', { id: d.id }, [leaf('targetRef', d.ref)]));
    if (s.trigger) kids.push(...tag(`${s.trigger}EventDefinition`, { id: `${s.id}_trigger` }));
    return tag(s.tag, { id: s.id, name: text, attachedToRef: s.host?.id }, kids);
  };
  let sets = 0;
  const laneSet = (list, name) => tag(name, { id: `LaneSet_${++sets}` }, list.slice().sort((a, b) => a.y - b.y || a.x - b.x).map((l) =>
    tag('lane', { id: l.id, name: String(l.el.text || '') }, [...l.refs.map((s) => leaf('flowNodeRef', s.id)), ...(l.kids.length ? laneSet(l.kids, 'childLaneSet') : [])])));
  const filled = (p) => p.nodes.length || p.lanes.length;
  const roots = [];
  const title = String(name || '').trim();
  if (pools.length) {
    roots.push(tag('collaboration', { id: 'Collaboration_1', name: title }, [
      ...pools.map((p) => tag('participant', { id: p.id, name: String(p.el.text || ''), processRef: filled(p.process) ? p.process.id : undefined })),
      // Was neben den Pools liegt, ist nach der Norm ein Teilnehmer ohne gezeichneten Rahmen
      ...(filled(outside) ? [tag('participant', { id: 'Participant_outside', name: title, processRef: outside.id })] : []),
      ...messages, ...nodes.filter((s) => !s.process).map(nodeXml), ...loose,
    ]));
  }
  for (const p of processes) {
    if (pools.length && !filled(p)) continue;
    roots.push(tag('process', { id: p.id, name: p.pool ? String(p.pool.el.text || '') : title, isExecutable: 'false' }, [
      ...(p.lanes.length ? [laneSet(p.lanes, 'laneSet')] : []),
      ...p.nodes.filter((s) => s.kind !== 'note').map(nodeXml), ...p.flows,
      ...p.nodes.filter((s) => s.kind === 'note').map(nodeXml), ...p.artifacts,
      ...(pools.length ? [] : loose),
    ]));
  }

  /* ---- Diagrammteil ---- */
  const drawn = [...pools, ...lanes, ...nodes];
  // Manche Programme schneiden bei negativen Koordinaten ab: Das Diagramm beginnt darum oben links mit etwas Rand
  let ox = Infinity, oy = Infinity;
  for (const p of [...drawn, ...edges.flatMap((e) => e.points)]) {
    if (p.x < ox) ox = p.x;
    if (p.y < oy) oy = p.y;
  }
  const at = (p) => ({ x: num(p.x - ox + 80), y: num(p.y - oy + 80) });
  const bounds = (b) => tag('dc:Bounds', { ...at(b), width: num(b.w), height: num(b.h) });
  const label = (b) => tag('bpmndi:BPMNLabel', {}, [bounds(b)]);
  const plane = tag('bpmndi:BPMNPlane', { id: 'Plane_1', bpmnElement: pools.length ? 'Collaboration_1' : processes[0].id }, [
    ...drawn.map((s) => tag('bpmndi:BPMNShape', {
      id: `${s.id}_di`, bpmnElement: s.id, isHorizontal: s.kind === 'pool' || s.kind === 'lane' ? 'true' : undefined,
      isExpanded: s.tag === 'subProcess' ? 'false' : undefined, isMarkerVisible: s.tag === 'exclusiveGateway' ? 'true' : undefined,
    }, [bounds(s), ...(s.el.text && labelBelow(s.el.shape) ? [label({ ...shapeTextBox(s.el.shape, s.x, s.y, s.w, s.h), h: 28 })] : [])])),
    ...edges.map((e) => tag('bpmndi:BPMNEdge', { id: `${e.id}_di`, bpmnElement: e.id }, [
      ...e.points.map((p) => tag('di:waypoint', at(p))), ...(e.label ? [label({ x: e.label.x - 40, y: e.label.y - 10, w: 80, h: 20 })] : []),
    ])),
  ]);
  const xml = ['<?xml version="1.0" encoding="UTF-8"?>', ...tag('definitions', {
    xmlns: 'http://www.omg.org/spec/BPMN/20100524/MODEL', 'xmlns:bpmndi': 'http://www.omg.org/spec/BPMN/20100524/DI',
    'xmlns:dc': 'http://www.omg.org/spec/DD/20100524/DC', 'xmlns:di': 'http://www.omg.org/spec/DD/20100524/DI',
    id: 'Definitions_1', targetNamespace: 'urn:vibeboard:bpmn', exporter: 'vibeboard',
  }, [...roots, tag('bpmndi:BPMNDiagram', { id: 'Diagram_1' }, [plane])]), ''].join('\n');
  return { xml, count: drawn.length + edges.length, notes: [...notes].map(([text, count]) => ({ text, n: count })) };
}
