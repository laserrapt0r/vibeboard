'use strict';
// Fälle zu Datenerhalt und gleichzeitigem Ändern gegen Server und Datenbank, aufgerufen aus test-access.js. Was ohne Datenbank geht, steht in data-cases.js.
const crypto = require('crypto');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 10000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await fn()) return true;
  return false;
};

async function dataCases(tools) {
  const { check, admin, login, Person, PASSWORD } = tools;
  const make = async (name, role = 'user') => {
    const u = await admin.json('POST', '/api/admin/users', { name, email: `${name}@example.org`, password: PASSWORD, role });
    return Object.assign(await login(new Person(name), `${name}@example.org`), { uid: String(u.id), email: `${name}@example.org` });
  };
  const ctx = { ...tools, make, db: require('../lib/db') };
  for (const run of [replays, imports, looseFiles, adminSettings, guestChange, signIn, lastAdmin, removal, heldAdmin, copies, tagsTogether, revokes, longLists, cutLists, manySessions, excerpts, coldBoards, savedStands, bulkWrites, savedTemplates, manyReviews, leaving, dueDates, rebuilt, assigned, reminded, formerOwners, linkedAccounts, laterAnonymous, ...require('./cleanup-cases')]) {
    try {
      await run(ctx);
    } catch (e) {
      check(false, `Daten: ${run.name} abgebrochen: ${e.stack}`);
    }
  }
}

/* ---- Öffentliche API: Wiederholung mit demselben Schlüssel ---- */
async function replays({ BASE, admin, check, make, db, ownBoard }) {
  const tokens = require('../lib/api-tokens');
  await admin.json('PUT', '/api/admin/settings', { api: { enabled: true } });
  const [anna, bert] = [await make('daten-anna'), await make('daten-bert')];
  const tokenOf = async (p) => tokens.create(await db.one('SELECT * FROM users WHERE id = $1', [p.uid]), { name: 'Daten', scope: 'write' });
  const [A, B] = [await tokenOf(anna), await tokenOf(bert)];
  const api = async (t, method, path, body, key) => {
    const r = await fetch(`${BASE}/api/v1${path}`, { method, headers: { Authorization: `Bearer ${t.token}`, 'Content-Type': 'application/json', ...(key ? { 'Idempotency-Key': key } : {}) }, body: body && JSON.stringify(body) });
    const text = await r.text();
    return { status: r.status, text, data: text ? JSON.parse(text) : null, again: r.headers.get('idempotency-replayed') === 'true' };
  };
  const named = async (name) => Number((await db.one('SELECT count(*) AS n FROM boards WHERE name = $1', [name])).n);

  const one = await api(A, 'POST', '/boards', { name: 'Daten eins' }, 'k-1'), two = await api(A, 'POST', '/boards', { name: 'Daten eins' }, 'k-1');
  check(one.status === 201 && two.status === 201 && one.data.id === two.data.id && !one.again && two.again && (await named('Daten eins')) === 1, `Wiederholung: Board doppelt → ${one.text} ${two.text}`);
  const rush = await Promise.all([1, 2, 3, 4].map(() => api(A, 'POST', '/boards', { name: 'Daten zugleich' }, 'k-2')));
  check(rush.every((r) => r.status === 201 && r.data.id === rush[0].data.id) && (await named('Daten zugleich')) === 1, `Wiederholung: gleichzeitig → ${rush.map((r) => `${r.status} ${r.data?.id}`)}`);
  const other = await api(A, 'POST', '/boards', { name: 'Daten anders' }, 'k-1');
  check(other.status === 422 && other.text.includes('idempotency_key_reused') && (await named('Daten anders')) === 0, `Wiederholung: anderer Inhalt → ${other.status}`);
  check((await api(A, 'POST', '/boards', { name: 'Daten anders' }, 'mit leer')).status === 400, 'Wiederholung: ungültiger Schlüssel angenommen');
  const theirs = await api(B, 'POST', '/boards', { name: 'Daten eins' }, 'k-1');
  check(theirs.status === 201 && theirs.data.id !== one.data.id, 'Wiederholung: Schlüssel gilt über das Token hinaus');
  const stored = (await db.query('SELECT * FROM api_replays')).rows;
  check(stored.length > 1 && !JSON.stringify(stored).includes('Daten eins') && !stored.some((x) => x.key_hash === 'k-1'), 'Wiederholung: Inhalt oder Schlüssel im Klartext gespeichert');

  // Elemente: Anlegen, gelöscht, Rechte entzogen
  const { id, url } = await ownBoard(anna, 'Daten Elemente'), at = `/boards/${id}/elements`;
  await anna.json('POST', `${url}/members`, { email: bert.email, role: 'editor', notify: false });
  const note = { type: 'sticky', x: 10, y: 10, width: 100, height: 100, text: 'einmal' };
  const count = async () => (await api(A, 'GET', at)).text.split('einmal').length - 1;
  const [n1, n2] = [await api(B, 'POST', at, note, 'e-1'), await api(B, 'POST', at, note, 'e-1')];
  check(n1.status === 201 && n2.status === 201 && n1.data.id === n2.data.id && n2.again && (await count()) === 1, `Wiederholung: Element doppelt → ${n1.text} ${n2.text}`);
  check((await api(B, 'POST', at, { ...note, text: 'anders' }, 'e-1')).status === 422, 'Wiederholung: Element mit anderem Inhalt');
  // Eingeschränktes Kopieren: Lesen geht nicht, die Antwort auf das eigene Anlegen schon, auch bei der Wiederholung
  await anna.json('PATCH', url, { copyPolicy: 'owner' });
  const closed = await api(B, 'POST', at, note, 'e-1');
  check(closed.status === 201 && closed.again && closed.data.id === n1.data.id && (await api(B, 'GET', `${at}/${n1.data.id}`)).status === 403, `Wiederholung: eingeschränktes Kopieren → ${closed.text}`);
  await anna.json('PATCH', url, { copyPolicy: 'all' });
  await anna.json('PATCH', `${url}/members/${bert.uid}`, { role: 'viewer' });
  check((await api(B, 'POST', at, note, 'e-1')).status === 403, 'Wiederholung: Element trotz entzogenem Schreibrecht');
  await anna.json('DELETE', `${url}/members/${bert.uid}`);
  check((await api(B, 'POST', at, note, 'e-1')).status === 404, 'Wiederholung: Element ohne Zugriff ausgeliefert');
  await anna.json('POST', `${url}/members`, { email: bert.email, role: 'editor', notify: false });
  check((await api(A, 'DELETE', `${at}/${n1.data.id}`)).status < 300, 'Wiederholung: Gegenprobe Löschen');
  check((await api(B, 'POST', at, note, 'e-1')).status === 404 && (await count()) === 0, 'Wiederholung: gelöschtes Element entsteht neu');
  await anna.json('DELETE', `/api/boards/${one.data.id}`);
  check((await api(A, 'POST', '/boards', { name: 'Daten eins' }, 'k-1')).status === 404, 'Wiederholung: Board im Papierkorb ausgeliefert');

  // Nach 24 Stunden ist der Schlüssel wieder frei
  await db.query(`UPDATE api_replays SET created_at = now() - interval '25 hours'`);
  const fresh = await api(A, 'POST', '/boards', { name: 'Daten danach' }, 'k-1');
  check(fresh.status === 201 && !fresh.again && fresh.data.id !== one.data.id, `Wiederholung: abgelaufener Schlüssel → ${fresh.status}`);
  await require('../lib/api-replays').cleanup();
  check(Number((await db.one('SELECT count(*) AS n FROM api_replays')).n) === 1, 'Wiederholung: Abgelaufenes bleibt gespeichert');
  await tokens.revoke(A.info.id);
  await tokens.revoke(B.info.id);
}

/* ---- Import: Was nicht mitkommt, steht in der Antwort ---- */
async function imports({ BASE, check, make, db }) {
  const p = await make('daten-import'), note = (id) => ({ id, type: 'sticky', x: 0, y: 0, w: 10, h: 10, text: id });
  const made = await p.json('POST', '/api/boards', { name: 'Import', elements: [note('a'), note('a'), null, { id: 'f', type: 'file', x: 0, y: 0, w: 200, h: 80, name: 'a.pdf', fileId: 'AbCdEfGhIjKl' },
    { id: 'k', type: 'comment', x: 0, y: 0, thread: [{ id: 'm', name: 'Anna', text: 'ja', at: 1, images: [{ id: 'AbCdEfGhIjKl', w: 1, h: 1 }] }] }] });
  check(JSON.stringify(made.skipped) === '{"files":1,"attachments":1,"invalid":2,"tooLarge":0,"config":0}', `Import: Verlust falsch gezählt → ${JSON.stringify(made.skipped)}`);
  // Der Grund für ein abgelehntes Bild kommt in der Sprache der Person
  const refused = async (lang) => (await (await fetch(`${BASE}/api/boards`, { method: 'POST', headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/json', Cookie: p.cookie, 'Accept-Language': lang },
    body: JSON.stringify({ name: 'Bild', elements: [{ id: 'b', type: 'image', x: 0, y: 0, w: 10, h: 10, src: 'data:image/png;base64,AAAAAAAA' }] }) })).json()).rejected?.[0]?.reason;
  const [de, en] = [await refused('de'), await refused('en')];
  check(de && en && de !== en, `Import: Grund nicht übersetzt → ${de} / ${en}`);
  // Notizen und Startansicht kommen mit, Verweise auf Mitgekommenes führen auf das neue Board
  const file = (startView, runs, text = 'Ziel') => p.json('POST', '/api/boards', { name: 'Datei', elements: [{ id: 'f1', type: 'frame', x: 0, y: 0, w: 100, h: 100 }, { id: 'f2', type: 'frame', x: 200, y: 0, w: 100, h: 100, concealed: true }], startView, boardNotes: { text, runs } });
  const own = await file({ frame: 'f1' }, [{ s: 0, e: 2, l: 'https://alt.example/board/von-dort#el=f1' }, { s: 2, e: 4, l: 'https://alt.example/board/von-dort#el=fehlt' }]), start = async (id) => (await db.one(`SELECT session->'startView' AS v FROM boards WHERE id = $1`, [id])).v;
  check(JSON.stringify(await start(own.id)) === '{"frame":"f1"}' && (await p.json('GET', `/api/boards/${own.id}/board-notes`)).text === 'Ziel' && !own.skipped.startView && !own.skipped.boardNotes, `Import: Notizen oder Startansicht fehlen → ${JSON.stringify(own.skipped)}`);
  const none = await file({ frame: 'f2' }, 'x', 'x'.repeat(20001));
  check((await start(none.id)) === null && none.skipped.startView === 1 && none.skipped.boardNotes === 1, `Import: Ungültiges nicht genannt → ${JSON.stringify(none.skipped)}`);
  const { runs } = await p.json('GET', `/api/boards/${own.id}/board-notes`);
  check(runs[0].l.endsWith(`/board/${own.id}#el=f1`) && !runs[0].l.includes('alt.example') && runs[1].l === 'https://alt.example/board/von-dort#el=fehlt', `Import: Verweise der Notizen → ${JSON.stringify(runs)}`);
}

