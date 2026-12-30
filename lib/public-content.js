'use strict';
// Was ein Board Menschen zeigt, die keinen Zugriff darauf haben: Einbettungen (nur ansehen) und Kopien über Vorlagenlinks (bearbeiten).
// Positivlisten je Elementart. Ein neues Feld geht erst hinaus, wenn es hier steht; bis dahin meldet es npm run test:ops.
const TableOps = require('../public/js/table-ops.js');
const { CARD_VALUE_RE, cardFileKeys } = require('./sanitize');
const docBody = require('./doc-body');

const BOX = ['x', 'y', 'w', 'h', 'z', 'rotation'];
const TEXT = ['text', 'runs', 'font', 'fontSize', 'bold', 'italic', 'underline', 'strike', 'align', 'valign', 'textColor'];
const LINE = ['stroke', 'strokeWidth', 'dash'];

// Zum Ansehen
const SHOWN = {
  sticky: [...BOX, ...TEXT, 'link', 'opacity', 'fill', 'tags', 'shape', 'stack', 'back', 'flipped'],
  text: [...BOX, ...TEXT, 'link', 'opacity', 'color', 'fill', 'level'],
  shape: [...BOX, ...TEXT, ...LINE, 'link', 'opacity', 'shape', 'fill', 'radius', 'tags'],
  frame: [...BOX, 'link', 'title', 'fill', 'stroke', 'lanes', 'kind'],
  card: [...BOX, 'link', 'title', 'description', 'color', 'font', 'status', 'priority', 'key', 'start', 'due', 'points', 'tags'],
  code: [...BOX, 'link', 'text', 'lang', 'theme', 'fontSize', 'title', 'lineNumbers'],
  table: [...BOX, 'rows', 'cols', 'cells', 'styles', 'colDefs', 'colW', 'rowH', 'header', 'headerFill', 'fill', 'stroke', 'textColor', 'fontSize'],
  emoji: [...BOX, 'link', 'opacity', 'char'], // ohne Zustände: Schalten lässt er sich beim Ansehen nicht
  image: [...BOX, 'link', 'opacity', 'src', 'alt', 'crop', 'borderColor', 'borderWidth', 'borderOpacity', 'radius', 'mask'], // ohne origW: Das braucht nur das Bearbeiten
  link: [...BOX, 'url', 'title', 'description', 'name', 'src'],
  connector: ['z', ...LINE, 'from', 'to', 'waypoints', 'label', 'labelPos', 'routing', 'arrowStart', 'arrowEnd', 'fontSize', 'color', 'textColor', 'mind'],
  pen: [...BOX, 'points', 'stroke', 'strokeWidth', 'opacity'],
  file: [...BOX, 'name', 'mime', 'size', 'alt'], // nur die Kachel: Es gibt beim Ansehen keinen Weg zur Datei
  chart: [...BOX, 'title', 'chartKind', 'sourceId'],
  doc: [...BOX, 'title', 'excerpt', 'docLen'], // nur Titel und Anfang wie auf dem Board, nie der Inhalt
  synced: BOX, // Synchronisierte Kopie: nur ein Platzhalter. Den Inhalt gibt es allein für Angemeldete mit Zugriff auf das Original (lib/synced.js)
  scale: [...BOX, 'title', 'low', 'high', 'min', 'max', 'color'], // Stimmen und Ergebnis liegen nicht am Element
};

// Zusätzlich in einer Kopie, die jemand bearbeitet
const ANY = ['locked', 'groupId', 'layer', 'linkTo'];
const MIND = ['collapsed', 'mindDir', 'mindAuto'];
const EDITED = {
  sticky: [...MIND, 'tapAll'], shape: [...MIND, 'statusCol'], text: MIND, code: [], table: [], pen: [], chart: [], scale: [], synced: [], connector: [], doc: ['body'],
  frame: ['order', 'slideOff'], card: [...MIND, 'action', 'blockedBy'], emoji: [...MIND, 'states', 'tapAll', 'glue'], image: [...MIND, 'name', 'origW'], link: ['embed'],
  file: ['fileId', 'preview', 'pages'],
};
const COPIED = Object.fromEntries(Object.entries(SHOWN).map(([type, list]) => [type, [...list, ...ANY, ...EDITED[type]]]));

// Bekannte Felder, die mit Absicht hierbleiben: Personen, Gespräche, Sperren, Verweise auf anderes, Kennzeichen des Servers
const WITHHELD = ['author', 'anon', 'assignee', 'assigneeId', 'coAssignees', 'task', 'thread', 'anchor', 'resolved', 'labelId', 'reactions', 'modLock', 'concealed', 'priv', 'privName', 'hidden',
  'ownerId', 'ext', 'stage', 'fileRef', 'docRev', 'docRef', 'syncRef', 'outcome'];

