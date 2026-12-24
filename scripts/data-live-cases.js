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
  for (const run of [replays, imports, looseFiles, adminSettings, guestChange, signIn, lastAdmin, removal, heldAdmin, copies, tagsTogether, revokes]) {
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
async function imports({ check, make }) {
  const p = await make('daten-import'), note = (id) => ({ id, type: 'sticky', x: 0, y: 0, w: 10, h: 10, text: id });
  const made = await p.json('POST', '/api/boards', { name: 'Import', elements: [note('a'), note('a'), null, { id: 'f', type: 'file', x: 0, y: 0, w: 200, h: 80, name: 'a.pdf', fileId: 'AbCdEfGhIjKl' },
    { id: 'k', type: 'comment', x: 0, y: 0, thread: [{ id: 'm', name: 'Anna', text: 'ja', at: 1, images: [{ id: 'AbCdEfGhIjKl', w: 1, h: 1 }] }] }] });
  check(JSON.stringify(made.skipped) === '{"files":1,"attachments":1,"invalid":2,"tooLarge":0,"config":0}', `Import: Verlust falsch gezählt → ${JSON.stringify(made.skipped)}`);
}

/* ---- Dateien: Die Frist beginnt mit dem Wegfall des letzten Verweises ---- */
async function looseFiles({ check, make, db, ownBoard }) {
  const { cleanup } = require('../lib/files'), p = await make('daten-dateien'), { id } = await ownBoard(p, 'Dateien');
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

module.exports = { dataCases };