/* ---- Dateien: Die Frist beginnt mit dem Wegfall des letzten Verweises ---- */
async function looseFiles({ check, make, db, ownBoard }) {
  const { cleanup, existing } = require('../lib/files'), p = await make('daten-dateien'), { id } = await ownBoard(p, 'Dateien');
  const file = (fid) => db.query(`INSERT INTO board_files (board_id, id, name, mime, size, sha256, data, created_at) VALUES ($1, $2, 'a.pdf', 'application/pdf', 4, 'x', '\\x25504446', now() - interval '30 days')`, [id, fid]);
  // Kennung, mit Stern: vorgemerkt
  const state = async () => (await db.query('SELECT id, loose_since IS NOT NULL AS loose FROM board_files WHERE board_id = $1', [id])).rows.map((r) => r.id + (r.loose ? '*' : '')).sort().join();
  for (const f of ['benutzt', 'verwaist', 'version']) await file(f);
  for (const f of ['benutzt', 'verwaist']) await db.query('INSERT INTO elements (board_id, id, data) VALUES ($1, $2, $3)', [id, `el-${f}`, { id: `el-${f}`, type: 'file', fileId: f }]);
  await db.query(`INSERT INTO board_versions (board_id, name, data) VALUES ($1, 'Stand', $2)`, [id, JSON.stringify([{ id: 'x', type: 'file', fileId: 'version' }])]);
  await cleanup();
  check((await state()) === 'benutzt,version*,verwaist', `Dateien: erstes Aufräumen → ${await state()}`);
  await db.query(`DELETE FROM elements WHERE board_id = $1 AND id = 'el-verwaist'`, [id]);
  await cleanup();
  check((await state()) === 'benutzt,version*,verwaist*', 'Dateien: alte Datei gleich nach dem Wegfall des Verweises gelöscht');
  await db.query(`UPDATE board_files SET loose_since = now() - interval '8 days' WHERE board_id = $1 AND id <> 'benutzt'`, [id]);
  await cleanup();
  check((await state()) === 'benutzt,version*', `Dateien: nach der Frist → ${await state()}`);

  // Anhänge an Karten: Was auf dem Board, in einer Version oder in einem gelöschten Element steht, bleibt
  const { id: cards } = await ownBoard(p, 'Anhänge');
  const attach = (fid) => db.query(`INSERT INTO board_files (board_id, id, name, mime, size, sha256, data, created_at, loose_since) VALUES ($1, $2, 'a.pdf', 'application/pdf', 4, 'x', '\\x25504446', now() - interval '30 days', now() - interval '20 days')`, [cards, fid]);
  const left = async () => (await db.query('SELECT id, loose_since IS NOT NULL AS loose FROM board_files WHERE board_id = $1 ORDER BY id', [cards])).rows.map((r) => r.id + (r.loose ? '*' : '')).join();
  const card = (name, ...fids) => ({ id: name, type: 'card', title: name, ...Object.fromEntries(fids.map((f) => [`af_${f}`, { at: 1, mime: 'application/pdf', name: 'a.pdf', size: 4 }])) });
  for (const f of ['anKarte-1', 'anKarte-2', 'geloescht', 'inVersion', 'unbenutzt', 'woanders-']) await attach(f);
  await db.query('INSERT INTO elements (board_id, id, data) VALUES ($1, $2, $3)', [cards, 'k1', card('k1', 'anKarte-1', 'anKarte-2')]);
  await db.query('INSERT INTO deleted_elements (board_id, id, type, data) VALUES ($1, $2, $3, $4)', [cards, 'k2', 'card', card('k2', 'geloescht')]);
  await db.query('INSERT INTO elements (board_id, id, data) VALUES ($1, $2, $3)', [id, 'k3', card('k3', 'woanders-')]); // gleiche Kennung auf einem anderen Board zählt nicht
  await db.query(`INSERT INTO board_versions (board_id, name, data) VALUES ($1, 'Stand', $2)`, [cards, JSON.stringify([card('k4', 'inVersion')])]);
  await cleanup();
  check((await left()) === 'anKarte-1,anKarte-2,geloescht,inVersion*', `Anhänge an Karten: nach dem Aufräumen → ${await left()}`);
  await db.query(`UPDATE elements SET data = data - 'af_anKarte-2' WHERE board_id = $1 AND id = 'k1'`, [cards]);
  await cleanup();
  check((await left()) === 'anKarte-1,anKarte-2*,geloescht,inVersion*', `Anhänge an Karten: entfernter Anhang → ${await left()}`);
  // Kurz vor dem Aufräumen wieder angehängt, aber noch nicht gespeichert: Die Frist beginnt von vorn
  await db.query(`UPDATE board_files SET loose_since = now() - interval '8 days' WHERE board_id = $1 AND loose_since IS NOT NULL`, [cards]);
  await existing(cards, ['anKarte-2'], { used: true });
  await db.query('DELETE FROM board_versions WHERE board_id = $1', [cards]);
  await cleanup();
  check((await left()) === 'anKarte-1,anKarte-2*,geloescht', `Anhänge an Karten: wieder verwendet → ${await left()}`);
  // Alter Bestand: Unter dem Schlüssel steht kein Anhang. Browser, Server und Datenbank zählen dasselbe.
  const odd = { ...card('k5', 'anKarte-1'), 'af_nurNull-1': null, 'af_nurText-1': 'x', 'af_nurListe1': [1], 'af_nurZahl-1': 3 };
  const named = async (data) => (await db.query('SELECT element_file_ids($1::jsonb) AS id', [JSON.stringify(data)])).rows.map((r) => r.id).join();
  check((await named(odd)) === 'anKarte-1' && (await named([odd, { type: 'file', fileId: 'kachel' }])) === 'kachel,anKarte-1' && require('../lib/sanitize').fileIdsOf(odd).join() === 'anKarte-1', `Anhänge an Karten: Altbestand → ${await named(odd)}`);

  // Nach einem Neustart: Der Versuch, eine gelöschte Karte zurückzuholen, öffnet ihre Datei nicht
  const boards = require('../lib/boards'), { recall } = require('../lib/deleted-elements'), b = await boards.load(cards), file2 = (await existing(cards, ['geloescht'], { used: true })).get('geloescht');
  check(file2.open.join() === 'k2' && b.keptGone.has('k2'), 'Anhänge an Karten: Gegenprobe, Aufbewahrung');
  const tried = [];
  for (const role of ['contributor', 'editor']) {
    (await recall(b, [{ op: 'upsert', el: card('k2', 'geloescht') }], '999999', role))();
    tried.push(!!b.deletedMeta?.has('k2'), boards.mayOpenFile(b, file2, '999999', role));
  }
  check(tried.join() === 'false,false,true,false', `Anhänge an Karten: Versuch öffnet die Datei → ${tried}`);

  // Viele gelöschte Karten und viele Dateien in einer Anfrage: Die gelöschten Elemente werden einmal gelesen
  const { id: big } = await ownBoard(p, 'Viele Anhänge'), names = Array.from({ length: 190 }, (_, i) => `viele-${String(i).padStart(4, '0')}`);
  await db.query(`INSERT INTO board_files (board_id, id, name, mime, size, sha256, data) SELECT $1, i, 'a.pdf', 'application/pdf', 4, 'x', '\\x25504446' FROM unnest($2::text[]) i`, [big, names]);
  const gone = Array.from({ length: 480 }, (_, i) => ({ ...card(`g${i}`, ...Array.from({ length: 20 }, (_, j) => names[(i * 7 + j) % 180])), description: 'x'.repeat(2000) }));
  await db.query(`INSERT INTO deleted_elements (board_id, id, type, data, concealed) SELECT $1, e->>'id', 'card', e, false FROM jsonb_array_elements($2::jsonb) e`, [big, JSON.stringify(gone)]);
  await db.query(`INSERT INTO deleted_elements (board_id, id, type, data, concealed) VALUES ($1, 'zu', 'card', $2, true)`, [big, card('zu', names[185])]);
  const at = Date.now(), found = await existing(big, names, { used: true }), ms = Date.now() - at, plain = await existing(big, names);
  check(found.size === 190 && found.get(names[0]).open.length > 0 && !found.get(names[185]).open.length && found.get(names[0]).open.every((g) => /^g\d+$/.test(g)), 'Anhänge an Karten: offen Gelöschtes falsch erkannt');
  check(plain.size === 190 && [...plain.values()].every((f) => !f.open.length), 'Anhänge an Karten: Abruf liest gelöschte Elemente');
  check(ms < 1500, `Anhänge an Karten: ${ms} ms für viele Kennungen`);
}

/* ---- Einstellungen: alter Stand, mehrere Bereiche, gleichzeitig ---- */
async function adminSettings({ admin, check }) {
  const url = '/api/admin/settings', put = (body) => admin.call('PUT', url, body), read = () => admin.json('GET', url);
  const old = await read(), form = { ...old.branding, banner: 'Aus dem alten Formular' };
  check((await put({ branding: { banner: 'Neu' } })).status === 200, 'Einstellungen: einzelne Angabe ohne Stand');
  const late = await put({ branding: form, stands: old.stands }), without = await put({ branding: form });
  check(late.status === 409 && without.status === 409 && late.text.includes('settings_changed') && (await read()).branding.banner === 'Neu', `Einstellungen: altes Formular → ${late.status} ${without.status}`);
  // Der zweite Bereich ist unzulässig: Auch der erste bleibt, wie er war
  const both = await put({ branding: { banner: 'Halb' }, kerberos: { enabled: true, emailDomain: '' } });
  check(both.status === 400 && (await read()).branding.banner === 'Neu', `Einstellungen: nur teilweise gespeichert → ${both.status}`);
  const pair = await Promise.all([put({ branding: { banner: 'Zugleich' } }), put({ branding: { headerColor: '#ffe066' } })]), now = (await read()).branding;
  check(pair.every((r) => r.status === 200) && now.banner === 'Zugleich' && now.headerColor === '#ffe066', `Einstellungen: gleichzeitig → ${JSON.stringify(now)}`);
  const back = await put({ branding: old.branding, stands: (await read()).stands });
  check(back.status === 200 && (await read()).branding.banner === old.branding.banner, `Einstellungen: Formular mit heutigem Stand → ${back.status}`);
}

/* ---- Gast wechselt den Link, Höchstzahl je Link ---- */
async function guestChange({ admin, check, make, db, ownBoard, Person }) {
  await admin.json('PUT', '/api/admin/settings', { collab: { guestLinks: true } });
  const p = await make('daten-gastgeber'), [one, two] = [await ownBoard(p, 'Gast eins'), await ownBoard(p, 'Gast zwei')];
  const link = async (b) => (await p.json('POST', `${b.url}/guest-links`, { role: 'viewer', days: 7 })).token;
  const [first, second] = [await link(one), await link(two)];
  const visitor = new Person('daten-gast'), join = (who, token, name) => who.call('POST', '/api/guest/join', { token, name, consent: true });
  const guests = async (b) => (await db.query('SELECT u.id FROM users u JOIN guest_links l ON l.id = u.guest_link_id WHERE l.board_id = $1', [b.id])).rows.length;
  check((await join(visitor, first, 'Gast')).status === 200, 'Gastwechsel: Gegenprobe');
  check((await join(visitor, second, 'x')).status === 400 && (await visitor.call('GET', one.url)).status === 200 && (await guests(one)) === 1, 'Gastwechsel: gescheiterter Beitritt nimmt den bisherigen Zugang');
  check((await join(visitor, second, 'Gast')).status === 200 && (await visitor.call('GET', two.url)).status === 200 && (await guests(one)) === 0 && (await guests(two)) === 1, 'Gastwechsel: bisheriges Konto bleibt oder neues fehlt');
  // Noch ein Platz frei, zwei kommen zugleich
  await db.query(`INSERT INTO users (username, display_name, password_hash, role, status, color, guest_link_id, guest_expires_at)
    SELECT 'gast-fuell-' || n, 'Gast', '!', 'guest', 'active', '#4262ff', l.id, l.expires_at FROM guest_links l, generate_series(1, 98) n WHERE l.board_id = $1`, [two.id]);
  const rush = await Promise.all([1, 2].map((n) => join(new Person(`daten-gast-${n}`), second, `Gast ${n}`)));
  check(rush.map((r) => r.status).sort().join() === '200,429' && (await guests(two)) === 100, `Gastlink: Höchstzahl gleichzeitig überschritten → ${rush.map((r) => r.status)}`);
  check((await join(visitor, second, 'Gast')).status === 200 && (await guests(two)) === 100, 'Gastlink: eigenes bisheriges Konto zählt gegen die Höchstzahl');
  await db.query(`DELETE FROM users WHERE username LIKE 'gast-fuell-%'`);
}