function pick(el, list) {
  const o = { id: el.id, type: el.type };
  for (const k of list) if (el[k] !== undefined && el[k] !== null) o[k] = el[k];
  return o;
}

// Hintergrund oder Inhalt? Ältere Boards kennen backdrop nicht, dort entscheidet das Autorenfeld mit (isBackdrop in public/js/render.js).
const isBackdrop = (el) => !!(el.backdrop ?? (!!el.locked && el.author === undefined && !el.anon));

// Nur was die Tabelle auf dem Board zeigt: Darüber hinaus kann noch Inhalt gespeichert sein. Namen aus Personenspalten und die Regeln, die sich
// auf sie beziehen, bleiben hier; die Überschrift der Spalte gehört zur Tabelle. mask: steht an ihrer Stelle, column: Angabe für die Spalte
function trimTable(el, o, { mask, column }) {
  const { rows, cols } = TableOps.size(el);
  Object.assign(o, { rows, cols });
  if (Array.isArray(o.styles)) o.styles = o.styles.slice(0, rows).map((r) => (Array.isArray(r) ? r.slice(0, cols) : []));
  else delete o.styles;
  if (Array.isArray(o.colDefs)) o.colDefs = o.colDefs.slice(0, cols);
  else delete o.colDefs;
  for (const [k, n] of [['colW', cols], ['rowH', rows]]) if (!Array.isArray(o[k]) || o[k].length !== n) delete o[k];
  const person = (o.colDefs || []).map((d) => d?.t === 'person');
  if (o.colDefs) o.colDefs = o.colDefs.map((d, c) => (person[c] ? column : d));
  if (!Array.isArray(o.cells)) return void delete o.cells;
  o.cells = o.cells.slice(0, rows).map((r) => (Array.isArray(r) ? r.slice(0, cols) : []));
  // Text in den verdeckten Zellen eines verbundenen Bereichs ist auf dem Board nicht zu sehen
  for (const [r0, c0, r1, c1] of TableOps.merges(el)) for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if ((r !== r0 || c !== c0) && o.cells[r]?.[c]) o.cells[r][c] = '';
  for (let r = el.header === false ? 0 : 1; r < o.cells.length; r++) for (let c = 0; c < person.length; c++) if (person[c] && String(o.cells[r][c] ?? '').trim()) o.cells[r][c] = mask;
}

/** Element zum Ansehen; null bei Arten, die nicht hinausgehen */
function shown(el) {
  if (!Object.hasOwn(SHOWN, el.type)) return null;
  const o = pick(el, SHOWN[el.type]);
  if (isBackdrop(el)) o.backdrop = true;
  if (el.type === 'table') trimTable(el, o, { mask: '–', column: null });
  return o;
}

/** Element für eine Kopie; null bei Arten, die nicht mitkommen (Kommentare) */
function copied(el) {
  if (!Object.hasOwn(COPIED, el.type)) return null;
  const o = pick(el, COPIED[el.type]);
  // Ohne Autorenfeld hielte der Browser sonst alles Gesperrte für Hintergrund
  if (isBackdrop(el) || el.locked) o.backdrop = isBackdrop(el);
  if (el.type === 'card') for (const k of Object.keys(el)) if (CARD_VALUE_RE.test(k)) o[k] = el[k];
  for (const k of cardFileKeys(el)) o[k] = el[k];
  if (el.type === 'doc') o.body = docBody.plain(el);
  if (el.glue && el.anchor?.id) o.anchor = el.anchor; // woran ein Klebepunkt haftet; Bezüge auf Fehlendes streicht closed
  if (el.type === 'table') trimTable(el, o, { mask: '', column: { t: 'person' } });
  return o;
}

/** Bezüge auf Elemente, die nicht mitkommen, verrieten deren Kennung: Verbinder entfallen (ihre Beschriftung gehört zum Inhalt des Ziels), der Rest wird gestrichen */
function closed(list) {
  const all = new Set(list.map((el) => el.id));
  const kept = list.filter((el) => el.type !== 'connector' || [el.from, el.to].every((e) => !e?.id || all.has(e.id)));
  const ids = new Set(kept.map((el) => el.id));
  return kept.map((el) => {
    const o = { ...el };
    for (const k of ['linkTo', 'sourceId']) if (o[k] && !ids.has(o[k])) delete o[k];
    if (o.anchor && !ids.has(o.anchor.id)) delete o.anchor;
    if (Array.isArray(o.blockedBy) && !o.blockedBy.every((id) => ids.has(id))) o.blockedBy = o.blockedBy.filter((id) => ids.has(id));
    return o;
  });
}

module.exports = { closed, SHOWN, COPIED, WITHHELD, isBackdrop, shown, copied };
