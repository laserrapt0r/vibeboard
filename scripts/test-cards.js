'use strict';
// Prüft Gruppieren, Filtern und Einordnen von Karten (public/js/card-groups.js) und das Organigramm (public/js/org-parse.js) ohne Browser.
// Aufruf: npm run test:cards
const assert = require('assert');
require('./dom-stub');

(async () => {
  globalThis.TableFormula = require('../public/js/table-formula.js');
  const g = await import('../public/js/card-groups.js');
  const o = await import('../public/js/org-parse.js');
  const { safeEl, renderSvgDocument } = await import('../public/js/render.js');
  // Lange Code-Blöcke nennen, was fehlt
  const code = (n) => renderSvgDocument([{ id: 'c', type: 'code', x: 0, y: 0, w: 300, h: 9000, z: 1, text: Array.from({ length: n }, (_, i) => 'z' + i).join('\n') }], {}).svg;
  assert.ok(code(1500).includes('… 500 weitere Zeilen') && !code(1000).includes('weitere Zeilen'));
  const same = (a, b, m) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), m);
  const done = /erledigt/i;
  const fields = [{ id: 'fs', name: 'Sprint', type: 'select', options: ['S1', 'S2'] }, { id: 'fn', name: 'Aufwand', type: 'number' }, { id: 'fd', name: 'Abgabe', type: 'date' }, { id: 'ft', name: 'Kunde', type: 'text' }];
  const dims = g.dimensions(fields);
  const dim = (id) => dims.find((d) => d.id === id);
  const cards = [
    { id: 'a', title: 'Anmeldung', status: 'Offen', assignee: 'Kim', assigneeId: '1', coAssignees: [{ name: 'Lee', id: '2' }], priority: 'high', fs: 'S2', fn: '10', fd: '2027-01-02', ft: 'Öl' },
    { id: 'b', title: 'Bericht', status: 'Erledigt', assignee: 'kim', fs: 'S9', fn: '9', fd: '2026-12-30', ft: 'Zebra', tags: ['Eilig'] },
    { id: 'c', title: 'Karte', assignee: 'Alex', priority: 'critical', ft: 'Ost' },
    { id: 'd', title: 'Doku', status: ' Offen ' },
  ];
  const who = g.peopleOf(cards);
  const keys = (id, opts) => g.groupsOf(cards, dim(id), who, { done, ...opts }).list.map((x) => x.key);

  /* ---- Karten aus CSV (public/js/card-import.js) ---- */
  {
    const { cardsFromRows, normDate, dateOrder, fieldInput, typedNumber } = await import('../public/js/card-import.js');
    const { pointsSum, countOf } = globalThis.CardStatus;
    // Gekürzte Liste: „+“ nur, wenn hinter der Grenze weitere passende stehen können
    const late = (t) => t < 3;
    same([countOf([1, 2], late, true), countOf([1, 2], late, false), countOf([1, 5], late, true), countOf([5], late, true), countOf([], late, true)], ['2+', 2, 1, 0, 0]);
    const months = { de: 'Januar Februar März April Mai Juni Juli August September Oktober November Dezember', en: 'January February March April May June July August September October November December',
      es: 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre', fr: 'janvier février mars avril mai juin juillet août septembre octobre novembre décembre' };
    for (const [l, names] of Object.entries(months)) names.split(' ').forEach((n, i) => same(normDate(`12 ${n} 2026`), `2026-${String(i + 1).padStart(2, '0')}-12`, `${l}: ${n}`));
    same([normDate('12/Jun/26'), normDate('12. Juni 2026'), normDate('3 juil. 2026'), normDate('12 foo 2026')], ['2026-06-12', '2026-06-12', '2026-07-03', undefined].map((x) => x ?? null).map((x) => x ?? undefined));
    same([dateOrder(['03/04/2026', '25/04/2026'], 'de'), dateOrder(['03/04/2026', '04/25/2026'], 'de'), dateOrder(['03/04/2026'], 'en'), dateOrder(['03/04/2026'], 'fr'), dateOrder(['13/04/2026', '04/25/2026'], 'fr')], ['dmy', 'mdy', null, 'dmy', null]);
    const us = cardsFromRows([['Title', 'Due date'], ['a', '03/04/2026'], ['b', '04/25/2026']]);
    same([us.cards.map((c) => c.due), us.missed], [['2026-03-04', '2026-04-25'], []]);
    const open = cardsFromRows([['Title', 'Due date'], ['a', '03/04/2026'], ['b', '05/05/2026']]);
    same([open.cards[0].due ?? null, open.cards[1].due, open.missed], [null, '2026-05-05', [['Due date', 1]]], 'mehrdeutig: weggelassen und genannt');
    const number = { id: 'cf_n', name: 'Menge', type: 'number' };
    for (const [raw, want] of [['1.000', '1000'], ['1.234,50', '1234.5'], ['1,234.50', '1234.5'], ['0,5', '0.5'], ['-3', '-3'], ['12 000', '12000'], ['5 %', ''], ['viel', ''], ['1,5k', '']]) same(fieldInput(number, raw), want, raw);
    for (const v of ['1.234', '1000', '0.125', '-12.5', '1234567.891']) same(fieldInput(number, typedNumber(v)), v, `Eingabefeld ${v}`);
    same(fieldInput(number, '1.234', { stored: true }), '1.234');
    same(cardsFromRows([['Start'], ['Planung'], ['Ende']]).cards.map((c) => c.title), ['Start', 'Planung', 'Ende'], 'eine Liste ohne Kopfzeile');
    const sp = cardsFromRows([['Titel', 'Story Points', 'Priorität'], ['a', '1,5', 'hoch'], ['b', 'XL', ''], ['c', '13 Punkte', 'irgendwie'], ['d', '1.234,50', '']]);
    same([sp.cards.map((c) => [c.points ?? null, c.priority ?? null]), sp.missed], [[['1.5', 'high'], ['XL', null], [null, null], [null, null]], [['Story Points', 2], ['Priorität', 1]]], 'Unpassendes fehlt und wird genannt');
    same(cardsFromRows([['Titel', 'Menge'], ['a', 'viel'], ['b', '']], [number]).missed, [['Menge', 1]]);
    same(cardsFromRows([['Titel', 'Beschreibung', 'Labels'], ['a'.repeat(301), 'b'.repeat(2001), '1,2,3,4,5,6,7,8,9'], ['a', 'b', '1,2']]).missed, [['Titel', 1], ['Beschreibung', 1], ['Labels', 1]], 'Gekürztes wird genannt');
    // Der eigene Export kommt in jeder Sprache unverändert zurück
    for (const h of ['Art;Frame;Text;Beschreibung;Status;Zuständig;Beginn;Fällig am;Priorität;Story Points;Schlüssel;Schlagwörter;Link', 'Type;Frame;Text;Description;Status;Assignee;Start;Due on;Priority;Story points;Key;Tags;Link',
      'Tipo;Marco;Texto;Descripción;Estado;Responsable;Inicio;Vence el;Prioridad;Puntos de historia;Clave;Etiquetas;Enlace', 'Type;Cadre;Texte;Description;Statut;Responsable;Début;Échéance;Priorité;Story points;Clé;Étiquettes;Lien']) {
      const { cards: [c], missed } = cardsFromRows([[...h.split(';'), 'Menge'], ['Karte', 'F1', "'-Login bauen", 'Mit SSO', 'Offen', 'Kim; Lee', '2026-03-04', '2026-04-05', '', '3', 'K-1', 'a, b', '', '1.234']], [number]);
      same([c.title, c.description, c.status, c.assignee, c.coAssignees.length, c.start, c.due, c.points, c.key, c.tags, c.cf_n, missed], ['-Login bauen', 'Mit SSO', 'Offen', 'Kim', 1, '2026-03-04', '2026-04-05', '3', 'K-1', ['a', 'b'], '1.234', []], h);
    }
    // Eigene Felder, die wie eine feste Spalte heißen, stehen im eigenen Export dahinter
    const alike = ['Art', 'Frame', 'Link'].map((name) => ({ id: 'cf_' + name.toLowerCase(), name, type: 'text' }));
    const [twin] = cardsFromRows([[...'Art;Frame;Text;Beschreibung;Status;Zuständig;Beginn;Fällig am;Priorität;Story Points;Schlüssel;Schlagwörter;Link;Art;Frame;Link'.split(';')], ['Karte', 'Rahmen 1', 'T', '', '', '', '', '', '', '', '', '', 'https://a.example', 'A', 'F', 'L']], alike).cards;
    same([twin.title, twin.cf_art, twin.cf_frame, twin.cf_link], ['T', 'A', 'F', 'L']);
    // In der Tabellenkalkulation gelöschte Spalten: Das eigene Feld rückt vor und behält seinen Wert
    const [fewer] = cardsFromRows([[...'Art;Frame;Text;Beschreibung;Status;Zuständig;Fällig am;Priorität;Story Points;Schlüssel;Schlagwörter;Link;Kunde'.split(';')], ['Karte', '', 'T', '', '', '', '', '', '', '', '', '', 'Meier']], [{ id: 'cf_k', name: 'Kunde', type: 'text' }]).cards;
    same([fewer.title, fewer.cf_k], ['T', 'Meier']);
    same(cardsFromRows([['Titel', 'Text'], ['a', 'b']]).cards[0].description, 'b');
    // Eigene Felder gehen üblichen Spaltennamen vor, der Titel bleibt Titel, und eine zweite passende Spalte zählt weiter
    const named = (name, type = 'text') => ({ id: `cf_${name}`, name, type });
    const mine = cardsFromRows([['Name', 'Aufwand', 'Punkte', 'Labels'], ['a', '123456', '3', 'x']], [named('Aufwand', 'number'), named('Name'), named('Labels')]);
    same([mine.cards[0].title, mine.cards[0].cf_Aufwand, mine.cards[0].points, mine.cards[0].cf_Name ?? null, mine.cards[0].cf_Labels, mine.cards[0].tags, mine.missed], ['a', '123456', '3', null, 'x', [], []]);
    // Ohne Titelspalte ist der Wert eines eigenen Feldes nicht der Titel; Umbrüche trennen Labels
    const plain = cardsFromRows([['Aufwand', 'Vorgang', 'Tags'], ['12', 'Login', 'Backend\nBug']], [named('Aufwand', 'number')]).cards[0];
    same([plain.title, plain.cf_Aufwand, plain.tags], ['Login', '12', ['Backend', 'Bug']]);
    const broken = cardsFromRows([['Titel', 'Beschreibung', 'Kunde'], ['Login bauen\nSchritt 1', 'a\nb', 'C\r\nD']], [named('Kunde')]).cards[0];
    same([broken.title, broken.description, broken.cf_Kunde], ['Login bauen Schritt 1', 'a\nb', 'C D'], 'Umbrüche nur, wo ein Feld sie zeigt');
    same([pointsSum([{ points: '0,5' }, { points: '1.5' }, { points: 'M' }]), pointsSum([{ points: '0.1' }, { points: '0.2' }]), pointsSum([{ points: '?' }])], [2, 0.3, null]);
    // Diagramme: Daten sind keine Zahlen, Fehlendes ist nicht null
    const { chartData, pieSlices } = await import('../public/js/render.js');
    const grid = (cells, more) => ({ type: 'table', rows: cells.length, cols: cells[0].length, cells, ...more });
    same(chartData(grid([['Aufgabe', 'Datum', 'Kosten'], ['a', '15.03.2026', '500'], ['b', '16.03.2026', ''], ['c', '', '45 %']])), { labels: ['a', 'b', 'c'], series: [{ name: 'Kosten', values: [500, null, 45] }] });
    const pie = (values) => pieSlices({ labels: values.map((_, i) => 's' + i), series: [{ values }] });
    const many = pie(Array.from({ length: 20 }, (_, i) => i + 1));
    same([many.slices.length, new Set(many.slices.map((p) => p.color)).size, many.slices.reduce((t, p) => t + p.v, 0), many.slices.at(-1).v], [14, 14, 210, 28]);
    same([pie([10, -10, null, 10]).slices.map((p) => p.label), pie([10, -10, null, 10]).negative], [['s0', 's3'], 1]);
  }

  /* ---- Gliederung der Frames (public/js/outline.js) ---- */
  const { frameTree, moveSection, visibleRows } = await import('../public/js/outline.js');
  const fr = (id, x, y, w, h, o) => ({ id, x, y, w, h, title: id, ...o });
  const tree = frameTree([fr('Kapitel', 0, 0, 1000, 1000), fr('Anhang', 2000, 0, 500, 500), fr('Tief', 110, 110, 50, 50, { stage: 'done' }), fr('Übersicht', 100, 100, 400, 400), fr('Ragt', 900, 900, 200, 200), fr('Gleich', 2000, 0, 500, 500)]);
  const shape = (rows) => rows.map((r) => `${r.level}${r.f.id}${r.no}`);
  same(shape(tree), ['0Kapitel1', '1Übersicht4', '2Tief3', '0Anhang2', '0Ragt5', '0Gleich6'], 'kleinster umschließender Frame, gleich große sind Geschwister, Nummern bleiben');
  same(visibleRows(tree, { closed: new Set(['Kapitel']) }).map((r) => r.f.id), ['Kapitel', 'Anhang', 'Ragt', 'Gleich']);
  same(visibleRows(tree, { q: 'uber', closed: new Set(['Kapitel']) }).map((r) => [r.f.id, r.context]), [['Kapitel', true], ['Übersicht', false]], 'Suche findet auch Eingeklapptes, ohne Akzente');
  same(visibleRows(tree, { keep: (f) => f.stage === 'done' }).map((r) => [r.f.id, r.context]), [['Kapitel', true], ['Übersicht', true], ['Tief', false]]);
  same(frameTree([]), []);
  const nest = Array.from({ length: 300 }, (_, i) => fr('n' + i, i, i, 1000 - 2 * i, 1000 - 2 * i));
  assert.strictEqual(frameTree(nest).at(-1).level, 299, 'tief verschachtelt');
  // Verschieben nimmt den ganzen Abschnitt mit, auch wenn seine Teile verstreut nummeriert sind
  const flat = [fr('A', 0, 0, 500, 500), fr('B', 1000, 0, 500, 500), fr('C', 2000, 0, 500, 500), fr('B1', 1010, 10, 100, 100), fr('A1', 10, 10, 200, 200), fr('A2', 300, 300, 100, 100), fr('A1a', 20, 20, 50, 50)];
  const moved = (id, d) => moveSection(flat, id, d)?.map((f) => f.id).join(' ');
  assert.strictEqual(moved('A', 1), 'B B1 A A1 A2 A1a C');
  assert.strictEqual(moved('B', -1), 'B B1 A A1 A2 A1a C');
  assert.strictEqual(moved('C', -1), 'A C B B1 A1 A2 A1a');
  assert.strictEqual(moved('A2', -1), 'A B C B1 A2 A1 A1a');
  same([moved('A', -1), moved('C', 1), moved('B1', 1), moved('weg', 1)], [undefined, undefined, undefined, undefined], 'am Rand geschieht nichts');
  // Laufzeit: viele Frames nebeneinander und tief ineinander, jeweils Baum, Filter und Verschieben
  for (const many of [Array.from({ length: 4000 }, (_, i) => fr('w' + i, (i % 60) * 200, Math.floor(i / 60) * 200, 150, 150)), Array.from({ length: 4000 }, (_, i) => fr('t' + i, i, i, 10000 - 2 * i, 10000 - 2 * i))]) {
    const t0 = performance.now(), big = frameTree(many);
    visibleRows(big, { q: '9' });
    visibleRows(big);
    moveSection(many, many[1].id, -1);
    const ms = performance.now() - t0;
    console.log(`4000 Frames gliedern: ${Math.round(ms)} ms`);
    assert.ok(big.length === 4000 && ms < 3000, `Gliederung braucht ${ms} ms`);
  }

  /* ---- Gruppen und Reihenfolge ---- */
  same(keys('status', { onBoard: ['Neu', 'Offen'], extra: ['Später'] }), ['', 'Neu', 'Offen', 'Später', 'Erledigt'], 'Board zuerst, Erledigtes zuletzt');
  same(keys('person'), ['', 'name:alex', 'id:1'], 'eingetragener Name zählt zum einzigen Konto, das so heißt');
  same(keys('priority'), ['', 'critical', 'high', 'medium', 'low']);
  same(keys('fs'), ['', 'S1', 'S2', 'S9'], 'Auswahlwerte in ihrer Reihenfolge, Verschwundenes dahinter');
  same(keys('fn'), ['', '9', '10'], 'Zahlen nach Wert');
  same(keys('fd'), ['', '2026-12-30', '2027-01-02']);
  same(keys('ft'), ['', 'Öl', 'Ost', 'Zebra']);
  same(g.groupsOf(cards.slice(0, 1), dim('person'), who, {}).list.map((x) => x.key), ['id:1'], '„Ohne“ nur bei Bedarf');
  same(g.groupsOf(cards.slice(0, 1), dim('person'), who, { none: true }).list.map((x) => x.key), ['', 'id:1']);
  const twins = g.peopleOf([{ assignee: 'Kim', assigneeId: '1' }, { assignee: 'Kim', assigneeId: '2' }, { assignee: 'Kim' }]);
  same([...twins.people.keys()], ['id:1', 'id:2', 'name:kim'], 'bei zwei gleichnamigen Konten wird nicht geraten');

  /* ---- Obergrenze ---- */
  const many = Array.from({ length: 200 }, (_, i) => ({ id: 'm' + i, ft: 'Wert ' + i }));
  const capped = g.groupsOf(many, dim('ft'), who, { max: 60 });
  assert.strictEqual(capped.list.length, 60);
  assert.strictEqual(capped.list[59].key, g.REST);
  assert.strictEqual(many.filter((c) => capped.of(c) === g.REST).length, 141, 'keine Karte geht verloren');
  assert.ok(!g.canTake(dim('ft'), g.REST));
  same(g.changesFor(many[0], dim('ft'), g.REST, who), {}, 'in der Sammelgruppe lässt sich nichts ablegen');

  const find = many.filter((c) => c.ft === 'Wert 170' || c.ft === 'Wert 190');
  const hit = g.groupsOf(many, dim('ft'), who, { max: 60, hits: find });
  assert.ok(find.every((c) => hit.of(c) === c.ft) && hit.list.length === 60 && hit.list[0].key === 'Wert 0', 'Treffer eines Filters verschwinden nicht in „Weitere“');
  same(hit.list.slice(-3).map((x) => x.key), ['Wert 170', 'Wert 190', g.REST], 'die Reihenfolge bleibt');

  /* ---- Gleiche Zahl, gleiche Gruppe ---- */
  const nums = ['1', '1.0', '01', '1.50', '1.5', '-0', '0', '0.0', '-2.10', '100', '123456789012345.1234567891'].map((fn, i) => ({ id: 'n' + i, fn }));
  same(g.groupsOf(nums, dim('fn'), who, {}).list.map((x) => x.key), ['-2.1', '0', '1', '1.5', '100', '123456789012345.1234567891']);
  same(g.changesFor(nums[1], dim('fn'), '1', who), {}, 'gleiche Zahl ändert nichts');

  /* ---- Filter folgt der Person ---- */
  same([...g.followPeople(new Map([['name:kim', 'Kim'], ['name:alex', 'Alex'], ['', 'Ohne']]), who)], [['id:1', 'Kim'], ['name:alex', 'Alex'], ['', 'Ohne']]);
  same([...g.followPeople(new Map([['name:kim', 'Kim']]), twins).keys()], ['name:kim'], 'bei zwei gleichnamigen Konten wird nicht geraten');

  /* ---- Wie viel gezeichnet wird ---- */
  const sum = (l) => l.reduce((a, b) => a + b, 0);
  same(g.shares([3, 0, 7], 500, 100), [3, 0, 7]);
  same(g.shares([1000, 2, 1000], 100, 80), [49, 2, 49], 'kleine Zellen ganz, der Rest geteilt');
  for (const [cells, size] of [[1600, 5], [1600, 1], [150, 20], [6, 5000], [1, 9]]) {
    const out = g.shares(new Array(cells).fill(size), 500, 100);
    assert.ok(sum(out) <= 500 && out.every((n) => n <= Math.min(size, 100)) && sum(out) >= Math.min(500, cells * Math.min(size, 100)) - cells, `${cells} Zellen zu ${size}: ${sum(out)}`);
  }

  /* ---- Zeitraum der Zeitleiste ---- */
  const day = g.toDay;
  same(['2027-02-31', '9999-99-99', '', '2027-1-1', undefined].map((s) => Number.isNaN(day(s))), [true, true, true, true, true], 'Tage, die es nicht gibt');
  same([g.fromDay(day('2028-02-29') + 1), day('1970-01-02')], ['2028-03-01', 1]);
  const now = day('2026-12-23'), span = (list) => {
    const s = g.daySpan(list.map(([a, b]) => [day(a), day(b || a)]), now, 3660);
    assert.ok(s.last >= s.first && s.last - s.first <= 3661, 'begrenzt');
    return [g.fromDay(s.first), g.fromDay(s.last)];
  };
  same(span([]), ['2026-12-23', '2027-01-22']);
  same(span([['2027-01-04', '2027-01-08']]), ['2026-12-23', '2027-01-08'], 'heute gehört dazu');
  same(span([['0202-01-05', '2027-01-08'], ['2027-01-04'], ['9999-12-31'], ['2027-02-31']]), ['2026-12-23', '2027-01-04'], 'vertippte Jahre schieben nichts zusammen');
  same(span([['1950-01-01'], ['1952-01-01']]), ['1950-01-01', '1952-01-01'], 'altes Board ohne heute');
  same(span([['1950-01-01'], ['1950-02-01'], ['0001-01-01'], ['9999-12-31']])[0], '1950-01-01');
  span([['0001-01-01', '9999-12-31']]);

  /* ---- Einordnen ---- */
  const st = g.groupsOf(cards, dim('status'), who, { done }), pe = g.groupsOf(cards, dim('person'), who, {});
  const placed = g.place(cards, pe.of, st.of);
  same([...placed].map(([r, m]) => [r, [...m].map(([k, l]) => [k, l.map((c) => c.id)])]), [['id:1', [['Offen', ['a']], ['Erledigt', ['b']]]], ['name:alex', [['', ['c']]]], ['', [['Offen', ['d']]]]]);

  /* ---- Filter ---- */
  const hits = (f) => cards.filter(g.matcher({ text: '', open: false, by: new Map(), ...f }, dims, who, done)).map((c) => c.id).join('');
  const by = (...list) => ({ by: new Map(list.map(([id, ...k]) => [id, new Set(k)])) });
  same([hits({}), hits({ open: true }), hits({ text: 'EILIG' }), hits({ text: 'zebra' }), hits({ text: 'lee' })], ['abcd', 'acd', 'b', 'b', 'a']);
  same([hits(by(['person', 'id:2'])), hits(by(['person', 'id:1', ''])), hits(by(['person', 'id:1'], ['status', 'Offen'])), hits(by(['priority', 'high', 'critical'])), hits(by(['fs', '']))], ['a', 'abd', 'a', 'ac', 'cd'], 'weitere Zuständige zählen mit');
  same(hits(by(['gelöscht', 'x'])), 'abcd', 'Filter auf ein gelöschtes Feld wirkt nicht');

  /* ---- Werte setzen ---- */
  const set = (c, id, key) => g.changesFor(c, dim(id), key, who);
  assert.deepStrictEqual(set(cards[0], 'status', 'Neu'), { status: 'Neu' });
  assert.deepStrictEqual(set(cards[0], 'status', ''), { status: undefined }, 'der Schlüssel muss dabei sein, sonst bliebe der alte Wert');
  same(set(cards[0], 'status', 'Offen'), {}, 'gleiche Gruppe ändert nichts');
  same(set(cards[0], 'priority', 'low'), { priority: 'low' });
  same(set(cards[0], 'fs', 'S9'), {}, 'Werte außerhalb der Auswahl lassen sich nicht setzen');
  same(set(cards[0], 'fs', 'S1'), { fs: 'S1' });
  same(set(cards[0], 'person', 'name:alex'), { assignee: 'Alex', coAssignees: [{ name: 'Lee', id: '2' }] }, 'die zweite Person bleibt');
  same(set({ assignee: 'Alex', coAssignees: [{ name: 'Kim', id: '1' }] }, 'person', 'id:1'), { assignee: 'Kim', assigneeId: '1' }, 'niemand steht doppelt da');
  assert.deepStrictEqual(set(cards[0], 'person', ''), { assignee: '', assigneeId: undefined, coAssignees: undefined });
  same(set(cards[0], 'person', 'id:99'), {}, 'unbekannte Person');
  for (const id of ['status', 'person', 'priority', 'fs']) {
    for (const { key } of g.groupsOf(cards, dim(id), who, { none: true }).list) {
      if (g.canTake(dim(id), key)) for (const c of cards) assert.strictEqual(g.keyOf({ ...c, ...set(c, id, key) }, dim(id), who), key, `${id} → ${key || 'ohne'}`);
    }
  }

  /* ---- Große Boards: zählen, wie oft eine Karte gelesen wird, statt die Zeit zu messen ---- */
  const reads = (n) => {
    let count = 0;
    const list = Array.from({ length: n }, (_, i) => new Proxy({ id: 'k' + i, title: 'T' + i, status: 'S' + (i % 7), assignee: 'P' + (i % 50), assigneeId: String(i % 50), ft: 'W' + i }, { get: (t, k) => (count++, t[k]) }));
    const w = g.peopleOf(list), a = g.groupsOf(list, dim('ft'), w, {}), b = g.groupsOf(list, dim('person'), w, {});
    g.place(list.filter(g.matcher({ text: 't', open: true, by: new Map([['person', new Set(['id:1', 'id:2'])]]) }, dims, w, done)), a.of, b.of);
    return count;
  };
  const [small, large] = [reads(500), reads(5000)];
  assert.ok(large <= small * 11, `Aufwand wächst linear: ${small} → ${large}`);
  const t0 = process.hrtime.bigint();
  reads(5000);
  console.log(`5000 Karten einordnen und filtern: ${Math.round(Number(process.hrtime.bigint() - t0) / 1e6)} ms`);

  /* ---- Organigramm ---- */
  same(o.parseOutline('Kim – Leitung\n  Lee - Technik\n\tAnna-Lena\n    Max | Test\nSam'), [
    { name: 'Kim', role: 'Leitung', parent: -1 }, { name: 'Lee', role: 'Technik', parent: 0 }, { name: 'Anna-Lena', role: '', parent: 0 }, { name: 'Max', role: 'Test', parent: 2 }, { name: 'Sam', role: '', parent: -1 }]);
  same(o.parseOutline('\n   \n'), []);
  assert.throws(() => o.parseOutline(Array(o.MAX_PEOPLE + 1).fill('X').join('\n')), /Höchstens/);
  assert.throws(() => o.parseOutline(Array.from({ length: o.MAX_DEPTH + 1 }, (_, i) => ' '.repeat(i) + 'X').join('\n')), /Ebenen/);
  same(o.csvToOutline('Name;Rolle;Vorgesetzte\nLee;Technik;Kim\nKim;Leitung;\nMax - M;;Lee\nSam;Vertrieb;Kim'), 'Kim – Leitung\n  Lee – Technik\n    Max-M\n  Sam – Vertrieb');
  same(o.csvToOutline('id,name,title,manager\n1,Kim,Leitung,\n2,Kim,Technik,1\n3,Max,,2'), 'Kim – Leitung\n  Kim – Technik\n    Max', 'gleiche Namen mit ID');
  for (const name of ['- Kim', '• Kim', '* Kim', '- Kim - Lee', 'Kim -', '– Kim']) {
    const [p, ...rest] = o.parseOutline(o.csvToOutline(`Name;Rolle;Vorgesetzte\n${name};Leitung;`));
    same([p.name.replace(/\s/g, ''), p.role, rest.length], [name.replace(/\s/g, ''), 'Leitung', 0], `Name „${name}“ bleibt ganz`);
  }
  same(o.parseOutline(`Kim${' '.repeat(50)}–${' '.repeat(50)}Leitung`)[0], { name: 'Kim', role: 'Leitung', parent: -1 });
  // Lange Lücken kosten linear Zeit: Im Quadrat dauerte das Minuten
  const gap = process.hrtime.bigint();
  o.parseOutline(`Kim${' '.repeat(1e6)}x`);
  o.csvToOutline(`Name;Vorgesetzte\nKim${' '.repeat(1e6)}x;`);
  assert.ok(Number(process.hrtime.bigint() - gap) < 5e9, 'eine Million Leerzeichen');
  assert.throws(() => o.csvToOutline('Name;Vorgesetzte\nA;B\nB;A'), /Kreis/);
  assert.throws(() => o.csvToOutline('Name;Vorgesetzte\nTop;\nA;B\nB;A'), /Kreis/, 'auch neben einer gültigen Spitze');
  assert.throws(() => o.csvToOutline('Name;Vorgesetzte\nA;A'), /Kreis/);
  assert.throws(() => o.csvToOutline('Name;Vorgesetzte\nA;Fehlt'), /Fehlt/);
  assert.throws(() => o.csvToOutline('Name;Vorgesetzte\nA;\nA;\nB;A'), /mehrfach/);
  assert.throws(() => o.csvToOutline('ID;Name;Vorgesetzte\n1;Anna;\n1;Berta;\n2;Carl;1'), /ID „1“ steht bei mehreren/, 'doppelte ID');
  same(o.csvToOutline('ID;Name;Vorgesetzte\n1;Anna;\n1;Berta;\n2;Carl;Anna'), 'Anna\n  Carl\nBerta', 'doppelte ID, auf die niemand verweist');
  assert.throws(() => o.csvToOutline('Vorname;Ort\nA;B'), /erste Zeile/);
  let nameless = 0;
  same([o.csvToOutline('ID;Name;Rolle;Vorgesetzte\n1;Kim;;\n2;;Technik;1\n;;;', (n) => (nameless = n)), nameless], ['Kim', 1], 'Zeilen ohne Namen werden genannt, leere nicht');
  assert.throws(() => o.csvToOutline('ID;Name;Vorgesetzte\n1;Kim;\n2;;1\n3;Max;2'), /fehlt aber der Name/);
  same(['x'.repeat(120), 'x'.repeat(121), 'Kim – ' + 'x'.repeat(121)].map((t) => !!o.parseOutline(t)[0].short), [false, true, true], 'Kürzung wird gemeldet');

  const els = o.orgElements('Kim – Leitung\n  Lee – Technik\n    Max\n    Mia\n  Sam – Vertrieb\nZweite Spitze\n  Uli');
  const nodes = els.filter((e) => e.type === 'shape'), lines = els.filter((e) => e.type === 'connector');
  assert.ok(nodes.length === 7 && lines.length === 5 && els.every((e) => e.mind === true && safeEl(e)), 'Formen und Mindmap-Verbinder, keine Karten');
  const at = (t) => nodes.find((n) => n.text.startsWith(t));
  assert.ok(at('Kim').x < at('Zweite').x && at('Kim').y === at('Zweite').y && at('Lee').x < at('Sam').x && at('Max').x < at('Mia').x, 'Reihenfolge wie im Text');
  assert.ok(at('Lee').y > at('Kim').y && at('Max').y > at('Lee').y);
  same(nodes.filter((n) => n.mindDir).map((n) => n.text), ['Kim\nLeitung', 'Zweite Spitze'], 'nur Spitzen tragen die Richtung');
  for (const a of nodes) for (const b of nodes) assert.ok(a === b || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, 'nichts überlappt');
  assert.ok(!/NaN|undefined/.test(renderSvgDocument(els, {}).svg));
  same(o.orgElements(''), []);
  // Als Mindmap: Äste nach beiden Seiten, ohne feste Richtung, damit die Ordnung wie bei jeder Mindmap bleibt
  const mind = o.orgElements('Mitte\n  A\n    A1\n  B\n  C\n  D', { mind: true }), [root, ...rest] = mind.filter((e) => e.type === 'shape');
  assert.ok(root.mindAuto && !('mindDir' in root) && rest.some((e) => e.x > root.x) && rest.some((e) => e.x < root.x), 'Mindmap nur nach einer Seite');
  assert.ok(mind.filter((e) => e.type === 'connector').every((e) => e.mind && e.routing === 'curve'));
  assert.ok(rest.every((a) => rest.every((b) => a === b || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y)), 'Knoten überdecken sich');
  const big = o.orgElements(Array.from({ length: 300 }, (_, i) => (i ? '  '.repeat(1 + (i % 3)) : '') + 'P' + i).join('\n'));
  assert.ok(big.length === 599 && big.every((e) => e.type === 'connector' || (Number.isFinite(e.x) && Number.isFinite(e.y))));
  /* ---- Export und Einbettung: Ein Element mit falschen Werten verhindert die übrige Ausgabe nicht ---- */
  {
    const { COPIED } = require('../lib/public-content'), { sanitizeElement, plainFields } = require('../lib/sanitize'), error = console.error;
    const good = { id: 'gut', type: 'sticky', x: 0, y: 0, w: 200, h: 200, z: 1, text: 'BLEIBT' }, whole = { from: { x: 0, y: 0 }, to: { x: 50, y: 50 }, char: 'A', cells: [['a', 'b']], text: 'T', title: 'T' };
    let failed = 0;
    console.error = () => failed++;
    try {
      for (const type of Object.keys(COPIED)) {
        for (const k of COPIED[type]) {
          for (const v of [{ toString: 1, valueOf: 1 }, ['x', { toString: 1 }], 7, null, true, [[{ toString: 1, valueOf: 1 }]]]) {
            const el = { id: 'x', type, x: 0, y: 0, w: 100, h: 100, z: 2, ...whole, [k]: v };
            // Die Ebene war immer eine geprüfte Zahl
            if (k !== 'z') assert.ok(renderSvgDocument([el, good], {}).svg.includes('BLEIBT'), `${type}.${k}: ungeprüft`);
            failed = 0;
            assert.ok(renderSvgDocument([sanitizeElement(el), good], {}).svg.includes('BLEIBT') && !failed, `${type}.${k}: geprüft`);
          }
        }
      }
      // Bild, PDF und Druck nennen die Zahl der ausgelassenen Elemente
      assert.deepStrictEqual(renderSvgDocument([{ id: 'x', type: 'sticky', x: 0, y: 0, w: 9, h: 9, z: 2, text: { toString: 1 } }, good], {}).missing, ['x']);
      assert.deepStrictEqual(renderSvgDocument([good], {}).missing, []);
    } finally {
      console.error = error;
    }
    // Elemente aus älteren Beständen: Objekte entfallen, wo ein einfacher Wert steht, alles andere bleibt
    same(plainFields({ id: 'x', type: 'emoji', char: { toString: 1 }, groupId: [], cells: [[]], w: 5, link: null }), { id: 'x', type: 'emoji', cells: [[]], w: 5, link: null });
    same([plainFields({ type: 'card', points: ['5'] }), plainFields({ type: 'pen', points: [[1, 2]] })], [{ type: 'card' }, { type: 'pen', points: [[1, 2]] }]);
  }

  /* ---- Aktivitätsverlauf: Seiten ohne Lücken (public/js/activity-pages.js) ---- */
  {
    const { activityPages } = await import('../public/js/activity-pages.js');
    let all = [], seen = 0, calls = 0, broken = false;
    const add = (n) => { for (let i = 0; i < n; i++) all.unshift({ id: String(all.length + 1), at: 1000 + all.length }); };
    const ask = async (before, limit) => {
      calls++;
      if (broken) throw new Error('weg');
      const [at, id] = before.split(':').map(Number);
      return all.filter((i) => !before || i.at < at || (i.at === at && Number(i.id) < id)).slice(0, limit).map((i) => ({ ...i }));
    };
    const p = activityPages(ask, () => seen), rest = async () => { while (!p.complete) await p.older(); };
    const whole = (m) => same(p.items.map((i) => i.id), all.map((i) => i.id), m);
    add(100);
    await p.refresh();
    add(200);
    await p.refresh();
    await rest();
    whole('mehr als eine Seite dazugekommen: keine Lücke');
    add(3);
    calls = 0;
    await p.refresh();
    whole('Überschneidung: Nachgeladenes bleibt');
    assert.strictEqual(calls, 1);
    // Ein alter Eintrag rückt nach oben. Er allein ist keine Überschneidung.
    add(59);
    all.unshift({ ...all.splice(200, 1)[0], at: 5000 });
    await p.refresh();
    await rest();
    whole('aufgefrischter Eintrag');
    // Bis zum letzten Besuch lädt es von selbst, aber nicht jedes Mal
    all = [];
    add(400);
    seen = 1249;
    const q = activityPages(ask, () => seen);
    calls = 0;
    await q.refresh();
    assert.ok(q.items.filter((i) => i.at > seen).length === 150 && !q.partial() && calls === 2, `seit dem Besuch: ${q.items.length} in ${calls}`);
    await q.refresh();
    assert.strictEqual(calls, 3);
    all = [];
    add(2600);
    seen = 1;
    const r = activityPages(ask, () => seen);
    await r.refresh();
    assert.ok(r.partial() && r.items.length <= 2200, 'Grenze: als unvollständig gemeldet');
    // Genau so viele, wie der Server hält, oder ein Besuch vor seiner Frist: Älteres kann schon gelöscht sein
    for (const [n, days, want] of [[2000, 1, true], [1999, 1, false], [5, 91, true], [5, 89, false]]) {
      seen = Date.now() - days * 86400000;
      all = Array.from({ length: n }, (_, i) => ({ id: String(n - i), at: seen + n - i }));
      const t = activityPages(ask, () => seen);
      await t.refresh();
      assert.ok(t.complete && t.items.length === n && t.partial() === want, `${n} Einträge, letzter Besuch vor ${days} Tagen`);
    }
    broken = true;
    const s = activityPages(ask);
    await assert.rejects(s.refresh());
    assert.ok(!s.complete, 'gescheitert ist nicht leer');
  }

  /* ---- Lange Listen der Administration: Reihenfolge ändert sich beim Blättern (public/js/admin-list.js) ---- */
  {
    const { collectRows } = await import('../public/js/admin-list.js');
    let boards = Array.from({ length: 250 }, (_, i) => ({ id: i })), calls = 0, busy = false;
    const page = async (limit, offset) => {
      calls++;
      if (busy) boards.unshift(boards.pop());
      return { items: boards.slice(offset, offset + limit), total: boards.length };
    };
    const ids = (r) => r.rows.map((x) => x.id).sort((a, b) => a - b), every = (r) => same(ids(r), boards.map((x) => x.id).sort((a, b) => a - b));
    const first = await collectRows(page, [], 100);
    assert.ok(first.rows.length === 100 && first.total === 250 && calls === 1);
    every(await collectRows(page, first.rows, 300));
    boards.unshift(...boards.splice(180, 1)); // gespeichert: springt nach vorn
    every(await collectRows(page, first.rows, 300));
    const again = await collectRows(page, [], 100);
    boards.splice(5, 1); // gelöscht: die folgenden rücken auf
    every(await collectRows(page, again.rows, 300));
    calls = 0;
    busy = true;
    const got = await collectRows(page, first.rows, 300);
    assert.ok(calls < 10 && new Set(ids(got)).size === got.rows.length, 'dauernder Betrieb: endet, nichts doppelt');
    assert.strictEqual(await collectRows(page, [], 100, () => false), null);
    busy = false;
    boards = [];
    same(await collectRows(page, [], 100), { rows: [], total: 0 });
  }

  /* ---- Tag in Ortszeit, erledigte Zustände, Tag der Retro ---- */
  {
    const { localDate } = await import('../public/js/util.js'), { retroDate } = await import('../public/js/poll-results.js');
    const zone = process.env.TZ;
    const day = (tz, at) => {
      process.env.TZ = tz;
      return localDate(new Date(at));
    };
    // 25.12., 19:30 in New York; 26.12., 00:30 in Berlin; 26.12., 00:30 in Auckland
    same([day('America/New_York', '2026-12-26T00:30:00Z'), day('Europe/Berlin', '2026-12-25T23:30:00Z'), day('Pacific/Auckland', '2026-12-25T11:30:00Z')], ['2026-12-25', '2026-12-26', '2026-12-26']);
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
    const { WORDS, DONE } = globalThis.CardStatus;
    assert.ok(WORDS.every((w) => w === w.toLowerCase() && DONE.test(w) && DONE.test(w.toUpperCase())) && !DONE.test('nicht fertig') && !DONE.test(''));
    same([retroDate({ active: false, startedAt: 5 }, [{ createdAt: 9 }]), retroDate(null, [{ createdAt: 7 }, { createdAt: 9 }])], [5, 9]);
    assert.ok(Math.abs(retroDate(null, []) - Date.now()) < 5000);
  }

  console.log('Karten ordnen und Organigramm: bestanden');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