/* ---- Anmeldung: Kennwort ändert sich zwischen Prüfung und Sitzung; zweiter Faktor doppelt ---- */
async function signIn({ BASE, check, make, db, Person, PASSWORD }) {
  const auth = require('../lib/auth'), totp = require('../lib/totp'), p = await make('daten-anmeldung');
  const sessions = async () => Number((await db.one('SELECT count(*) AS n FROM sessions WHERE user_id = $1', [p.uid])).n), before = await sessions();
  const seen = auth.seenOf(await db.one(`${auth.SEEN} WHERE u.id = $1`, [p.uid]));
  const start = (s) => auth.createSession({ getHeader() {}, setHeader() {} }, { headers: {}, socket: { remoteAddress: '127.0.0.1' } }, p.uid, { seen: s }).then(() => 'angemeldet', (e) => e.status);
  await db.query('UPDATE users SET password_changed_at = now() WHERE id = $1', [p.uid]);
  check((await start(seen)) === 401 && (await start({ ...auth.seenOf(await db.one(`${auth.SEEN} WHERE u.id = $1`, [p.uid])), role: 'admin' })) === 401 && (await sessions()) === before, 'Anmeldung: Sitzung mit altem Kennwort oder alter Rolle');

  const { secret } = await p.json('POST', '/api/auth/2fa/setup', { password: PASSWORD });
  const code = totp.hotp(secret, Math.floor(Date.now() / 30000)), twice = await Promise.all([1, 2].map(() => p.call('POST', '/api/auth/2fa/enable', { code })));
  const row = await db.one('SELECT totp_enabled, totp_secret FROM users WHERE id = $1', [p.uid]);
  check(twice.filter((r) => r.status === 200).length === 1 && row.totp_enabled && row.totp_secret === secret, `Zweiter Faktor: doppelt aktiviert → ${twice.map((r) => r.status)}`);
  const ask = async (path, body) => {
    const r = await new Person('daten-ticket').call('POST', path, body);
    return { status: r.status, text: r.text };
  };
  const { ticket } = JSON.parse((await ask('/api/auth/login', { login: p.email, password: PASSWORD })).text), mfa = () => ask('/api/auth/login/mfa', { ticket, code: '000' });
  const open = await mfa();
  await db.query('UPDATE users SET password_changed_at = now() WHERE id = $1', [p.uid]);
  const shut = await mfa();
  check(open.status === 401 && !open.text.includes('mfa_expired') && shut.status === 401 && shut.text.includes('mfa_expired'), `Zweiter Faktor: Ticket überlebt den Kennwortwechsel → ${open.text} ${shut.text}`);
}

/* ---- Benutzerverwaltung über SCIM: Das letzte lokale Administrator-Konto bleibt ---- */
async function lastAdmin({ BASE, check, make, db, scimToken }) {
  const off = async (id) => (await fetch(`${BASE}/scim/v2/Users/${id}`, { method: 'PATCH', headers: { Authorization: `Bearer ${scimToken}`, 'Content-Type': 'application/scim+json' },
    body: JSON.stringify({ Operations: [{ op: 'replace', path: 'active', value: false }] }) })).status;
  const extra = [await make('daten-admin-1', 'admin'), await make('daten-admin-2', 'admin')];
  const rush = await Promise.all(extra.map((p) => off(p.uid)));
  check(rush.join() === '200,200', `SCIM: Gegenprobe → ${rush}`);
  const { id: chief } = await db.one(`SELECT id FROM users WHERE email = 'admin@example.org'`);
  // Aus früheren Fällen kann es weitere geben
  const others = (await db.query(`UPDATE users SET status = 'disabled' WHERE role = 'admin' AND status = 'active' AND id <> $1 RETURNING id`, [chief])).rows.map((r) => r.id);
  const last = await off(chief);
  await db.query(`UPDATE users SET status = 'active' WHERE id = ANY($1::bigint[])`, [others]);
  check(last === 409 && (await db.one('SELECT status FROM users WHERE id = $1', [chief])).status === 'active', `SCIM: letztes Administrator-Konto gesperrt → ${last}`);
  check((await off('999999999')) === 404, 'SCIM: unbekanntes Konto');
}

/* ---- Konto mit seinen Boards löschen ---- */
async function removal({ admin, check, make, db, ownBoard }) {
  const p = await make('daten-weg'), made = [await ownBoard(p, 'Weg eins'), await ownBoard(p, 'Weg zwei')];
  const gone = await admin.json('DELETE', `/api/admin/users/${p.uid}?boards=delete`);
  const left = (await db.query('SELECT id FROM boards WHERE id = ANY($1::text[])', [made.map((b) => b.id)])).rows.length;
  check(gone.boards === 2 && gone.boardsLeft === 0 && left === 0, `Konto löschen: Boards bleiben → ${JSON.stringify(gone)}, ${left}`);
  // Eines lässt sich nicht löschen: Das andere verschwindet trotzdem, das Konto auch, und das übrige liegt im Papierkorb
  const q = await make('daten-weg-2'), [stuck, fine] = [await ownBoard(q, 'Weg fest'), await ownBoard(q, 'Weg frei')];
  await db.query(`CREATE FUNCTION probe_stuck() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD.name = 'Weg fest' THEN RAISE EXCEPTION 'probe'; END IF; RETURN OLD; END $$`);
  await db.query('CREATE TRIGGER probe_stuck BEFORE DELETE ON boards FOR EACH ROW EXECUTE FUNCTION probe_stuck()');
  try {
    const some = await admin.json('DELETE', `/api/admin/users/${q.uid}?boards=delete`);
    const rest = (await db.query('SELECT id, owner_id::text AS owner, deleted_at IS NOT NULL AS gone FROM boards WHERE id = ANY($1::text[])', [[stuck.id, fine.id]])).rows;
    check(some.boards === 2 && some.boardsLeft === 1 && rest.length === 1 && rest[0].id === stuck.id && rest[0].gone && rest[0].owner !== q.uid, `Konto löschen: ein Board scheitert → ${JSON.stringify([some, rest])}`);
    check(!(await db.one('SELECT 1 FROM users WHERE id = $1', [q.uid])), 'Konto löschen: Konto bleibt, weil ein Board scheitert');
  } finally {
    await db.query('DROP TRIGGER probe_stuck ON boards');
    await db.query('DROP FUNCTION probe_stuck()');
  }
  await db.query('DELETE FROM boards WHERE id = $1', [stuck.id]);
}

/* ---- Konto löschen durch jemanden, für den selbst eine Aufbewahrung gilt ---- */
async function heldAdmin({ admin, check, make, db, ownBoard }) {
  const boss = await make('daten-gehalten', 'admin'), p = await make('daten-erbe'), [free, held] = [await ownBoard(p, 'Frei'), await ownBoard(p, 'Erfasst')];
  const mine = await admin.json('POST', '/api/admin/holds', { label: 'Person', userId: boss.uid }), other = await admin.json('POST', '/api/admin/holds', { label: 'Board', boardId: held.id });
  const holds = async (id) => (await db.query('SELECT hb.hold_id::text AS h FROM legal_hold_boards hb JOIN legal_holds l ON l.id = hb.hold_id WHERE hb.board_id = $1 AND l.ended_at IS NULL', [id])).rows.map((r) => r.h).join();
  try {
    await boss.json('DELETE', `/api/admin/users/${p.uid}`);
    const owners = (await db.query('SELECT DISTINCT owner_id::text AS o FROM boards WHERE id = ANY($1::text[])', [[free.id, held.id]])).rows.map((r) => r.o).join();
    check(owners === boss.uid && (await holds(free.id)) === '' && (await holds(held.id)) === String(other.id), `Aufbewahrung: beim Löschen eines Kontos übernommen → ${owners}, „${await holds(free.id)}“, „${await holds(held.id)}“`);
    const own = await ownBoard(boss, 'Eigenes');
    check((await holds(own.id)) === String(mine.id), 'Aufbewahrung: eigene neue Boards fehlen danach');
  } finally {
    for (const h of [mine, other]) await admin.json('POST', `/api/admin/holds/${h.id}/end`);
    await admin.json('DELETE', `/api/admin/users/${boss.uid}`);
  }
}

/* ---- Kopien: Ordner nach einem Abbruch, Version als neues Board ---- */
async function copies({ check, make, db, ownBoard }) {
  const p = await make('daten-kopie'), src = await ownBoard(p, 'Quelle', [{ id: 'n', type: 'sticky', x: 0, y: 0, w: 10, h: 10, text: 'n' }]);
  const folder = (await p.json('POST', '/api/folders', { name: 'Kopien' })).id;
  await p.json('PUT', `/api/folders/${folder}/boards/${src.id}`);
  const done = await p.json('POST', `/api/folders/${folder}/duplicate`, {}), marks = async () => (await db.query('SELECT board_id FROM unfinished_copies')).rows.length;
  check(done.copied === 1 && (await marks()) === 0, `Ordner kopieren: Vormerkung bleibt → ${JSON.stringify(done)}`);
  // Der Server endete mittendrin: Unberührte Kopien kommen in den Papierkorb, bearbeitete bleiben, auch wenn sich nur Schlagwörter änderten
  const user = await db.one('SELECT * FROM users WHERE id = $1', [p.uid]), part = () => require('../lib/boards').duplicate(src.id, user, { part: true });
  const [calm, named, tagged] = [await part(), await part(), await part()];
  // Was neben dem Board steht, zählt ebenso als Arbeit daran: Notizen, Sprechernotizen, Teilnehmende, Dateien
  const beside = [await part(), await part(), await part(), await part()], mate = await make('daten-kopie-gast');
  await db.query(`INSERT INTO board_notes (board_id, text) VALUES ($1, 'meins')`, [beside[0]]);
  await db.query(`INSERT INTO slide_notes (board_id, element_id, text) VALUES ($1, 'n', 'meins')`, [beside[1]]);
  await db.query(`INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, 'viewer')`, [beside[2], mate.uid]);
  await db.query(`INSERT INTO board_files (board_id, id, name, mime, size, sha256, data) VALUES ($1, 'datei', 'a.pdf', 'application/pdf', 4, 'x', '\\x25504446')`, [beside[3]]);
  await p.json('PATCH', `/api/boards/${named}`, { name: 'Weitergearbeitet' });
  await p.json('PUT', `/api/boards/${tagged}/tags`, { tags: ['meins'] });
  // Beim Start eines Servers ist nichts Ungespeichertes offen, hier schon: Der Server in seinem eigenen Prozess speichert den Namen verzögert
  check(await until(async () => (await db.one('SELECT name FROM boards WHERE id = $1', [named])).name === 'Weitergearbeitet'), 'Ordner kopieren: Name nicht gespeichert');
  await require('../lib/folder-copy').tidy();
  const state = Object.fromEntries((await db.query('SELECT id, deleted_at IS NOT NULL AS gone FROM boards WHERE id = ANY($1::text[])', [[calm, named, tagged, src.id]])).rows.map((r) => [r.id, r.gone]));
  check((await marks()) === 0 && state[calm] === true && state[named] === false && state[tagged] === false && state[src.id] === false, `Ordner kopieren: Aufräumen nach einem Abbruch → ${JSON.stringify([state[calm], state[named], state[tagged], state[src.id]])}`);
  const lost = (await db.query('SELECT id FROM boards WHERE id = ANY($1::text[]) AND deleted_at IS NOT NULL', [beside])).rows.map((r) => beside.indexOf(r.id));
  check(lost.length === 0, `Ordner kopieren: Kopie mit Notizen, Teilnehmenden oder Dateien verworfen → ${lost}`);
  check((await p.json('GET', '/api/trash')).boards.some((b) => b.id === calm), 'Ordner kopieren: Kopie fehlt im Papierkorb');
  await p.json('PUT', `${src.url}/tags`, { tags: ['Wichtig'] });
  const vid = (await p.json('POST', `${src.url}/versions`, { label: 'Stand' })).id, next = (await p.json('POST', `${src.url}/versions/${vid}/copy`, {})).id;
  const row = await db.one('SELECT tags, (SELECT count(*)::int FROM elements e WHERE e.board_id = b.id) AS n FROM boards b WHERE id = $1', [next]);
  check(row?.n === 1 && row.tags.join() === 'Wichtig', `Version als neues Board → ${JSON.stringify(row)}`);
  const rich = await p.json('POST', '/api/boards', { name: 'Reich', elements: [{ id: 'f1', type: 'frame', x: 0, y: 0, w: 100, h: 100 }], startView: { frame: 'f1' }, boardNotes: { text: 'Ablauf' } });
  await db.query(`INSERT INTO board_versions (board_id, name, data) VALUES ($1, 'Stand', $2)`, [rich.id, JSON.stringify([{ id: 'f1', type: 'frame', x: 0, y: 0, w: 100, h: 100, stage: 'done', reactions: { '👍': { [p.uid]: 'Anna' } } },
    { id: 'k1', type: 'comment', x: 0, y: 0, thread: [{ id: 'm1', name: 'Anna', text: 'ja', ts: 1, reactions: { '👍': { [p.uid]: 'Anna' } } }] }])]);
  const rv = (await db.one('SELECT id FROM board_versions WHERE board_id = $1 ORDER BY id DESC LIMIT 1', [rich.id])).id, copy = (await p.json('POST', `/api/boards/${rich.id}/versions/${rv}/copy`, {})).id;
  const got = await db.one(`SELECT session->'startView' AS start, (SELECT text FROM board_notes n WHERE n.board_id = b.id) AS notes, (SELECT string_agg(data::text, ' ') FROM elements e WHERE e.board_id = b.id) AS els FROM boards b WHERE id = $1`, [copy]);
  check(got.start?.frame === 'f1' && got.notes === 'Ablauf' && /"k1"/.test(got.els) && !/reactions|stage/.test(got.els), `Version als neues Board: Inhalt → ${JSON.stringify(got)}`);
}

