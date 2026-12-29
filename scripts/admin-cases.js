'use strict';
// Verwaltung: Zwei-Faktor-Pflicht für alle Konten, Ankündigungen, Sicherheitsprotokoll als CSV, Papierkorb. Läuft in scripts/test-access.js mit.

module.exports = async function adminCases({ BASE, BODY, PUBLIC, PASSWORD, Person, people, ids, list, fill, ownBoard, pollClient, admin, login, check, auditEntry }) {
  const db = require('../lib/db'), tokens = require('../lib/api-tokens'), totp = require('../lib/totp'), rights = require('../lib/admin-rights'), search = require('../lib/audit-search'), news = require('../lib/announcements');
  const { owner, editor, stranger, guest, anon } = people;
  const make = async (name, role = 'user') => {
    const uid = String((await admin.json('POST', '/api/admin/users', { name, email: `${name}@example.org`, password: PASSWORD, role })).id);
    return Object.assign(await login(new Person(name), `${name}@example.org`), { uid });
  };
  const enrol = async (p) => {
    const { secret } = await p.json('POST', '/api/auth/2fa/setup', { password: PASSWORD });
    await p.json('POST', '/api/auth/2fa/enable', { code: totp.hotp(secret, Math.floor(Date.now() / 30000)) });
  };
  const until = async (test) => {
    for (let i = 0; i < 60; i++) {
      if (await test()) return true;
      await new Promise((r) => setTimeout(r, 50));
    }
    return false;
  };

  /* ---------------- Papierkorb ---------------- */
  const gone = await ownBoard(owner, 'Papierkorb der Verwaltung'), alive = await ownBoard(owner, 'Papierkorb lebendig'), foreign = String(people.ids.owner);
  await owner.json('DELETE', gone.url);
  const inTrash = async (q = '') => (await admin.json('GET', `/api/admin/boards?trash=1&q=${encodeURIComponent(q)}`)).items;
  const found = await inTrash('Papierkorb'), hit = found.find((b) => b.id === gone.id), { trashDays } = (await require('../lib/settings').get()).collab;
  check(!!hit && !found.some((b) => b.id === alive.id || !b.deletedAt), 'Verwaltung, Papierkorb: Auswahl zeigt die falschen Boards');
  check(new Date(hit.purgeAt) - new Date(hit.deletedAt) === trashDays * 86400000 && hit.kept === false, `Verwaltung, Papierkorb: Restlaufzeit → ${hit.purgeAt}`);
  const all = (await admin.json('GET', '/api/admin/boards?q=Papierkorb')).items;
  check(all.some((b) => b.id === alive.id && !('purgeAt' in b)) && all.some((b) => b.id === gone.id), 'Verwaltung, Boards: ohne Auswahl fehlt etwas');
  for (const p of [stranger, editor, guest, anon]) {
    for (const [method, path] of [['GET', '/api/admin/boards?trash=1'], ['POST', `/api/trash/${gone.id}/restore`], ['DELETE', `/api/trash/${gone.id}`]]) {
      const r = await p.call(method, path);
      check([401, 403, 404].includes(r.status) && !r.text.includes('Papierkorb der Verwaltung'), `Papierkorb: ${p.name} darf ${method} ${path} → ${r.status}`);
    }
  }
  await admin.json('POST', `/api/trash/${gone.id}/restore`);
  check((await owner.call('GET', gone.url)).status === 200 && !(await inTrash()).some((b) => b.id === gone.id), 'Verwaltung, Papierkorb: Wiederherstellen');
  const restored = await auditEntry(admin, 'board_restored_trash', (e) => e.details?.board === gone.id);
  const named = async (event) => (await db.one(`SELECT user_id, actor_id FROM audit_log WHERE event = $1 AND details->>'board' = $2 ORDER BY id DESC LIMIT 1`, [event, gone.id]));
  let who = restored && (await named('board_restored_trash'));
  check(who && String(who.user_id) === foreign && String(who.actor_id) !== foreign && who.actor_id, 'Verwaltung, Papierkorb: Protokoll nennt nicht, wer für wen handelte');
  await owner.json('DELETE', gone.url);
  await admin.json('DELETE', `/api/trash/${gone.id}`);
  check(!(await db.one('SELECT 1 FROM boards WHERE id = $1', [gone.id])), 'Verwaltung, Papierkorb: endgültig löschen');
  await until(async () => (who = await named('board_deleted')));
  check(who && String(who.user_id) === foreign && who.actor_id, 'Verwaltung, Papierkorb: Löschen steht nicht im Protokoll');
  await owner.json('DELETE', alive.url);

  /* ---------------- Sicherheitsprotokoll ---------------- */
  await db.query(`INSERT INTO audit_log (event, user_id, ip, user_agent, details, at) VALUES
    ('login', $1, '10.9.8.1', '=HYPERLINK("http://boese.example")', '{"login": "+4711"}', '2020-03-01T10:00:00Z'), ('logout', $1, '10.9.8.1', 'Probe; "eins"', '{"x": {"y": 1}}', '2020-03-02T00:00:00Z'),
    ('login_failed', NULL, '10.9.8.1', E'\\t@SUM(1)', '{"login": "-2+3"}', '2020-03-03T10:00:00Z')`, [people.ids.owner]);
  const log = async (query) => (await admin.json('GET', `/api/admin/audit?q=10.9.8.1${query}`)).entries.map((e) => e.event).join();
  check((await log('')) === 'login_failed,logout,login', `Protokoll: Gegenprobe → ${await log('')}`);
  check((await log('&event=login&event=logout')) === 'logout,login' && (await log('&event=login')) === 'login', 'Protokoll: mehrere Ereignisse');
  check((await log('&from=2020-03-01T10:00:00Z&to=2020-03-02T00:00:00Z')) === 'login' && (await log('&from=2020-03-02T00:00:00.000Z')) === 'login_failed,logout', 'Protokoll: Beginn zählt mit, Ende nicht');
  for (const bad of ['from=gestern', 'from=2020-13-41T00:00:00Z', 'to=2020-03-01', 'from=2020-03-02T00:00:00Z&to=2020-03-02T00:00:00Z', "event=login'--", `event=${'x'.repeat(61)}`]) {
    for (const path of ['audit', 'audit.csv']) check((await admin.call('GET', `/api/admin/${path}?${bad}`)).status === 400, `Protokoll: ${path}?${bad.slice(0, 40)} angenommen`);
  }
  const csv = await admin.call('GET', '/api/admin/audit.csv?q=10.9.8.1');
  const rows = csv.text.replace(/^\ufeff/, '').trim().split('\r\n');
  check(csv.status === 200 && rows.length === 4 && rows[1].includes('"login_failed"') && rows[3].startsWith('"2020-03-01T10:00:00.000Z";'), `CSV: Zeilen → ${rows.length}`);
  check(rows.every((r) => !/(^|;)"[\s]*[=+\-@]/.test(r)) && rows[3].includes(`"'=HYPERLINK(""http://boese.example"")"`) && rows[2].includes('"Probe; ""eins"""'), 'CSV: Formeln oder Trennzeichen gelten');
  check((await admin.call('GET', '/api/admin/audit.csv?q=10.9.8.1&event=logout&to=2020-03-02T00:00:00.001Z')).text.trim().split('\r\n').length === 2, 'CSV: Auswahl gilt nicht');
  const exported = await auditEntry(admin, 'audit_exported', (e) => e.details?.search === '10.9.8.1' && e.details.entries === 3);
  check(exported && exported.actor_name && !csv.text.includes('audit_exported'), 'CSV: Abruf steht nicht im Protokoll');
  for (const p of [owner, stranger, guest, anon]) for (const path of ['audit', 'audit.csv']) check([401, 403].includes((await p.call('GET', `/api/admin/${path}`)).status), `Protokoll: ${p.name} liest ${path}`);
  // Über mehrere Seiten: jede Zeile einmal
  await db.query(`INSERT INTO audit_log (event, ip, details, at) SELECT 'login', '10.9.8.2', jsonb_build_object('n', g), '2020-01-01' FROM generate_series(1, 2500) g`);
  const long = (await admin.call('GET', '/api/admin/audit.csv?q=10.9.8.2')).text.match(/n: \d+/g) || [];
  check(long.length === 2500 && new Set(long).size === 2500, `CSV: mehrere Seiten → ${long.length}`);
  await db.query(`DELETE FROM audit_log WHERE ip IN ('10.9.8.1', '10.9.8.2')`);
  check(search.cell('  =1') === `"'  =1"` && search.cell(null) === '""' && search.cell('a\0b') === '"ab"', 'CSV: einzelne Zellen');

  /* ---------------- Ankündigungen ---------------- */
  const hour = 3600000, at = (h) => new Date(Date.now() + h * hour).toISOString(), A = '/api/admin/announcements';
  const base = { text: 'MARKE-WARTUNG', level: 'info', linkUrl: '', linkLabel: '', startsAt: null, endsAt: at(5), forAll: true, teamIds: [], draft: false };
  const mine = async (p) => (await p.json('GET', '/api/announcements')).items.map((a) => a.text);
  for (const p of [owner, stranger, guest, anon]) {
    for (const [method, path, body] of [['GET', A], ['POST', A, base], ['PUT', `${A}/1`, base], ['POST', `${A}/1/end`], ['DELETE', `${A}/1`]]) check([401, 403].includes((await p.call(method, path, body)).status), `Ankündigungen: ${p.name} darf ${method} ${path}`);
  }
  check((await anon.call('GET', '/api/announcements')).status === 401, 'Ankündigungen: ohne Anmeldung lesbar');
  for (const [what, patch] of Object.entries({
    'ohne Text': { text: ' \u200b\n' }, 'zu lang': { text: 'x'.repeat(1001) }, 'zu viele Zeilen': { text: 'x\n'.repeat(12) + 'x' }, Wichtigkeit: { level: 'laut' }, 'ohne Ende': { endsAt: null }, 'Ende vorbei': { startsAt: at(2), endsAt: at(1) },
    'über ein Jahr': { endsAt: at(24 * 400) }, 'Adresse mit Skript': { linkUrl: 'javascript:alert(1)', linkLabel: 'x' }, 'Adresse mit Zugangsdaten': { linkUrl: 'https://a:b@example.org', linkLabel: 'x' }, 'Knopf ohne Text': { linkUrl: 'https://example.org' },
    'Text des Knopfs zu lang': { linkUrl: 'https://example.org', linkLabel: 'x'.repeat(41) }, 'ohne Team': { forAll: false }, 'Team als Text': { forAll: false, teamIds: ["1' OR 1=1"] }, 'Text als Objekt': { text: { a: 1 } }, 'Beginn als Zahl': { startsAt: 5 },
  })) check((await admin.call('POST', A, { ...base, ...patch })).status === 400, `Ankündigungen: angenommen, ${what}`);
  check((await admin.call('POST', A, { ...base, forAll: false, teamIds: ['999999999'] })).status === 409 && !(await admin.json('GET', A)).items.length, 'Ankündigungen: unbekanntes Team');
  const watch = await pollClient(guest, `/api/boards/${ids.id}`);
  const id = (await admin.json('POST', A, { ...base, linkUrl: 'https://example.org/status', linkLabel: 'Status' })).id;
  check((await watch.next()).includes('"announcements"'), 'Ankündigungen: offene Boards erfahren nichts');
  for (const p of [owner, stranger, guest]) check((await mine(p)).includes('MARKE-WARTUNG'), `Ankündigungen: fehlt bei ${p.name}`);
  const seen = (await owner.json('GET', '/api/announcements')).items[0];
  check(seen.link.url === 'https://example.org/status' && Object.keys(seen).sort().join() === 'endsAt,id,level,link,mark,text', `Ankündigungen: Antwort verrät zu viel → ${Object.keys(seen)}`);
  // Ausblenden gilt je Person und nur, bis sich der Inhalt ändert
  const hide = (p, mark, x = id) => p.call('POST', `/api/announcements/${x}/dismiss`, { mark });
  for (const mark of [undefined, 5, { a: 1 }]) check((await hide(owner, mark)).status === 400, 'Ankündigungen: Ausblenden ohne Stand');
  await hide(owner, seen.mark);
  await hide(owner, seen.mark);
  check(!(await mine(owner)).length && (await mine(stranger)).length === 1 && (await admin.json('GET', A)).items[0].seen === 1, 'Ankündigungen: Ausblenden');
  await admin.json('PUT', `${A}/${id}`, { ...base, linkUrl: 'https://example.org/status', linkLabel: 'Status', endsAt: at(9) });
  check(!(await mine(owner)).length, 'Ankündigungen: neues Ende bringt Ausgeblendetes zurück');
  await admin.json('PUT', `${A}/${id}`, { ...base, text: 'MARKE-NEU' });
  check((await mine(owner)).join() === 'MARKE-NEU', 'Ankündigungen: neuer Text bleibt ausgeblendet');
  // Wer noch den alten Text vor sich hat, blendet den neuen nicht mit aus
  await hide(owner, seen.mark);
  check((await mine(owner)).join() === 'MARKE-NEU', 'Ankündigungen: Ausblenden des alten Textes trifft den neuen');
  // Gleichzeitig: Das Ausblenden wartet die laufende Änderung ab und trifft dann den neuen Text nicht mehr
  const old = (await stranger.json('GET', '/api/announcements')).items[0];
  let hiding;
  await db.tx(async (c) => {
    await c.query(`UPDATE announcements SET text = 'MARKE-GLEICHZEITIG' WHERE id = $1`, [id]);
    hiding = hide(stranger, old.mark);
    check(await until(async () => (await db.query(`SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE 'INSERT INTO announcement_seen%'`)).rows.length > 0), 'Ankündigungen: Ausblenden wartet nicht auf die laufende Änderung');
  });
  await hiding;
  check((await mine(stranger)).join() === 'MARKE-GLEICHZEITIG', 'Ankündigungen: gleichzeitiges Ausblenden trifft den neuen Text');
  // Entwurf, geplant, beendet
  const states = async () => (await admin.json('GET', A)).items.find((a) => a.id === id).state;
  await admin.json('PUT', `${A}/${id}`, { ...base, draft: true });
  check((await states()) === 'draft' && !(await mine(stranger)).length, 'Ankündigungen: Entwurf sichtbar');
  await admin.json('PUT', `${A}/${id}`, { ...base, startsAt: at(1) });
  check((await states()) === 'planned' && !(await mine(stranger)).length, 'Ankündigungen: vor dem Beginn sichtbar');
  await admin.json('PUT', `${A}/${id}`, base);
  await admin.json('POST', `${A}/${id}/end`);
  check((await states()) === 'ended' && !(await mine(stranger)).length && (await admin.call('POST', `${A}/${id}/end`)).status === 409, 'Ankündigungen: Beenden');
  // Nur ein Team: Fremde und Gäste erfahren nichts, auch nicht über das Ausblenden
  const team = (await owner.json('POST', '/api/teams', { name: 'Ankündigungsteam' })).id;
  await admin.json('PUT', `${A}/${id}`, { ...base, text: 'MARKE-TEAM', forAll: false, teamIds: [String(team)] });
  check((await mine(owner)).join() === 'MARKE-TEAM' && !(await mine(stranger)).length && !(await mine(guest)).length, 'Ankündigungen: Team');
  const blind = [await hide(stranger, (await owner.json('GET', '/api/announcements')).items[0].mark), await hide(stranger, 'x', 999999)];
  check(blind[0].status === blind[1].status && blind[0].text === blind[1].text && (await admin.json('GET', A)).items[0].seen === 0, 'Ankündigungen: Ausblenden verrät fremde');
  for (const x of ['0x1', '1;2', '9'.repeat(19)]) check((await hide(owner, 'x', encodeURIComponent(x))).status === 404, `Ankündigungen: Kennung ${x}`);
  await owner.json('DELETE', `/api/teams/${team}`);
  check(!(await mine(owner)).length && !(await mine(stranger)).length, 'Ankündigungen: gilt nach dem Löschen des Teams für andere');
  // Höchstens fünf auf einmal, das Dringende zuerst
  for (let i = 0; i < 6; i++) await admin.json('POST', A, { ...base, text: `Nummer ${i}`, level: i === 2 ? 'urgent' : i === 4 ? 'warn' : 'info' });
  check((await mine(stranger)).join() === 'Nummer 2,Nummer 4,Nummer 5,Nummer 3,Nummer 1', `Ankündigungen: Reihenfolge → ${await mine(stranger)}`);
  for (const a of (await admin.json('GET', A)).items) await admin.json('DELETE', `${A}/${a.id}`);
  check(!(await mine(stranger)).length && (await admin.call('DELETE', `${A}/${id}`)).status === 404 && (await admin.call('PUT', `${A}/${id}`, base)).status === 404, 'Ankündigungen: Löschen');
  check(await auditEntry(admin, 'announcement_changed', (e) => e.details?.id === id && e.details.action === 'ended'), 'Ankündigungen: Protokoll');
  check(news.stateOf({ draft: false, starts_at: 5, ends_at: 9 }, 9) === 'ended' && news.stateOf({ draft: false, starts_at: 5, ends_at: 9 }, 5) === 'active', 'Ankündigungen: Grenzen des Zeitraums');

  /* ---------------- Zwei-Faktor-Pflicht für alle ---------------- */
  const set = (on) => admin.call('PUT', '/api/admin/settings', { security: { requireMfaAll: on } });
  check((await set(true)).status === 400 && (await owner.call('GET', '/api/boards')).status === 200, 'Zwei-Faktor-Pflicht: Einschalten ohne eigenen zweiten Faktor');
  const late = await make('pflicht-offen'), done = await make('pflicht-fertig'), outside = await make('pflicht-extern');
  await enrol(done);
  await enrol(admin);
  const own = await ownBoard(late, 'Vor der Pflicht');
  const key = async (p) => (await tokens.create(await db.one('SELECT * FROM users WHERE id = $1', [p.uid]), { name: 'pflicht', scope: 'write' })).token;
  const keys = { late: await key(late), done: await key(done) };
  const viaApi = (token) => fetch(`${BASE}/api/v1/boards`, { headers: { Authorization: `Bearer ${token}` } }).then(async (r) => ({ status: r.status, text: await r.text() }));
  check((await viaApi(keys.late)).status === 200, 'Zwei-Faktor-Pflicht: Gegenprobe Zugriffstoken');
  // Anmeldung über einen Dienst: kein Kennwort hier, der Dienst prüft den zweiten Faktor
  await db.query('UPDATE users SET password_hash = $2 WHERE id = $1', [outside.uid, rights.EXTERNAL_HASH]);
  await db.query(`UPDATE sessions SET login_method = 'oidc' WHERE user_id = $1`, [outside.uid]);
  const open = await pollClient(late, own.url), kept = await pollClient(guest, `/api/boards/${ids.id}`);
  check((await set(true)).status === 200, 'Zwei-Faktor-Pflicht: Einschalten');
  check(/"reload"|"bye"|"denied"/.test((await open.next()) || '') || (await late.call('GET', `${own.url}/poll?client=${open.client}`)).status === 403, 'Zwei-Faktor-Pflicht: offene Verbindung bleibt');
  // Ohne ihn ist jede Route zu, die eine Anmeldung braucht, außer denen zum Einrichten
  const SETUP = ['GET /api/auth/idle', 'POST /api/auth/activity', 'GET /api/auth/me', 'POST /api/auth/2fa/setup', 'POST /api/auth/2fa/enable'], leaky = [];
  for (const r of list) {
    if (PUBLIC.has(r.key) || SETUP.includes(r.key) || !r.pattern.startsWith('/api/') || r.pattern.startsWith('/api/v1')) continue;
    const s = await late.call(r.method, fill(r, ids), r.method === 'GET' ? undefined : BODY?.[r.key] ?? {});
    if (s.status !== 403 || s.data?.code !== 'mfa_setup') leaky.push(`${r.key} → ${s.status} ${s.text.slice(0, 60)}`);
  }
  check(!leaky.length, `Zwei-Faktor-Pflicht: offen ohne zweiten Faktor: ${leaky.join(' | ')}`);
  const key403 = await viaApi(keys.late);
  check(key403.status === 403 && key403.text.includes('mfa_setup') && (await viaApi(keys.done)).status === 200, `Zwei-Faktor-Pflicht: Zugriffstoken → ${key403.status}`);
  // Alter Kennwort-Hash, aber lokale Anmeldung nur für die Administration: Token und Übersicht der Betroffenen lassen das Konto aus
  const owes = async () => (await admin.json('GET', '/api/admin/users?filter=owes&q=pflicht-')).items.map((u) => u.email).join();
  check((await owes()) === 'pflicht-offen@example.org', `Zwei-Faktor-Pflicht: Betroffene → ${await owes()}`);
  const user = await db.one('SELECT * FROM users WHERE id = $1', [late.uid]), rule = (localLogin, method, u = user) => rights.owesMfa(u, { security: { requireMfaAll: true }, auth: { localLogin } }, method);
  check(rule('all') && !rule('admins') && rule('admins', undefined, { ...user, role: 'admin' }) && rule('admins', 'local') && !rule('all', 'oidc') && !rule('all', 'ldap'), 'Zwei-Faktor-Pflicht: Regel ohne und mit Anmeldeart');
  await db.query(`INSERT INTO settings (key, value) VALUES ('auth', '{"localLogin": "admins"}') ON CONFLICT (key) DO UPDATE SET value = settings.value || EXCLUDED.value`);
  check(!(await rights.owing()).includes(late.uid), 'Zwei-Faktor-Pflicht: trennt Konten ohne lokale Anmeldung');
  // Dasselbe am Token selbst: Der Server hält die Einstellungen im Speicher, darum hier mit eigener Antwort
  const settings = require('../lib/settings'), real = settings.get, ask = async (localLogin) => {
    settings.get = async () => ({ ...(await real()), security: { ...(await real()).security, requireMfaAll: true }, auth: { ...(await real()).auth, localLogin } });
    try {
      return await tokens.authenticate(keys.late).then((r) => String(r?.user.id), (e) => e.code || e.message);
    } finally {
      settings.get = real;
    }
  };
  const asked = [await ask('admins'), await ask('all')];
  check(asked[0] === late.uid && asked[1] === 'mfa_setup', `Zwei-Faktor-Pflicht: Token ohne lokale Anmeldung → ${asked}`);
  await db.query(`UPDATE settings SET value = value || '{"localLogin": "all"}' WHERE key = 'auth'`);
  check((await rights.owing()).includes(late.uid) && !(await rights.owing()).includes(outside.uid), 'Zwei-Faktor-Pflicht: Gegenprobe Betroffene');
  const page = async (p, path) => {
    const r = await fetch(BASE + path, { redirect: 'manual', headers: { Cookie: p.cookie } });
    return `${r.status} ${r.headers.get('location') || ''}`.trim();
  };
  check((await page(late, `/board/${own.id}`)) === `302 /login?setup=1&next=${encodeURIComponent(`/board/${own.id}`)}` && (await page(late, '/')).includes('setup=1') && (await page(late, '/login')) === '200', `Zwei-Faktor-Pflicht: Seiten → ${await page(late, '/')}`);
  // Nicht betroffen: Konten mit zweitem Faktor, Anmeldedienste, Gäste
  for (const p of [done, outside, admin]) check((await p.call('GET', '/api/boards')).status === 200, `Zwei-Faktor-Pflicht: sperrt ${p.name} aus`);
  check((await page(outside, '/')) === '200' && (await guest.call('GET', `/api/boards/${ids.id}`)).status === 200 && !(await kept.next()).includes('"reload"'), 'Zwei-Faktor-Pflicht: sperrt Gäste oder Anmeldedienste aus');
  const again = await new Person('nochmal').call('POST', '/api/auth/login', { login: 'pflicht-offen@example.org', password: PASSWORD });
  check(again.status === 200 && again.data.mfaSetup === true, `Zwei-Faktor-Pflicht: Anmeldung → ${again.status}`);
  const me = await late.json('GET', '/api/auth/me');
  check(me.mfaSetup === true && me.mfaForAll === true && (await done.json('GET', '/api/auth/me')).mfaSetup === false && (await outside.json('GET', '/api/auth/me')).mfaForAll === false, 'Zwei-Faktor-Pflicht: eigene Angaben');
  check((await late.call('POST', '/api/auth/2fa/setup', { password: 'falsch-falsch' })).status !== 200, 'Zwei-Faktor-Pflicht: Einrichten ohne Kennwort');
  await enrol(late);
  check((await late.call('GET', own.url)).status === 200 && (await viaApi(keys.late)).status === 200 && (await page(late, '/')) === '200', 'Zwei-Faktor-Pflicht: nach dem Einrichten gesperrt');
  check((await page(late, `/login?setup=1&next=${encodeURIComponent(`/board/${own.id}`)}`)) === `302 /board/${own.id}` && (await page(late, '/login?setup=1&next=//boese.example')) === '302 /', 'Zwei-Faktor-Pflicht: Ziel nach dem Einrichten in einem anderen Tab');
  // Ausschalten geht, führt aber gleich zurück zum Einrichten
  const second = await pollClient(late, own.url);
  await late.json('POST', '/api/auth/2fa/disable', { password: PASSWORD });
  check((await late.call('GET', own.url)).data?.code === 'mfa_setup' && (await late.call('GET', `${own.url}/poll?client=${second.client}`)).status === 403, 'Zwei-Faktor-Pflicht: nach dem Ausschalten offen');
  // Abmelden geht immer
  check((await late.call('POST', '/api/auth/logout')).status === 200, 'Zwei-Faktor-Pflicht: Abmelden');
  await set(false);
  check((await owner.call('GET', '/api/boards')).status === 200, 'Zwei-Faktor-Pflicht: nach dem Aufheben gesperrt');
  await admin.json('POST', '/api/auth/2fa/disable', { password: PASSWORD });
};