/* ---- Schlagwörter gleichzeitig ergänzt ---- */
async function tagsTogether({ check, make, db, ownBoard }) {
  const p = await make('daten-schlagwort'), { id } = await ownBoard(p, 'Schlagwörter'), words = ['eins', 'zwei', 'drei', 'vier'];
  const all = await Promise.all(words.map((w) => p.call('POST', '/api/boards/bulk', { ids: [id], action: 'tags', add: [w] })));
  const { tags } = await db.one('SELECT tags FROM boards WHERE id = $1', [id]);
  check(all.every((r) => r.status === 200) && [...tags].sort().join() === [...words].sort().join(), `Schlagwörter: gleichzeitig ergänzt → ${all.map((r) => r.status)} ${tags}`);
}

/* ---- App-Kennwort einer Nextcloud: Der Widerruf bleibt vorgemerkt, bis er gelingt ---- */
async function revokes({ admin, check, make, db }) {
  const { fakeCloud } = require('./fake-cloud'), secret = `MARKE-${crypto.randomBytes(6).toString('hex')}`;
  const fake = await fakeCloud({ name: 'nextcloud.test', users: { widerruf: { password: secret, home: 'widerruf', files: {} } } });
  const set = (cloudFiles) => admin.json('PUT', '/api/admin/settings', { collab: { cloudFiles } });
  try {
    await set(true);
    const { id } = await admin.json('POST', '/api/admin/cloud-servers', { kind: 'nextcloud', name: 'Widerruf', baseUrl: fake.url, internal: true }), p = await make('daten-cloud');
    await p.json('POST', `/api/cloud/${id}/login`, {});
    for (const k of fake.pending.keys()) fake.pending.set(k, { login: 'widerruf', password: secret });
    const rows = async () => (await db.query('SELECT * FROM cloud_revokes')).rows;
    check((await p.json('POST', `/api/cloud/${id}/login/check`, {})).connected === true && (await rows()).length === 0, 'Widerruf: Gegenprobe Anmeldung');
    fake.answer = (req, res) => {
      res.writeHead(503);
      res.end();
      return true;
    };
    await p.json('DELETE', `/api/cloud/${id}`);
    const kept = await rows();
    check(kept.length === 1 && !JSON.stringify(kept).includes(secret) && !JSON.stringify(kept).includes('widerruf') && !fake.revoked.length, `Widerruf: nicht oder im Klartext vorgemerkt → ${kept.length}`);
    // Auch ohne den Server in der Liste
    await admin.json('DELETE', `/api/admin/cloud-servers/${id}`);
    fake.answer = null;
    await db.query('UPDATE cloud_revokes SET due_at = now()');
    await set(false);
    check(await until(async () => fake.revoked.includes('widerruf') && (await rows()).length === 0), 'Widerruf: später nicht nachgeholt');
  } finally {
    await set(false);
    await fake.close();
  }
}

/* ---- Verwaltungslisten: seitenweise, Suche auf dem Server ---- */
async function longLists({ admin, check, make, ownBoard }) {
  const people = [await make('daten-seite-a'), await make('daten-seite-b'), await make('daten-seite-c')], [p] = people;
  for (const n of ['100% Seite', 'Seite zwei', 'Seite drei']) await ownBoard(p, `Seitenprobe ${n}`);
  for (const [url, q, name] of [['/api/admin/users', 'daten-seite-', (x) => String(x.id)], ['/api/admin/boards', 'Seitenprobe ', (x) => x.id]]) {
    const page = (offset, term = q) => admin.json('GET', `${url}?q=${encodeURIComponent(term)}&limit=2&offset=${offset}`), [one, two] = [await page(0), await page(2)];
    check(one.total === 3 && one.items.length === 2 && two.items.length === 1 && new Set([...one.items, ...two.items].map(name)).size === 3, `Verwaltung: ${url} seitenweise → ${one.total} ${one.items.length} ${two.items.length}`);
    check((await page(0, `${q}%`)).total === 0 && (await page(0, 'gibt-es-nicht')).items.length === 0, `Verwaltung: ${url} sucht wörtlich`);
    check((await p.call('GET', `${url}?q=x`)).status === 403, `Verwaltung: ${url} ohne Rechte offen`);
  }
  check((await admin.json('GET', '/api/admin/boards?q=100%25%20Seite')).total === 1, 'Verwaltung: Prozentzeichen im Namen nicht gefunden');
  const spaces = await admin.json('GET', '/api/admin/workspaces?limit=1');
  check(Array.isArray(spaces.items) && spaces.items.length <= 1 && Number.isInteger(spaces.total) && (await p.call('GET', '/api/admin/workspaces')).status === 403, 'Verwaltung: Arbeitsbereiche');
}

/* ---- Je Konto bleiben die neuesten Sitzungen ---- */
async function manySessions({ check, make, login, Person, db }) {
  const p = await make('daten-sitzungen');
  await db.query(`INSERT INTO sessions (token_hash, user_id, expires_at, created_at) SELECT 'probe-' || $1::text || '-' || n, $1::bigint, now() + interval '1 day', now() - interval '1 hour' - n * interval '1 minute' FROM generate_series(1, 250) n`, [p.uid]);
  const next = await login(new Person('daten-sitzungen-2'), p.email);
  const { n, oldest } = await db.one(`SELECT count(*)::int AS n, count(*) FILTER (WHERE token_hash = 'probe-' || $1::text || '-250')::int AS oldest FROM sessions WHERE user_id = $1::bigint`, [p.uid]);
  check(n === 200 && oldest === 0 && (await next.call('GET', '/api/boards')).status === 200 && (await p.call('GET', '/api/boards')).status === 200, `Sitzungen je Konto → ${n}`);
}

const store = (db, board, el) => db.query('UPDATE elements SET data = $3::jsonb WHERE board_id = $1 AND id = $2', [board, el.id, JSON.stringify(el)]);
const box = (id, o = {}) => ({ id, type: 'sticky', x: 0, y: 0, w: 10, h: 10, text: id, ...o });

/* ---- Suche: Aus langen Inhalten kommt nur das Stück um die Fundstelle ---- */
async function excerpts({ check, make, db, ownBoard }) {
  const p = await make('daten-suche'), filler = 'Füllwort '.repeat(3000), { id } = await ownBoard(p, 'Langes', ['lang', 'tabelle', 'verlauf', 'dokument', 'kurz'].map((x) => box(x)));
  await store(db, id, box('lang', { text: `${filler}Nadelkissen ${filler}` }));
  await store(db, id, { ...box('tabelle'), type: 'table', text: undefined, rows: 40, cols: 2, cells: Array.from({ length: 40 }, (_, i) => [`Zeile ${i}`, i === 33 ? 'im Nadelkissen steckt es' : 'x'.repeat(500)]) });
  await store(db, id, { id: 'verlauf', type: 'comment', x: 0, y: 0, thread: Array.from({ length: 60 }, (_, i) => ({ id: 'm' + i, uid: p.uid, text: i === 41 ? `${filler}Nadelkissen am Ende` : 'x'.repeat(1500) })) });
  await store(db, id, { ...box('dokument'), type: 'doc', text: undefined, title: 'Bericht', body: { text: `${filler}Nadelkissen${filler}`, runs: [] } });
  await store(db, id, box('kurz', { text: 'Nadelkissen' }));
  const user = await db.one('SELECT * FROM users WHERE id = $1', [p.uid]), hit = (await require('../lib/search').search(user, 'nadelkissen')).boards.find((b) => b.id === id);
  const text = Object.fromEntries((hit?.items || []).map((x) => [x.id, x.text]));
  check(hit?.total === 5 && Object.keys(text).length === 5 && Object.values(text).every((t) => /nadelkissen/i.test(t) && t.length <= 165), `Suche: Ausschnitte → ${JSON.stringify(text)}`);
  check(text.lang?.startsWith('…') && text.lang.endsWith('…') && text.kurz === 'Nadelkissen' && text.verlauf?.endsWith('am Ende') && text.tabelle === 'im Nadelkissen steckt es', `Suche: Ränder der Ausschnitte → ${JSON.stringify(text)}`);
}

/* ---- Meldungen und Prüfungen über nicht geladene Boards: dasselbe Urteil wie geladen, ohne zu laden ---- */
async function coldBoards({ check, make, db, ownBoard }) {
  const boards = require('../lib/boards'), { look } = require('../lib/cold-boards');
  const p = await make('daten-kalt'), mate = await make('daten-kalt-2');
  const { id } = await ownBoard(p, 'Kalt', ['zu', 'drin', 'draussen', 'fremd', 'eigen', 'linie', 'unter'].map((x) => box(x)));
  for (const el of [{ ...box('zu', { w: 400, h: 300 }), type: 'frame', text: undefined, concealed: true }, box('drin', { x: 50, y: 50 }), box('draussen', { x: 900 }), box('fremd', { x: 950, priv: p.uid }), box('eigen', { x: 950, priv: mate.uid }),
    { id: 'linie', type: 'connector', from: { id: 'drin' }, to: { id: 'draussen' } }, { ...box('unter', { x: 20, y: 20, w: 100, h: 100 }), type: 'frame', text: undefined }]) await store(db, id, el);
  const ids = ['zu', 'drin', 'draussen', 'fremd', 'eigen', 'linie', 'unter', 'gibtsnicht'], size = boards.cache.size, had = boards.cache.has(id);
  const verdict = (b) => JSON.stringify([p, mate].flatMap((who) => ids.map((x) => ['viewer', 'editor', 'owner'].map((role) => [boards.canSeeElement, boards.canReview].map((may) => (b.elements.has(x) ? may(b, b.elements.get(x), who.uid, role) : null))))));
  const cold = verdict((await look(new Map([[id, ids], ['gibtesnicht', ['x']]]))).get(id));
  check(!had && boards.cache.size === size && !boards.cache.has(id), 'Nicht geladene Boards: für eine Meldung geladen');
  const warm = verdict(await boards.load(id));
  boards.forget(id);
  check(cold === warm && cold.includes('false') && cold.includes('true'), `Nicht geladene Boards: anderes Urteil als geladen\n${cold}\n${warm}`);
}

/* ---- Bis wohin ein Board gespeichert ist, steht in der Datenbank und überdauert das Laden ---- */
async function savedStands({ check, make, db, ownBoard }) {
  const boards = require('../lib/boards'), p = await make('daten-stand'), { id } = await ownBoard(p, 'Stand', [box('n')]);
  const save = async (n) => {
    const b = await boards.load(id), stand = { epoch: b.epoch, seq: b.seq + n };
    b.elements.set('n', { ...b.elements.get('n'), text: `Stand ${n}` });
    b.dirty.add('n');
    b.seq += n;
    await boards.flushBoard(id);
    boards.forget(id);
    return stand;
  };
  const all = [await save(1), await save(2), await save(3)], b = await boards.load(id), more = { ...all[0], seq: all[0].seq + 1 };
  check(all.every((x) => boards.holdsStand(b, x)) && !boards.holdsStand(b, more) && b.elements.get('n').text === 'Stand 3', `Gespeicherter Stand nach dem Laden: ${JSON.stringify([all, b.saves])}`);
  for (let i = 0; i < 20; i++) await save(1);
  const { rows: [row] } = await db.query('SELECT jsonb_array_length(saves) AS n FROM boards WHERE id = $1', [id]);
  check(row.n === 20 && !boards.holdsStand(await boards.load(id), all[0]), `Gespeicherte Stände begrenzt: ${row.n}`);
  boards.forget(id);
}

/* ---- Verlauf in Stapeln, Umfang einer Kopie, Dateien älterer Versionen ---- */
async function bulkWrites({ check, make, db, ownBoard }) {
  const p = await make('daten-stapel'), { id, url } = await ownBoard(p, 'Stapel', [box('n')]), activity = require('../lib/activity');
  const actor = { userId: p.uid, name: 'Stapel', color: '#123456' }, rows = async () => (await db.query(`SELECT user_id::text AS uid, element_id, label, count FROM board_activity WHERE board_id = $1 AND element_id LIKE 'v%' ORDER BY id`, [id])).rows;
  for (let i = 0; i < 1200; i++) activity.record(id, actor, 'changed', box('v' + i));
  await activity.flush(id);
  const first = await rows();
  check(first.length === 1200 && first.every((r, i) => r.element_id === 'v' + i && r.label === r.element_id && r.uid === p.uid && r.count === 1), `Verlauf: in Stapeln angelegt → ${first.length}`);
  for (let i = 0; i < 1200; i += 2) activity.record(id, actor, 'changed', box('v' + i, { text: 'neu' }));
  await activity.flush(id);
  const second = await rows();
  check(second.length === 1200 && second.every((r, i) => (i % 2 ? r.count === 1 && r.label !== 'neu' : r.count === 2 && r.label === 'neu')), 'Verlauf: in Stapeln fortgeschrieben');
  // Ein Konto, das es nicht mehr gibt, und ein gelöschtes Board halten nichts auf
  activity.record(id, { ...actor, userId: '999999999' }, 'changed', box('w1'));
  activity.record('gibtesnicht', actor, 'changed', box('w2'));
  await activity.flush();
  check((await db.one(`SELECT user_id, user_name FROM board_activity WHERE board_id = $1 AND element_id = 'w1'`, [id]))?.user_id === null, 'Verlauf: gelöschtes Konto');

  const { laneFor } = require('../lib/copy-queue'), files = require('../lib/files');
  const vid = (await p.json('POST', `${url}/versions`, { label: 'Stand' })).id;
  check((await laneFor(id)) === 'small' && (await laneFor(id, { versionId: vid })) === 'small' && (await laneFor(id, { files: false })) === 'small', 'Kopie: kleines Board');
  await db.query(`INSERT INTO board_files (board_id, id, name, mime, size, sha256, data) VALUES ($1, 'gross', 'a.pdf', 'application/pdf', 30000000, 'x', '\\x25504446')`, [id]);
  check((await laneFor(id)) === 'large' && (await laneFor(id, { files: false })) === 'small', 'Kopie: Dateien zählen zum Umfang');
  await db.query(`DELETE FROM board_files WHERE board_id = $1 AND id = 'gross'`, [id]);
  const copies = await Promise.all([1, 2, 3, 4].map(() => p.call('POST', `${url}/duplicate`, {})));
  check(copies.every((r) => r.status < 300), `Kopie: vier zugleich → ${copies.map((r) => r.status)}`);

  // Beim Speichern erfasst sie ein Trigger, bei Versionen von vor der Umstellung der laufende Server
  const shown = async () => (await db.one('SELECT file_ids FROM board_versions WHERE id = $1', [vid])).file_ids;
  await db.query('UPDATE board_versions SET data = $2::jsonb WHERE id = $1', [vid, JSON.stringify([{ id: 'a', type: 'file', fileId: 'eins' }, { id: 'b', type: 'file', fileId: 'zwei' }, { id: 'c', type: 'file', fileId: 'eins' }, { id: 'd', fileId: 7 }])]);
  const saved = await shown();
  await db.query('UPDATE board_versions SET file_ids = NULL WHERE id = $1', [vid]);
  check((await shown()) === null && (await files.listVersionFiles(0)) >= 1, 'Dateien der Versionen: nichts nachgetragen');
  const later = await shown();
  check([saved, later].every((x) => [...(x || [])].sort().join() === 'eins,zwei'), `Dateien der Versionen → ${saved} | ${later}`);
}

/* ---- Vorlagen: Zahl der Elemente ohne Auspacken, Inhalt unverändert ---- */
async function savedTemplates({ check, make, db }) {
  const p = await make('daten-vorlage'), els = Array.from({ length: 7 }, (_, i) => box('t' + i, { text: `Notiz „${i}“ \\ "x"` }));
  await p.json('POST', '/api/templates', { name: 'Sieben "Zettel"', elements: els });
  const user = await db.one('SELECT * FROM users WHERE id = $1', [p.uid]), t = (await require('../lib/templates').list(user)).find((x) => x.name === 'Sieben "Zettel"');
  const got = t && await p.json('GET', `/api/templates/${t.id}`);
  check(t?.elementCount === 7 && got?.elementCount === 7 && got.name === t.name && got.elements.map((e) => e.text).join('|') === els.map((e) => e.text).join('|'), `Vorlagen → ${JSON.stringify(got)?.slice(0, 300)}`);
  check((await (await make('daten-vorlage-2')).call('GET', `/api/templates/${t?.id}`)).status === 404, 'Vorlagen: fremde lesbar');
  const many = (n) => Array.from({ length: n }, (_, i) => box('g' + i)), big = await p.call('POST', '/api/templates', { name: 'Zu groß', elements: many(5001) });
  const full = await p.call('POST', '/api/templates', { name: 'Voll', elements: [...many(4999), { type: 'gibt es nicht' }] });
  check(big.status === 413 && full.status === 201 && full.data.skipped.invalid === 1 && (await p.json('GET', `/api/templates/${full.data.id}`)).elementCount === 4999, `Vorlagen: Grenze → ${big.status}, ${full.status} ${JSON.stringify(full.data)?.slice(0, 200)}`);
}

/* ---- Prüfungen: Obergrenze je Board ---- */
async function manyReviews({ check, make, db, ownBoard }) {
  const p = await make('daten-pruefung'), mate = await make('daten-pruefer'), { id, url } = await ownBoard(p, 'Prüfungen', [{ id: 'f', type: 'frame', x: 0, y: 0, w: 100, h: 100, title: 'F' }]);
  await db.query(`INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, 'editor')`, [id, mate.uid]);
  await db.query(`INSERT INTO reviews (board_id, element_id, created_by) SELECT $1, 'weg' || n, $2 FROM generate_series(1, 200) n`, [id, p.uid]);
  const ask = () => p.call('POST', `${url}/reviews`, { elementId: 'f', reviewers: [mate.uid] }), full = await ask();
  await db.query(`DELETE FROM reviews WHERE board_id = $1 AND element_id = 'weg7'`, [id]);
  const fits = await ask();
  check(full.status === 409 && fits.status < 300, `Prüfungen: Obergrenze → ${full.status} ${fits.status} ${fits.text.slice(0, 200)}`);
}

/* ---- Konto löschen: Entscheidungen, Teams und Einladungen ---- */
async function leaving({ admin, check, make, db, ownBoard }) {
  const p = await make('daten-geht-chef'), stays = await make('daten-geht-bleibt'), goes = await make('daten-geht-weg'), old = await make('daten-geht-gesperrt'), ext = await make('daten-geht-extern');
  const { id, url } = await ownBoard(p, 'Prüfungen und Konten', ['f', 'g', 'h'].map((n, i) => ({ id: n, type: 'frame', x: i * 500, y: 0, w: 100, h: 100, title: n })));
  for (const m of [stays, goes]) await db.query(`INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, 'editor')`, [id, m.uid]);
  const all = async () => Object.fromEntries((await p.json('GET', `${url}/reviews`)).reviews.map((r) => [r.elementId, r]));
  for (const [elementId, reviewers] of [['f', [stays.uid, goes.uid]], ['g', [stays.uid, goes.uid]], ['h', [goes.uid]]]) await p.json('POST', `${url}/reviews`, { elementId, reviewers, note: 'Hinweis ' + elementId });
  const ids = Object.fromEntries(Object.entries(await all()).map(([k, r]) => [k, r.id]));
  const decide = (who, el, decision, comment = '') => who.json('POST', `${url}/reviews/${ids[el]}/decision`, { decision, comment });
  // Unter Aufbewahrung: Auch die ersetzte Entscheidung und der ersetzte Hinweis bleiben zurück, erneutes Vorlegen sichert nichts doppelt
  const hold = await admin.json('POST', '/api/admin/holds', { label: 'Prüfung', boardId: id });
  const kept = async () => (await db.query(`SELECT meta::text AS m FROM legal_archive WHERE board_id = $1 AND kind = 'review' ORDER BY id`, [id])).rows.map((r) => r.m);
  // Zu Langes wird abgelehnt, nicht still gekürzt
  const status = (who, path, body) => who.json('POST', `${url}/reviews${path}`, body).then(() => 200, (e) => e.message);
  for (const [who, path, body] of [[goes, `/${ids.f}/decision`, { decision: 'rejected', comment: 'x'.repeat(2001) }], [p, `/${ids.g}/restart`, { note: 'x'.repeat(2001) }]]) check(/zu lang/.test(await status(who, path, body)), `Prüfung: zu langer Text angenommen (${path})`);
  await decide(goes, 'f', 'rejected', 'erster Grund');
  await decide(goes, 'f', 'approved');
  await decide(goes, 'f', 'rejected', 'zweiter Grund');
  await p.json('POST', `${url}/reviews/${ids.g}/restart`, { note: 'neuer Hinweis' });
  const list = await kept();
  check(list.length === 3 && list[0].includes('erster Grund') && list[2].includes('Hinweis g') && !list[2].includes('neuer Hinweis'), `Aufbewahrung: ersetzte Entscheidung → ${list.join(' | ')}`);
  await decide(goes, 'g', 'rejected', 'Runde eins');
  await p.json('POST', `${url}/reviews/${ids.g}/restart`, {});
  check((await kept()).length === 3, 'Aufbewahrung: Runde doppelt gesichert');
  await admin.json('POST', `/api/admin/holds/${hold.id}/end`);
  for (const el of ['f', 'g']) await decide(stays, el, 'approved');
  await decide(goes, 'h', 'rejected', 'allein');

  // Teams: verwaltet von der gelöschten Person, daneben ein gesperrtes älteres Mitglied und ein aktives bzw. nur eine externe Person
  await db.query(`UPDATE users SET status = 'disabled' WHERE id = $1`, [old.uid]);
  const team = async (name, members) => {
    const { id: tid } = await db.one('INSERT INTO teams (name) VALUES ($1) RETURNING id', [name]);
    for (const [i, [m, role]] of members.entries()) await db.query(`INSERT INTO team_members (team_id, user_id, role, added_at) VALUES ($1, $2, $3, now() - make_interval(days => $4))`, [tid, m.uid, role, 100 - i]);
    return String(tid);
  };
  const next = await team('Mit Nachfolge', [[old, 'admin'], [goes, 'admin'], [stays, 'member']]), taken = await team('Nur Externe', [[goes, 'admin'], [ext, 'external']]);
  for (const col of ['board_id', 'team_id']) await db.query(`INSERT INTO pending_invites (email, ${col}, role, invited_by, token_hash, expires_at) VALUES ('daten-geht-neu@example.org', $1, $2, $3, $4, now() + interval '20 days')`, [col === 'board_id' ? id : next, col === 'board_id' ? 'viewer' : 'member', goes.uid, 'geht-' + col]);

  await admin.json('DELETE', `/api/admin/users/${goes.uid}`);
  const r = await all(), show = (list) => list.map((x) => `${x.id === null ? '-' : 'da'}:${x.name}:${x.decision}:${x.comment}`).sort().join();
  const gone = (what) => `-:daten-geht-weg:rejected:${what}`, yes = 'da:daten-geht-bleibt:approved:';
  check(r.f.status === 'rejected' && show(r.f.people) === [gone('zweiter Grund'), yes].join(), `Konto löschen: Ablehnung → ${r.f.status} ${show(r.f.people)}`);
  check(r.g.status === 'approved' && show(r.g.people) === yes && show(r.g.rounds[0].people).startsWith(gone('Runde eins')), `Konto löschen: offener Eintrag und frühere Runde → ${r.g.status} ${show(r.g.people)} ${JSON.stringify(r.g.rounds)}`);
  check(r.h.status === 'rejected' && (await p.call('POST', `${url}/reviews/${ids.h}/restart`, {})).status === 409, `Konto löschen: einzige prüfende Person → ${r.h.status}`);
  const again = await p.call('POST', `${url}/reviews/${ids.f}/restart`, {}), f = (await all()).f;
  check(again.status === 200 && f.status === 'open' && f.people.length === 1 && show(f.rounds[0].people).includes(gone('zweiter Grund')), `Konto löschen: erneut vorlegen → ${again.status} ${JSON.stringify(f)}`);
  const roles = async (tid) => (await db.query(`SELECT u.email, m.role FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = $1 AND m.role = 'admin' AND u.status = 'active'`, [tid])).rows.map((x) => x.email).join();
  check((await roles(next)) === stays.email && (await roles(taken)) === 'admin@example.org', `Konto löschen: Verwaltung der Teams → ${await roles(next)} ${await roles(taken)}`);
  const noted = (await admin.json('GET', '/api/admin/audit?event=team_role_changed')).entries.some((e) => String(e.details?.team) === taken && e.details.reason === 'account');
  check(noted, 'Konto löschen: übernommenes Team fehlt im Protokoll');
  check(!(await db.query(`SELECT 1 FROM pending_invites WHERE email = 'daten-geht-neu@example.org'`)).rows.length, 'Konto löschen: Einladungen bleiben');
  await db.query(`INSERT INTO pending_invites (email, board_id, role, token_hash, expires_at) VALUES ('daten-geht-alt@example.org', $1, 'viewer', 'geht-alt', now() + interval '20 days')`, [id]);
  await require('../lib/invites').cleanup();
  check(!(await db.query(`SELECT 1 FROM pending_invites WHERE email = 'daten-geht-alt@example.org'`)).rows.length, 'Einladung eines früher gelöschten Kontos bleibt');
}

/* ---- Fristen: Papierkorb, Benachrichtigungen, Zugriffsanfragen ---- */
async function dueDates({ check, make, db, ownBoard }) {
  const boards = require('../lib/boards'), { HOURLY } = require('../lib/setup');
  const p = await make('daten-frist'), asks = await make('daten-frist-2'), [due, fresh, back] = [await ownBoard(p, 'Fällig'), await ownBoard(p, 'Noch nicht'), await ownBoard(p, 'Zurück')];
  await db.query(`UPDATE boards SET deleted_at = now() - interval '31 days' WHERE id = $1`, [due.id]);
  await db.query(`UPDATE boards SET deleted_at = now() - interval '29 days' WHERE id = $1`, [fresh.id]);
  const done = [await boards.remove(due.id, { trashed: 30 }), await boards.remove(fresh.id, { trashed: 30 }), await boards.remove(back.id, { trashed: 0 })];
  check(done.join() === 'true,false,false' && (await p.call('GET', back.url)).status === 200 && (await p.call('POST', `/api/trash/${due.id}/restore`)).status === 404, `Papierkorb: nur Fälliges → ${done}`);
  for (const days of [91, 89]) await db.query(`INSERT INTO notifications (user_id, board_id, kind, element_id, created_at) VALUES ($1, $2, 'mention', $3, now() - make_interval(days => $4))`, [p.uid, back.id, 'frist' + days, days]);
  for (const [who, days] of [[p, 31], [asks, 29]]) await db.query(`INSERT INTO access_requests (board_id, user_id, role, created_at) VALUES ($1, $2, 'viewer', now() - make_interval(days => $3))`, [back.id, who.uid, days]);
  for (const [name, step] of HOURLY) if (['Benachrichtigungen', 'Zugriffsanfragen'].includes(name)) await step();
  const left = [...(await db.query(`SELECT element_id AS x FROM notifications WHERE element_id LIKE 'frist%'`)).rows, ...(await db.query('SELECT user_id::text AS x FROM access_requests WHERE board_id = $1', [back.id])).rows].map((r) => r.x).join();
  check(left === `frist89,${asks.uid}`, `Fristen: übrig → ${left}`);
}

/* ---- Tabellen gemeinsam umbauen, über die echten Aufrufe: Der Absender erfährt im Live-Stream sein Paket, nach dem Entladen gilt Altes nicht mehr ---- */
async function rebuilt({ check, make, ownBoard }) {
  const [a, b] = [await make('daten-umbau-a'), await make('daten-umbau-b')];
  const { id, url } = await ownBoard(a, 'Umbauen', [{ id: 't', type: 'table', x: 0, y: 0, w: 300, h: 200, z: 1, rows: 3, cols: 2, cells: [['a', ''], ['b', ''], ['c', '']] }]);
  await a.json('POST', `${url}/members`, { email: b.email, role: 'editor', notify: false });
  const key = () => `umbau${crypto.randomBytes(6).toString('hex')}`;
  const connect = async (p, client = key()) => {
    const r = await p.json('GET', `${url}/events?client=${client}&transport=poll`);
    return { p, client, channel: r.channel, hello: r.messages.find((m) => m.type === 'hello') };
  };
  const read = async (c) => (await c.p.json('GET', `${url}/poll?client=${c.client}&channel=${c.channel}`)).messages;
  const post = (c, packet, ...ops) => c.p.json('POST', `${url}/ops`, { clientId: c.client, packet, ops });
  const insert = (at, sb, opId) => ({ op: 'tstruct', id: 't', action: 'insertRows', at, count: 1, sb, opId });
  const one = await connect(a), two = await connect(b), packet = key();
  const r = await post(one, packet, insert(1, one.hello.seq, 'u1'));
  const [mine, theirs] = [await read(one), await read(two)];
  check(mine.some((m) => m.type === 'took' && m.packet === packet && m.seq === r.seq), `Umbau: Der Absender erfährt sein Paket nicht → ${JSON.stringify(mine)}`);
  check(theirs.some((m) => m.ops?.some((o) => o.op === 'tstruct')) && !JSON.stringify(theirs).includes(packet), `Umbau: andere → ${JSON.stringify(theirs)}`);
  const again = (await connect(a, one.client)).hello;
  check(again.took.join() === packet && again.structs[0]?.id === 't' && again.structs[0].list[0].own === 'u1' && again.structFrom > 0, `Umbau: Begrüßung → ${JSON.stringify([again.took, again.structs, again.structFrom])}`);
  // Fällt ein Teil des Pakets schon vor dem Übernehmen weg, gilt es nicht als ganz übernommen, das zur Tabelle aber schon
  const part = key(), third = await connect(a);
  await post(third, part, insert(1, third.hello.seq, 'u2'), { op: 'patch', id: 'gibtEsNicht', set: { x: 1 }, unset: [] });
  const half = await read(third);
  check(half.some((m) => m.type === 'took' && !m.packet && m.part === part && m.tables.join() === 't' && !m.undone.length) && (await connect(a, third.client)).hello.took.some((x) => x.part === part), `Umbau: unvollständiges Paket → ${JSON.stringify(half)}`);
  // Neu geladen (hier über den Papierkorb): Eine Zelländerung von davor trifft keine Zelle
  const before = two.hello.seq;
  await a.json('DELETE', url);
  await a.json('POST', `/api/trash/${id}/restore`);
  const late = await connect(b), no = await post(late, key(), { op: 'tpatch', id: 't', cells: [[1, 1, 'FALSCH']], sb: before, opId: 'u3' });
  const text = JSON.stringify((await connect(a)).hello.board.elements);
  check(no.blocked === 'tableChanged' && !text.includes('FALSCH') && late.hello.structFrom > before, `Umbau: nach dem Laden → ${JSON.stringify([no.blocked, late.hello.structFrom, before])}`);
}

/* ---- Wer als zuständig eingetragen wird, erfährt es; Verborgenes und Abgeschaltetes meldet nichts ---- */
async function assigned({ check, make, db, ownBoard }) {
  const lead = await make('daten-zust-chef'), [a, b, out] = [await make('daten-zust-a'), await make('daten-zust-b'), await make('daten-zust-fremd')];
  const { id, url } = await ownBoard(lead, 'Zuständig', [{ id: 'zu', type: 'frame', x: 5000, y: 0, w: 900, h: 900, title: 'Zu', concealed: true, z: 1 }]);
  for (const p of [a, b]) await lead.json('POST', `${url}/members`, { email: p.email, role: 'editor', notify: false });
  // Je Schritt neu verbinden: Zwischen den Schritten wird länger gewartet, als eine Verbindung ohne Abruf besteht
  const ops = async (...list) => {
    const client = `daten${crypto.randomBytes(6).toString('hex')}`;
    await lead.call('GET', `${url}/events?client=${client}&transport=poll`);
    return lead.json('POST', `${url}/ops`, { clientId: client, ops: list });
  };
  const card = (cid, x, set) => ({ op: 'upsert', el: { id: cid, type: 'card', x, y: 10, w: 300, h: 140, z: 1, title: `Karte ${cid}`, ...set } });
  const who = (p) => ({ assignee: p.name, assigneeId: p.uid });
  const table = (cells, mute) => ({ op: 'upsert', el: { id: 't1', type: 'table', x: 0, y: 500, w: 400, h: 200, z: 1, rows: 3, cols: 2, header: true, cells, colDefs: [null, { t: 'person', ...(mute ? { mute: true } : {}) }] } });
  await b.json('PATCH', '/api/auth/me', { notifyTasks: false });
  await ops(card('k1', 0), card('k2', 400), card('k3', 800, who(out)), card('geheim', 5100), table([['Was', 'Wer'], ['Zeile eins', ''], ['Zeile zwei', '']]));
  const set = (cid, s) => ({ op: 'patch', id: cid, set: s, unset: [] });
  await ops(set('k1', who(a)), set('k2', who(a)), set('geheim', { ...who(a), title: 'GEHEIM' }), set('k3', { assignee: b.name, assigneeId: b.uid }));
  const list = async (p) => (await db.query(`SELECT element_id, excerpt, actor_name FROM notifications WHERE user_id = $1 AND kind = 'assigned' ORDER BY id`, [p.uid])).rows;
  const came = await until(async () => (await list(a)).length > 0, 30000), first = await list(a);
  check(came && first.length === 1 && first[0].element_id === 'k1' && first[0].excerpt === 'Karte k1 +1' && first[0].actor_name === lead.name, `Zuständig: gesammelt gemeldet → ${JSON.stringify(first)}`);
  check(!(await list(b)).length && !(await list(out)).length && !(await list(lead)).length, 'Zuständig: Abgeschaltet, ohne Zugriff und sich selbst');
  // Eingetragen und wieder ausgetragen: keine Meldung; Tabelle: Name der Person, Zeile als Text
  await ops(set('k3', { ...who(a) }), table([['Was', 'Wer'], ['Zeile eins', ''], ['Zeile zwei', a.name]]));
  await ops(set('k3', { assignee: '', assigneeId: '' }));
  check(await until(async () => (await list(a)).length > 1, 30000), 'Zuständig: Tabelle meldet nichts');
  const second = (await list(a)).slice(1);
  check(second.length === 1 && second[0].element_id === 't1' && second[0].excerpt === 'Zeile zwei', `Zuständig: Tabelle → ${JSON.stringify(second)}`);
  // Gäste lösen auch beim Aufdecken nichts aus
  const as = require('../lib/assignments');
  await db.query(`UPDATE users SET role = 'guest' WHERE id = $1`, [out.uid]);
  as.note(id, null, { id: 'k2', type: 'card', ...who(a) }, out.uid);
  await as.flush();
  check((await list(a)).length === 2, 'Zuständig: Gast meldet');
  // Glocke: Mit dem Element verschwindet die Meldung
  await ops({ op: 'delete', id: 'k1' });
  const bell = (await a.json('GET', '/api/notifications')).items.filter((n) => n.kind === 'assigned').map((n) => n.elementId).join();
  check(bell === 't1', `Zuständig: Glocke nach dem Löschen → ${bell}`);
}

/* ---- Erinnerung vor Fälligkeit: gesammelt, einmal, nur Sichtbares und Offenes ---- */
async function reminded({ check, make, db, ownBoard }) {
  const due = require('../lib/due-reminders');
  const lead = await make('daten-erin-chef'), [a, b, out] = [await make('daten-erin-a'), await make('daten-erin-b'), await make('daten-erin-fremd')];
  const now = new Date();
  now.setHours(9, 0, 0, 0);
  const day = (n) => due.dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n, 12));
  const who = (p) => ({ assignee: p.name, assigneeId: p.uid });
  const card = (id, n, p, set) => ({ id, type: 'card', x: 0, y: 0, w: 300, h: 140, z: 1, title: `Karte ${id}`, due: day(n), ...who(p), ...set });
  const table = { id: 't1', type: 'table', x: 0, y: 500, w: 400, h: 200, z: 1, rows: 4, cols: 4, header: true, colDefs: [null, { t: 'person' }, { t: 'date', due: true }, { t: 'select', opts: [{ v: 'Offen' }, { v: 'Erledigt' }] }],
    cells: [['Was', 'Wer', 'Bis', 'Stand'], ['Zeile eins', a.name, day(1), 'Offen'], ['Zeile fertig', a.name, day(1), 'Erledigt'], ['Zeile spät', a.name, day(5), 'Offen']] };
  const { id } = await ownBoard(lead, 'Erinnern');
  const put = (el) => db.query('INSERT INTO elements (board_id, id, data) VALUES ($1, $2, $3)', [id, el.id, el]);
  for (const p of [a, b]) await db.query(`INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, 'editor')`, [id, p.uid]);
  for (const el of [{ id: 'zu', type: 'frame', x: 5000, y: 0, w: 900, h: 900, title: 'Zu', concealed: true, z: 1 }, card('heute', 0, a), card('morgen', 1, a), card('gestern', -1, a), card('spaeter', 3, a),
    card('fertig', 1, a, { status: 'Erledigt' }), card('geheim', 1, a, { x: 5100, y: 100, title: 'GEHEIM' }), card('privat', 1, a, { priv: lead.uid, title: 'GEHEIM' }), card('fuer-b', 1, b), card('fremd', 1, out), table]) await put(el);
  await b.json('PATCH', '/api/auth/me', { dueDays: null });
  await db.query(`DELETE FROM settings WHERE key = 'due_reminders'`);
  const list = async (p) => (await db.query(`SELECT element_id, excerpt FROM notifications WHERE user_id = $1 AND kind = 'due_soon' ORDER BY id`, [p.uid])).rows;
  const early = new Date(now);
  early.setHours(3);
  await due.run(early);
  check(!(await list(a)).length, 'Erinnerung: nachts');
  await due.run(now);
  const first = await list(a), told = (await db.query('SELECT item FROM due_told WHERE user_id = $1 ORDER BY item COLLATE "C"', [a.uid])).rows.map((r) => r.item);
  check(first.length === 1 && first[0].element_id === 'heute' && first[0].excerpt === 'Karte heute +2', `Erinnerung: gesammelt → ${JSON.stringify(first)}`);
  check(told.length === 3 && told[0] === 'heute' && told[1] === 'morgen' && /^t1\|[0-9a-f]{16}$/.test(told[2]), `Erinnerung: Vermerk → ${told}`);
  check(!(await list(b)).length && !(await list(out)).length, 'Erinnerung: abgeschaltet oder ohne Zugriff');
  await db.query(`DELETE FROM settings WHERE key = 'due_reminders'`);
  await due.run(now);
  check((await list(a)).length === 1, 'Erinnerung: doppelt');
  // Anderes Datum und längere Frist: neu
  await a.json('PATCH', '/api/auth/me', { dueDays: 3 });
  check((await a.json('GET', '/api/auth/me')).user.dueDays === 3 && (await a.call('PATCH', '/api/auth/me', { dueDays: 5 })).status < 500 && (await a.json('GET', '/api/auth/me')).user.dueDays === 3, 'Erinnerung: Frist im Profil');
  await db.query(`DELETE FROM settings WHERE key = 'due_reminders'`);
  await due.run(now);
  const later = (await list(a)).slice(1);
  check(later.length === 1 && later[0].element_id === 'spaeter' && later[0].excerpt === 'Karte spaeter', `Erinnerung: längere Frist → ${JSON.stringify(later)}`);
  await due.run(now);
  check((await list(a)).length === 2, 'Erinnerung: zweimal am Tag');
  // Sehr viele Zeilen: Der Lauf darf niemanden aufhalten, und nach drei Abbrüchen am selben Tag ist Schluss
  const long = Array.from({ length: 199 }, (_, i) => [`Zeile ${i}`, a.name, day(1)]); // erst morgen: Die Karte auf dem anderen Board steht dann in jedem Fall vorn
  for (let i = 0; i < 60; i++) await put({ id: 'viel' + i, type: 'table', x: 0, y: 900, w: 400, h: 200, z: 1, rows: 200, cols: 3, header: true, colDefs: [null, { t: 'person' }, { t: 'date', due: true }], cells: [['Was', 'Wer', 'Bis'], ...long] });
  await db.query(`UPDATE settings SET value = jsonb_build_object('day', $1::text, 'tries', 3) WHERE key = 'due_reminders'`, [day(0)]);
  await due.run(now);
  check((await list(a)).length === 2, 'Erinnerung: nach drei Abbrüchen');
  await db.query(`UPDATE settings SET value = jsonb_build_object('day', $1::text, 'tries', 2) WHERE key = 'due_reminders'`, [day(0)]);
  let last = Date.now(), stall = 0;
  const watch = setInterval(() => {
    stall = Math.max(stall, Date.now() - last);
    last = Date.now();
  }, 10);
  await due.run(now);
  clearInterval(watch);
  const other = await ownBoard(b, 'Andere');
  await db.query(`INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, 'editor')`, [other.id, a.uid]);
  await db.query('INSERT INTO elements (board_id, id, data) VALUES ($1, $2, $3)', [other.id, 'dort', card('dort', 0, a)]);
  await db.query(`DELETE FROM settings WHERE key = 'due_reminders'`);
  const notify = require('../lib/notify'), real = notify.dueSoon, mails = [];
  notify.dueSoon = async (m) => void (String(m.user.id) === String(a.uid) && mails.push(m));
  // Zwischen Glocke und E-Mail verborgen: Die E-Mail nennt es nicht mehr. Scheitert es bei einer Person, bekommen die übrigen ihre Erinnerung.
  await b.json('PATCH', '/api/auth/me', { dueDays: 1 });
  const create = notify.create;
  notify.create = async (m) => {
    if (String(m.userIds[0]) === String(b.uid)) throw new Error('Probe');
    await create(m);
    if (m.boardId === other.id) await db.query('UPDATE elements SET data = data || $3 WHERE board_id = $1 AND id = $2', [other.id, 'dort', { priv: String(b.uid) }]);
  };
  await db.query('DELETE FROM due_told WHERE user_id = $1', [a.uid]);
  try {
    await Promise.all([due.run(now), due.run(now)]);
  } finally {
    notify.dueSoon = real;
    notify.create = create;
  }
  const names = [...new Set((await db.query(`SELECT board_id FROM notifications WHERE user_id = $1 AND kind = 'due_soon'`, [a.uid])).rows.map((r) => r.board_id))];
  check(names.length === 2 && mails.length === 1 && mails[0].items.length === 19 && !mails[0].items.some((x) => x.elId === 'dort') && mails[0].total > 5000, `Erinnerung: E-Mail über alle Boards → ${names.length} Boards, ${mails.map((m) => `${m.items.length} von ${m.total}`)}`);
  await db.query(`DELETE FROM notifications WHERE user_id = $1 AND kind = 'due_soon' AND id NOT IN (SELECT id FROM notifications WHERE user_id = $1 AND kind = 'due_soon' ORDER BY id LIMIT 3)`, [a.uid]);
  check((await list(a)).length === 3 && stall < 1000, `Erinnerung: viele Zeilen → ${(await list(a)).length} Meldungen, Stillstand ${stall} ms`);
}

/* ---- Listen: Was bei einer Grenze bleibt, und in welcher Reihenfolge ---- */
async function cutLists({ check, make, db, ownBoard, admin, PASSWORD }) {
  const p = await make('daten-listen'), mate = await make('daten-listen-2'), me = String(p.uid);
  const { displayName } = (await p.json('GET', '/api/auth/me')).user, other = (await mate.json('GET', '/api/auth/me')).user.displayName;
  const card = (id, set) => ({ id, type: 'card', x: 0, y: 0, w: 300, h: 140, z: 1, title: id, assignee: displayName, assigneeId: me, ...set });
  // Mehr als 500 erledigte Karten verdrängen keine offene, und ein Hinweis nennt die Kürzung
  const done = Array.from({ length: 600 }, (_, i) => card('fertig' + i, { status: i % 2 ? 'Erledigt' : ' DONE ' }));
  await ownBoard(p, 'Viele Karten', [...done, card('spaeter', { due: '2150-01-01' }), card('ohne'), card('faellig', { due: '2020-01-01' })]);
  let mine = await p.json('GET', '/api/tasks');
  const open = mine.tasks.filter((t) => !t.title.startsWith('fertig')).map((t) => t.title).join();
  check(open === 'faellig,spaeter,ohne' && mine.tasks.length === 503 && mine.cut.done && !mine.cut.open, `Aufgaben: ${open} von ${mine.tasks.length}, ${JSON.stringify(mine.cut)}`);
  // Ein Import verrät nicht, welche Nummer zu welchem Namen gehört: Unbekannte verlieren sie, auch wenn beides passt
  const { id: probe } = await ownBoard(p, 'Raten', [card('fremd', { assignee: other, assigneeId: String(mate.uid) }), card('selbst', { status: 'Erledigt' })]);
  for (let i = 0; i < 40 && (await db.query('SELECT 1 FROM elements WHERE board_id = $1', [probe])).rows.length < 2; i++) await new Promise((r) => setTimeout(r, 100));
  const known = (await db.query(`SELECT id FROM elements WHERE board_id = $1 AND data ? 'assigneeId'`, [probe])).rows.map((r) => r.id).join();
  check(known === 'selbst', `Import: Nummern an ${known}`);
  await p.json('DELETE', `/api/boards/${probe}`);
  // Verborgene Karten zählen für den Hinweis nicht und verdrängen nichts, auch wenn es viele sind und sie früher fällig wären
  const { id, url } = await ownBoard(mate, 'Verdeckt', [{ id: 'zu', type: 'frame', x: 0, y: 0, w: 900, h: 900, title: 'Zu', concealed: true, z: 1 },
    ...Array.from({ length: 1100 }, (_, i) => card('GEHEIM' + i, { x: 100, y: 100, due: '2019-01-01' })), card('sichtbar', { x: 3000 })]);
  await db.query(`INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, 'viewer')`, [id, p.uid]);
  mine = await p.json('GET', '/api/tasks');
  check(!mine.cut.open && mine.tasks.some((t) => t.title === 'sichtbar') && mine.tasks.some((t) => t.title === 'faellig') && !JSON.stringify(mine).includes('GEHEIM'), `Aufgaben: Verborgenes → ${JSON.stringify(mine.cut)}`);

  // Glocke: Ungelesenes zu Verborgenem zählt auch hinter den neuesten 50 nicht
  const tell = (kind, el, n, age, read) => db.query(`INSERT INTO notifications (user_id, board_id, kind, element_id, actor_name, excerpt, created_at, read_at)
    SELECT $1::bigint, $2::text, $3::text, $4::text, 'x', 'x', now() - $5::int * interval '1 hour', CASE WHEN $6::boolean THEN now() END FROM generate_series(1, $7::int)`, [p.uid, id, kind, el, age, read, n]);
  await db.query('DELETE FROM notifications WHERE user_id = $1', [p.uid]);
  await tell('mention_text', 'GEHEIM1', 3, 9, false);
  await tell('mention_text', 'sichtbar', 2, 8, false);
  await tell('board_shared', null, 60, 1, true);
  const bell = await p.json('GET', '/api/notifications');
  check(bell.unread === 2 && bell.items.length === 50, `Glocke: Zahl hinter der Liste → ${bell.unread}`);

  // Umfragen: Die neuesten 500, älteste zuerst
  await db.query(`INSERT INTO board_polls (board_id, kind, question, results, created_at) SELECT $1::text, 'mood', 'Frage ' || n, '{}'::jsonb, now() - (600 - n) * interval '1 minute' FROM generate_series(1, 510) n`, [id]);
  const { polls } = await mate.json('GET', `${url}/polls`);
  check(polls.length === 500 && polls[0].question === 'Frage 11' && polls.at(-1).question === 'Frage 510', `Umfragen: ${polls.length}, ${polls[0]?.question} bis ${polls.at(-1)?.question}`);

  // Feed: Tag der anfragenden Person. Zwischen diesen Zonen liegen 25 Stunden, es ist also nie derselbe Tag.
  await admin.json('PUT', '/api/admin/settings', { collab: { activityFeed: true } });
  await mate.json('POST', `${url}/news`, { text: 'Neues' });
  const day = async (tz) => (await p.json('GET', `/api/feed?tz=${encodeURIComponent(tz)}`)).news.find((n) => n.boardId === id)?.day;
  const [west, east, none, odd] = [await day('Pacific/Pago_Pago'), await day('Pacific/Kiritimati'), await day(''), await day("x'\u0000")];
  check(west < east && none === odd && none >= west && none <= east, `Feed: Tage ${west} ${east} ${none} ${odd}`);
  await admin.json('PUT', '/api/admin/settings', { collab: { activityFeed: false } });

  // Umlaute stehen bei ihrem Grundbuchstaben, auch über Seiten hinweg
  for (const [i, n] of ['Zimmer', 'Özdemir', 'bert', 'Ärzte'].entries()) await admin.json('POST', '/api/admin/users', { name: `Ordnung ${n}`, email: `ordnung-${i}@example.org`, password: PASSWORD, role: 'user' });
  const names = [];
  for (let i = 0; i < 4; i++) names.push(...(await admin.json('GET', `/api/admin/users?q=Ordnung&limit=1&offset=${i}`)).items.map((u) => u.displayName));
  check(names.join() === 'Ordnung Ärzte,Ordnung bert,Ordnung Özdemir,Ordnung Zimmer', `Sortierung: ${names}`);
  for (const n of ['Zimmer', 'Özdemir', 'Ärzte']) await p.json('POST', '/api/teams', { name: `Team ${n}` });
  const teams = (await p.json('GET', '/api/teams')).teams?.map((t) => t.name).join();
  check(teams === 'Team Ärzte,Team Özdemir,Team Zimmer', `Sortierung der Teams: ${teams}`);
}

/* ---- Gastlinks und Einbettungen gelten nur, solange die erstellende Person das Board verwaltet ---- */
async function formerOwners({ BASE, admin, check, make, db, ownBoard, Person }) {
  const chief = await make('daten-links-chef'), co = await make('daten-links-mit'), next = await make('daten-links-neu');
  const { id, url } = await ownBoard(chief, 'Links nach außen');
  const embed = async (token) => (await fetch(`${BASE}/api/embed`, { headers: { 'X-Embed-Token': token } })).status;
  const open = async (p, name) => {
    const { token } = await p.json('POST', `${url}/guest-links`, { role: 'viewer', days: 7 }), guest = new Person(name);
    await guest.json('POST', '/api/guest/join', { token, name: 'Gast', consent: true });
    return { token, guest, embedded: (await p.json('POST', `${url}/embeds`, {})).token };
  };
  // Einbettung, Beitritt, schon beigetretener Gast
  const state = async (l) => [await embed(l.embedded), (await new Person('daten-links-probe').call('POST', '/api/guest/join', { token: l.token, name: 'Neu', consent: true })).status, (await l.guest.call('GET', url)).status];
  const works = (x) => x[0] === 200 && x[1] < 300 && x[2] === 200, dead = (x) => x.every((s) => s >= 400);
  const collab = (values) => admin.json('PUT', '/api/admin/settings', { collab: values });
  await collab({ boardEmbeds: true, boardEmbedSites: 'intranet.example.org' });
  const own = await open(chief, 'daten-links-gast');
  let last = null;
  for (const [what, end] of [
    ['herabgestuft', () => chief.json('PATCH', `${url}/members/${co.uid}`, { role: 'editor' })],
    ['entfernt', () => chief.json('DELETE', `${url}/members/${co.uid}`)],
    ['gesperrt', () => admin.json('PATCH', `/api/admin/users/${co.uid}`, { status: 'disabled' })],
  ]) {
    await chief.call('POST', `${url}/members`, { email: co.email, role: 'editor', notify: false });
    await chief.json('PATCH', `${url}/members/${co.uid}`, { role: 'owner' });
    const links = last = await open(co, `daten-links-${what}`), before = await state(links);
    await end();
    const after = await state(links);
    check(works(before) && dead(after), `Links nach außen: ${what} → ${before} ${after}`);
  }
  // Wieder entsperrt: Was nur ruhte, gilt wieder, die Gäste von vorher sind abgemeldet. Beendetes bleibt beendet.
  await admin.json('PATCH', `/api/admin/users/${co.uid}`, { status: 'active' });
  const left = (await db.query(`SELECT token_hash FROM guest_links WHERE board_id = $1 AND created_by = $2 AND revoked_at IS NULL UNION ALL SELECT token_hash FROM board_embeds WHERE board_id = $1 AND created_by = $2 AND revoked_at IS NULL`, [id, co.uid])).rows.length;
  const awake = await state(last);
  check(left === 2 && awake[0] === 200 && awake[1] < 300 && awake[2] >= 400, `Links nach außen: nach dem Entsperren → ${left} ${awake}`);
  check(works(await state(own)), 'Links nach außen: Gegenprobe, die der Besitzerin enden mit');
  // Wer das Board abgibt, gibt die Links mit ab
  await chief.json('POST', `${url}/members`, { email: next.email, role: 'editor', notify: false });
  await chief.json('POST', `${url}/owner`, { userId: next.uid });
  await db.query('DELETE FROM board_members WHERE board_id = $1 AND user_id = $2', [id, chief.uid]);
  check(works(await state(own)), 'Links nach außen: enden beim Übertragen des Boards');
  await admin.json('DELETE', `/api/admin/users/${chief.uid}`);
  check(works(await state(own)), 'Links nach außen: enden mit dem Konto, das das Board abgegeben hat');
  // Wird ein Konto gelöscht, enden seine Links, auch wenn das Board weiterlebt
  await admin.json('DELETE', `/api/admin/users/${next.uid}`);
  const heir = await db.one('SELECT owner_id::text AS o, (SELECT count(*)::int FROM guest_links WHERE board_id = b.id AND revoked_at IS NULL AND created_by IS DISTINCT FROM $2) AS links FROM boards b WHERE id = $1', [id, co.uid]);
  check(heir.o === co.uid && heir.links === 0 && dead(await state(own)), `Links nach außen: überleben das Konto → ${JSON.stringify(heir)}`);
  await admin.json('DELETE', `/api/admin/users/${co.uid}?boards=delete`);
  await collab({ boardEmbeds: false, boardEmbedSites: '' });
}

/* ---- Mit einem Anmeldedienst verknüpfte Konten ---- */
async function linkedAccounts({ BASE, admin, check, make, db, PASSWORD }) {
  const p = await make('daten-verknuepft'), at = `/api/admin/users/${p.uid}`;
  const link = () => db.query(`INSERT INTO user_identities (provider, external_id, user_id) VALUES ('oidc', 'daten-verknuepft', $1)`, [p.uid]);
  const row = () => db.one(`SELECT role, external_link_ok AS ok, (SELECT count(*)::int FROM user_identities WHERE user_id = u.id) AS links FROM users u WHERE id = $1`, [p.uid]);
  const release = (allow, who = admin, provider = 'oidc') => who.call('POST', `/api/admin/identities/${provider}/release`, { allow });
  await link();
  check((await release(true, p)).status === 403 && (await release(true, admin, 'anders')).status === 404 && !(await row()).ok, 'Verknüpfung: Freigabe für alle ohne Recht oder Dienst');
  check(JSON.parse((await release(true)).text).count >= 1 && (await row()).ok, 'Verknüpfung: Freigabe für alle');
  check((await admin.json('GET', '/api/admin/overview')).openReleases >= 1, 'Verknüpfung: offene Freigaben fehlen in der Übersicht');
  await release(false);
  check(!(await row()).ok, 'Verknüpfung: Freigabe zurücknehmen');
  await release(true);
  const silent = await admin.call('PATCH', at, { role: 'admin' });
  check(silent.status === 409 && silent.text.includes('external_linked') && (await row()).role === 'user', `Verknüpfung: ohne Entscheidung ernannt → ${silent.status}`);
  const kept = await admin.call('PATCH', at, { role: 'admin', keepExternal: true }), now = await row();
  check(kept.status === 200 && now.role === 'admin' && now.links === 1 && !now.ok, `Verknüpfung: behalten → ${kept.status} ${JSON.stringify(now)}`);
  await release(true);
  check(!(await row()).ok, 'Verknüpfung: Freigabe für alle erfasst die Administration');
  await admin.json('PATCH', at, { role: 'user' });

  // Lösen meldet überall ab, auch Zugriffstokens, und nimmt eine offene Freigabe zurück
  await release(true);
  const tokens = require('../lib/api-tokens'), { token } = await tokens.create(await db.one('SELECT * FROM users WHERE id = $1', [p.uid]), { name: 'Daten', scope: 'read' });
  const api = async () => (await fetch(`${BASE}/api/v1/boards`, { headers: { Authorization: `Bearer ${token}` } })).status, me = async () => (await p.call('GET', '/api/boards')).status;
  await p.json('POST', '/api/auth/login', { login: p.email, password: PASSWORD });
  const before = [await me(), await api()];
  await admin.json('PATCH', at, { unlinkExternal: true });
  const after = [await me(), await api(), (await row()).links, (await row()).ok];
  check(before.join() === '200,200' && after.join() === '401,401,0,false', `Verknüpfung lösen → ${before} ${after}`);
}

/* ---- Nachträglich anonym: Eine Version von davor bringt keinen Namen zurück ---- */
async function laterAnonymous({ check, make, db, ownBoard }) {
  const p = await make('daten-anonym-chef'), writer = await make('daten-anonym-schreibt');
  const { id, url } = await ownBoard(p, 'Nachträglich anonym');
  await p.json('POST', `${url}/members`, { email: writer.email, role: 'editor', notify: false });
  const connect = async (who, at = url) => {
    const client = `daten${crypto.randomBytes(6).toString('hex')}`;
    await who.call('GET', `${at}/events?client=${client}&transport=poll&incognito=1`);
    return (...ops) => who.json('POST', `${at}/ops`, { clientId: client, ops });
  };
  const note = (n, x) => ({ op: 'upsert', el: { id: n, type: 'sticky', x, y: 0, w: 100, h: 100, text: n === 'leer' ? '' : `Beitrag ${n}`, author: writer.name, z: 1 } });
  const chief = await connect(p), write = await connect(writer);
  await write(note('leer', 400));
  await chief({ op: 'privateMode', active: true });
  await write(note('p1', 0), note('p2', 200));
  const { id: vid } = await p.json('POST', `${url}/versions`, { label: 'mit Namen' });
  const names = (text) => text.includes('daten-anonym-schreibt');
  const old = (await db.one('SELECT data FROM board_versions WHERE id = $1', [vid])).data;
  check(['leer', 'p1', 'p2'].every((n) => names(JSON.stringify(old.find((e) => e.id === n)))), 'Nachträglich anonym: Gegenprobe, die Version nennt niemanden');
  await write({ op: 'delete', id: 'p2' });
  await chief({ op: 'privateMode', active: true, anonymous: true });
  await write({ op: 'patch', id: 'leer', set: { text: 'später beschrieben' }, unset: [] });
  await chief({ op: 'privateMode', active: false });
  const rows = async (board) => JSON.stringify((await db.query('SELECT data FROM elements WHERE board_id = $1', [board])).rows);
  const { id: twin } = await p.json('POST', `${url}/versions/${vid}/copy`, {});
  const copy = await rows(twin);
  check(copy.includes('"id":"leer"') && !names(copy), `Nachträglich anonym: Kopie der Version → ${copy.slice(0, 400)}`);
  await p.json('POST', `${url}/versions/${vid}/restore`, {});
  await p.json('POST', `${url}/versions`, {}); // speichert den Stand
  const stored = await rows(id);
  check(stored.includes('Beitrag p2') && !names(stored), `Nachträglich anonym: Wiederherstellen → ${stored.slice(0, 400)}`);

  // Auch wenn alles Anonyme inzwischen gelöscht ist
  const b = await ownBoard(p, 'Anonym und gelöscht');
  await p.json('POST', `${b.url}/members`, { email: writer.email, role: 'editor', notify: false });
  const lead = await connect(p, b.url), add = await connect(writer, b.url);
  await lead({ op: 'privateMode', active: true });
  await add(note('p1', 0));
  const { id: first } = await p.json('POST', `${b.url}/versions`, { label: 'mit Namen' });
  await lead({ op: 'privateMode', active: true, anonymous: true });
  await lead({ op: 'privateMode', active: false });
  await lead({ op: 'delete', id: 'p1' });
  await db.query('DELETE FROM board_versions WHERE board_id = $1 AND id <> $2', [b.id, first]);
  await p.json('POST', `${b.url}/versions/${first}/restore`, {});
  await p.json('POST', `${b.url}/versions`, {});
  const again = await rows(b.id);
  check(again.includes('Beitrag p1') && !names(again), `Nachträglich anonym: nach dem Löschen → ${again.slice(0, 400)}`);
}

module.exports = { dataCases };
