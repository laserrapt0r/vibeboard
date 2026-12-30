'use strict';
// Fälle zum Aufräumen unbenutzter Boards (lib/board-cleanup.js) gegen Server und Datenbank, aufgerufen aus data-live-cases.js. Der Lauf findet hier im Prozess
// des Tests statt; die Zeit vergeht, indem Zeitpunkte in der Datenbank zurückgesetzt werden, unabhängig von Uhr und Tageszeit.
const cleanup = require('../lib/board-cleanup');
const boards = require('../lib/boards');

// Ein Bezugstag für alle Fälle: Beginnt der Test kurz vor Mitternacht, zählt er sonst einen Tag zu viel
const START = new Date();
const day = (n, hour = 9) => new Date(START.getFullYear(), START.getMonth(), START.getDate() + n, hour);
const OFF = { days: 0, action: 'archive', noticeDays: 14, scope: 'all', ids: [] };

function helpers({ admin, make, db, ownBoard }) {
  const notify = require('../lib/notify');
  const put = async (rule) => admin.call('PUT', '/api/admin/settings', { cleanup: { ...OFF, ...rule }, stands: (await admin.json('GET', '/api/admin/settings')).stands });
  const t = {
    put, letters: [], mail: async () => true,
    // Seit so vielen Tagen weder geöffnet noch geändert. Der Server hat das Board dann nicht mehr im Speicher offen, speichert also nichts nach.
    age: (id, days) => db.query(`UPDATE boards SET used_at = now() - $2 * interval '1 day', updated_at = now() - $2 * interval '1 day' WHERE id = $1`, [id, days]),
    old: async (p, name, days = 200) => {
      const b = await ownBoard(p, name);
      await t.age(b.id, days);
      return b.id;
    },
    run: async (n = 0) => {
      await db.query(`DELETE FROM settings WHERE key = 'board_cleanup'`);
      const real = notify.cleanupMail;
      notify.cleanupMail = async (m) => {
        t.letters.push(m);
        return t.mail(m);
      };
      try {
        await cleanup.run(day(n));
      } finally {
        notify.cleanupMail = real;
      }
    },
    // Tage vergehen, an jedem läuft es einmal
    pass: async (from, to) => {
      for (let n = from; n <= to; n++) {
        await db.query(`UPDATE board_cleanup SET noticed_at = noticed_at - interval '1 day'`);
        await t.run(n);
      }
    },
    noticed: async (id) => !!(await db.one('SELECT 1 AS ok FROM board_cleanup WHERE board_id = $1', [id])),
    state: async (id) => {
      const b = await db.one('SELECT archived_at, deleted_at FROM boards WHERE id = $1', [id]);
      return b.deleted_at ? 'trash' : b.archived_at ? 'archive' : 'open';
    },
    bell: async (p, kind) => (await p.json('GET', '/api/notifications')).items.filter((n) => n.kind === kind),
    why: async (id, rule = {}) => {
      const r = { ...OFF, days: 180, ...rule };
      const found = await admin.json('GET', `/api/admin/cleanup/preview?days=${r.days}&action=${r.action}&noticeDays=${r.noticeDays}&scope=${r.scope}&ids=${r.ids.join(',')}&limit=200`);
      const hit = found.items.find((b) => b.id === id);
      return hit ? hit.why : 'fehlt';
    },
    add: (id, p, role) => db.query('INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, $3)', [id, p.uid, role]),
    make,
    end: async () => {
      await put(OFF);
      await db.query('DELETE FROM board_cleanup');
      await db.query('UPDATE boards SET used_at = now()');
      await db.query(`DELETE FROM settings WHERE key = 'board_cleanup'`);
    },
  };
  return t;
}

/* ---- Regel und Zeitpunkte ---- */
async function cleanupRule(ctx) {
  const { check, db, admin } = ctx, t = helpers(ctx);
  const p = await t.make('aufr-regel');
  try {
    const [late, soon] = [await t.old(p, 'Aufräumen 181', 181), await t.old(p, 'Aufräumen 179', 179)];
    check((await admin.json('GET', '/api/admin/settings')).cleanup.days === 0, 'Aufräumen: von Haus aus eingeschaltet');
    await t.run();
    check(!(await t.noticed(late)) && !(await t.bell(p, 'board_unused')).length, 'Aufräumen: ohne Regel angekündigt');
    // Eingaben: Ein Bereich ohne Auswahl gilt nie ersatzweise für alle
    for (const bad of [{ days: 180, scope: 'teams', ids: [] }, { days: 180, scope: 'classes' }, { days: 180, scope: 'quatsch' }, { days: 180, action: 'delete' }, { days: 180, scope: 'teams', ids: ['1) OR (true'] }]) {
      const r = await t.put(bad);
      check(r.status === 400, `Aufräumen: ungültige Regel ${JSON.stringify(bad)} → ${r.status}`);
    }
    await t.put({ days: 5, noticeDays: 1 });
    const saved = (await admin.json('GET', '/api/admin/settings')).cleanup;
    check(saved.days === 30 && saved.noticeDays === 7 && saved.action === 'archive', `Aufräumen: Grenzen der Regel → ${JSON.stringify(saved)}`);
    await t.put({ days: 180 });
    // Einträge ins Protokoll entstehen nach der Antwort
    check(await ctx.auditEntry(admin, 'cleanup_rule', (e) => e.details.before.startsWith('days=30 ') && e.details.after.startsWith('days=180 action=archive')), 'Aufräumen: Regel fehlt im Protokoll');
    // Nachts nicht, danach genau das eine, jede Person mit einer Meldung, und am selben Tag nicht noch einmal
    await cleanup.run(day(0, 3));
    check(!(await t.noticed(late)), 'Aufräumen: nachts');
    await t.run();
    check((await t.noticed(late)) && !(await t.noticed(soon)) && (await t.state(late)) === 'open', 'Aufräumen: Grenze von 180 Tagen');
    await db.query(`DELETE FROM settings WHERE key = 'board_cleanup'`);
    await Promise.all([cleanup.run(day(0)), cleanup.run(day(0))]);
    const { value } = await db.one(`SELECT value FROM settings WHERE key = 'board_cleanup'`);
    check(value.tries === 1 && value.done, `Aufräumen: zwei Läufe zugleich → ${JSON.stringify(value)}`);
    await t.run();
    check((await t.bell(p, 'board_unused')).length === 1, 'Aufräumen: doppelter Lauf meldet doppelt');
    check((await db.one('SELECT runs FROM board_cleanup WHERE board_id = $1', [late])).runs === 0, 'Aufräumen: derselbe Tag zählt mehrfach');
    // Die Uhr der Datenbank springt vor: verstrichen ist die Frist, stattgefunden hat der Lauf aber nicht
    await db.query(`UPDATE board_cleanup SET noticed_at = noticed_at - interval '400 days'`);
    await t.run(1);
    check((await t.state(late)) === 'open' && (await t.noticed(late)), 'Aufräumen: Uhrsprung oder Stillstand verkürzt die Hinweisfrist');
    // Die Uhr des Servers ging vor und wieder richtig: Der Tag zählt nicht, und es geht danach weiter
    await t.run(500);
    await t.run(2);
    await t.run(3);
    check((await db.one('SELECT runs FROM board_cleanup WHERE board_id = $1', [late])).runs === 3, `Aufräumen: Tage nach falscher Uhr → ${(await db.one('SELECT runs FROM board_cleanup WHERE board_id = $1', [late])).runs}`);
    // Genug Läufe, aber die Frist ist noch nicht um
    await db.query('UPDATE board_cleanup SET runs = 100, noticed_at = now()');
    await t.run(4);
    check((await t.state(late)) === 'open', 'Aufräumen: vor Ablauf der Hinweisfrist');
    // Eine andere Regel beginnt von vorn, dieselbe noch einmal gespeichert nicht
    await t.put({ days: 180 });
    check(await t.noticed(late), 'Aufräumen: unveränderte Regel verwirft Ankündigungen');
    await t.put({ days: 180, action: 'trash' });
    check(!(await t.noticed(late)), 'Aufräumen: Ankündigungen überleben eine neue Regel');
  } finally {
    await t.end();
  }
}

/* ---- Genannter Tag: vor und nach dem Lauf, und nach einem Tag ohne Lauf ---- */
async function cleanupDays(ctx) {
  const { check } = ctx, t = helpers(ctx);
  const p = await t.make('aufr-tage');
  try {
    const id = await t.old(p, 'Aufr Tage');
    await t.put({ days: 180 });
    await t.run();
    const told = [t.letters[0].boards[0].movesAt], want = (n) => day(n, 7).getTime();
    const shown = async (n, hour) => {
      const at = (await cleanup.mine({ id: p.uid }, false, day(n, hour))).boards[0]?.movesAt;
      told.push(at);
      return at;
    };
    check(told[0] === want(14) && (await shown(0, 9)) === want(14), `Aufräumen: Tag in E-Mail und Liste → ${told.map((x) => new Date(x).toISOString())}`);
    const wrong = [];
    for (let n = 1; n <= 14; n++) {
      if (n === 5) continue; // Der Server steht einen Tag
      const due = n < 5 ? 14 : 15;
      if ((await shown(n, 3)) !== want(due)) wrong.push(`${n} vorher`);
      await t.pass(n, n);
      if ((await shown(n, 9)) !== want(due)) wrong.push(`${n} nachher`);
    }
    check(!wrong.length && (await t.state(id)) === 'open', `Aufräumen: genannter Tag stimmt nicht: ${wrong}`);
    // Am Morgen des Tages selbst, noch vor dem Lauf
    check((await shown(15, 3)) === want(15), 'Aufräumen: am letzten Morgen steht der nächste Tag da');
    await t.pass(15, 15);
    check((await t.state(id)) === 'archive' && told.every((at) => at <= want(15)), 'Aufräumen: früher verschoben als genannt');
  } finally {
    await t.end();
  }
}

/* ---- Vom Hinweis bis ins Archiv ---- */
async function cleanupMoves(ctx) {
  const { check, db, admin } = ctx, t = helpers(ctx);
  const [p, co, ed] = [await t.make('aufr-besitz'), await t.make('aufr-mit'), await t.make('aufr-bearb')];
  try {
    const [a, b, kept, opened, changed] = [await t.old(p, 'Aufr A', 300), await t.old(p, 'Aufr B', 299), await t.old(p, 'Aufr Behalten'), await t.old(p, 'Aufr Geöffnet'), await t.old(p, 'Aufr Geändert')];
    await t.add(a, co, 'owner');
    await t.add(a, ed, 'editor');
    await t.put({ days: 180 });
    await t.run();
    const [mine, theirs] = [await t.bell(p, 'board_unused'), await t.bell(co, 'board_unused')];
    check(mine.length === 1 && mine[0].excerpt.endsWith(' +2') && !mine[0].boardId && theirs.length === 1 && theirs[0].excerpt === 'Aufr A' && !(await t.bell(ed, 'board_unused')).length, `Aufräumen: Meldungen → ${JSON.stringify([mine, theirs])}`);
    check(t.letters.length === 2 && t.letters.find((m) => String(m.user.id) === p.uid).boards.length === 5, `Aufräumen: E-Mails → ${t.letters.map((m) => m.boards.length)}`);
    // Eigene Liste
    const list = async (who) => (await who.json('GET', '/api/cleanup/mine')).boards.map((x) => x.name).sort().join();
    check((await list(p)) === 'Aufr A,Aufr B,Aufr Behalten,Aufr Geändert,Aufr Geöffnet' && (await list(co)) === 'Aufr A' && (await list(ed)) === '' && (await list(admin)) === '', `Aufräumen: eigene Liste → ${await list(p)} | ${await list(co)} | ${await list(ed)} | ${await list(admin)}`);
    // Behalten: Bearbeitende und Fremde nicht, Mitbesitzer und Gäste siehe cleanupRights
    const keep = (who, id) => who.call('POST', '/api/boards/bulk', { action: 'keep', ids: [id] });
    const no = await keep(ed, a), stranger = await keep(co, kept);
    check(no.data.done.length === 0 && no.data.refused.length === 1 && stranger.data.done.length === 0 && !stranger.text.includes('Aufr') && (await t.noticed(a)) && (await t.noticed(kept)), `Aufräumen: Behalten ohne Recht → ${no.text} ${stranger.text}`);
    check((await keep(p, kept)).data.done.length === 1 && !(await t.noticed(kept)), 'Aufräumen: Behalten');
    check(await ctx.auditEntry(admin, 'cleanup_kept', (e) => e.details.board === kept), 'Aufräumen: Behalten fehlt im Protokoll');
    // Ansehen und Ändern gelten als Nutzung, das Vorschaubild der Übersicht nicht
    const used = async (id) => (await db.one(`SELECT used_at > now() - interval '1 hour' AS now FROM boards WHERE id = $1`, [id])).now;
    await ed.call('GET', `/api/boards/${a}/thumb`);
    await ed.json('GET', '/api/boards');
    check(!(await used(a)), 'Aufräumen: Übersicht zählt als Nutzung');
    await p.call('GET', `/api/boards/${opened}/events?client=aufraeumen00001&transport=poll`);
    check(await used(opened), 'Aufräumen: Öffnen zählt nicht');
    await db.query('UPDATE boards SET updated_at = now() WHERE id = $1', [changed]);
    await t.pass(1, 13);
    check((await t.state(a)) === 'open' && (await t.noticed(a)) && !(await t.noticed(opened)) && !(await t.noticed(changed)), 'Aufräumen: nach 13 Tagen');
    check((await t.bell(p, 'board_unused')).length === 1, 'Aufräumen: jeden Tag eine neue Meldung');
    // Ein laufender Timer im Board verhindert das Archivieren nicht
    await db.query(`UPDATE boards SET session = session || '{"timer": {"endsAt": 1, "duration": 60}}' WHERE id = $1`, [b]);
    await t.pass(14, 14);
    const states = [await t.state(a), await t.state(b), await t.state(kept), await t.state(opened), await t.state(changed)].join();
    check(states === 'archive,archive,open,open,open', `Aufräumen: nach der Hinweisfrist → ${states}`);
    const [done] = await t.bell(p, 'board_tidied');
    check(done?.excerpt === 'Aufr A, Aufr B' && done.tidied === 'archive' && (await t.bell(co, 'board_tidied')).length === 1 && !(await t.bell(ed, 'board_tidied')).length, `Aufräumen: Meldung danach → ${JSON.stringify(done)}`);
    check((await admin.json('GET', '/api/admin/audit?event=cleanup_moved')).entries.filter((e) => [a, b].includes(e.details.board) && e.details.to === 'archive').length === 2, 'Aufräumen: fehlt im Protokoll');
    // Wer nicht mehr Besitzer ist, erfährt auch aus alten Meldungen keinen Namen mehr
    await db.query('DELETE FROM board_members WHERE board_id = $1 AND user_id = $2', [a, co.uid]);
    check(!(await co.call('GET', '/api/notifications')).text.includes('Aufr A'), 'Aufräumen: Meldung nennt ein fremdes Board');
    // Zurückgeholt gilt es als eben benutzt
    await db.query(`UPDATE boards SET used_at = now() - interval '300 days', updated_at = now() - interval '300 days' WHERE id = $1`, [a]);
    await p.json('DELETE', `/api/boards/${a}/archive`);
    check((await t.state(a)) === 'open' && (await used(a)), 'Aufräumen: Zurückholen beginnt die Frist nicht neu');
  } finally {
    await t.end();
  }
}

/* ---- Was stehen bleibt, jeweils mit Gegenprobe ---- */
async function cleanupSpared(ctx) {
  const { check, db, admin } = ctx, t = helpers(ctx);
  const [p, off] = [await t.make('aufr-schutz'), await t.make('aufr-gesperrt')];
  let hold = null;
  try {
    await t.put({ days: 180 });
    const soon = `now() + interval '5 days'`;
    const cases = {
      embed: [(id) => db.query('INSERT INTO board_embeds (board_id, token_hash, created_by) VALUES ($1, $2, $3)', [id, 'aufr-e' + id, p.uid]), (id) => db.query('UPDATE board_embeds SET revoked_at = now() WHERE board_id = $1', [id])],
      display: [(id) => db.query(`INSERT INTO board_displays (board_id, token_hash, created_by, expires_at) VALUES ($1, $2, $3, ${soon})`, [id, 'aufr-d' + id, p.uid]), (id) => db.query(`UPDATE board_displays SET expires_at = now() - interval '1 minute' WHERE board_id = $1`, [id])],
      guestLink: [(id) => db.query(`INSERT INTO guest_links (board_id, token_hash, role, created_by, expires_at) VALUES ($1, $2, 'viewer', $3, ${soon})`, [id, 'aufr-g' + id, p.uid]), (id) => db.query(`UPDATE guest_links SET expires_at = now() - interval '1 minute' WHERE board_id = $1`, [id])],
      templateLink: [(id) => db.query(`INSERT INTO template_links (board_id, token_hash, created_by, expires_at, max_uses) VALUES ($1, $2, $3, ${soon}, 2)`, [id, 'aufr-t' + id, p.uid]), (id) => db.query('UPDATE template_links SET uses = 2 WHERE board_id = $1', [id])],
      synced: [async (id) => {
        const other = await ctx.ownBoard(p, 'Aufr zeigt Kopie'), ref = 'aufr'.repeat(6);
        await db.query(`INSERT INTO synced_areas (id, board_id, element_ids, fingerprint) VALUES ($1, $2, '{x}', 'aufr')`, [ref, id]);
        await db.query('INSERT INTO elements (board_id, id, data) VALUES ($1, $2, $3)', [other.id, 'kopie', { id: 'kopie', type: 'synced', syncRef: ref }]);
        return other.id;
      }, (id, other) => db.query('UPDATE boards SET deleted_at = now() WHERE id = $1', [other])],
      kept: [async (id) => (hold = (await admin.json('POST', '/api/admin/holds', { label: 'Aufräumen', boardId: id })).id), async () => {
        await admin.json('POST', `/api/admin/holds/${hold}/end`);
        // Auch die Nachfrist zählt noch
        await t.run();
        check(!(await t.noticed(ids.kept)), 'Aufräumen: Nachfrist der Aufbewahrung');
        await db.query(`UPDATE legal_holds SET ended_at = now() - interval '8 days' WHERE id = $1`, [hold]);
      }],
      owner: [(id) => db.query('UPDATE boards SET owner_id = $2 WHERE id = $1', [id, off.uid]), (id) => db.query('UPDATE boards SET owner_id = $2 WHERE id = $1', [id, p.uid])],
    };
    await db.query(`UPDATE users SET status = 'disabled' WHERE id = $1`, [off.uid]);
    const ids = {}, more = {};
    for (const [k, [set]] of Object.entries(cases)) {
      ids[k] = await t.old(p, 'Aufr ' + k);
      more[k] = await set(ids[k]);
      await t.age(ids[k], 200);
    }
    await t.run();
    for (const k of Object.keys(cases)) check(!(await t.noticed(ids[k])) && (await t.why(ids[k])) === k, `Aufräumen: Ausnahme ${k} → ${await t.noticed(ids[k])} ${await t.why(ids[k])}`);
    for (const [k, [, undo]] of Object.entries(cases)) await undo(ids[k], more[k]);
    await t.run();
    for (const k of Object.keys(cases)) check((await t.noticed(ids[k])) && (await t.why(ids[k])) === null, `Aufräumen: Gegenprobe ${k} → ${await t.noticed(ids[k])} ${await t.why(ids[k])}`);
    // Beginnt die Ausnahme erst nach der Ankündigung, bleibt das Board ebenso stehen
    await db.query('UPDATE board_embeds SET revoked_at = NULL WHERE board_id = $1', [ids.embed]);
    await db.query(`UPDATE board_cleanup SET runs = 50, noticed_at = now() - interval '50 days'`);
    await t.run(1);
    check((await t.state(ids.embed)) === 'open' && !(await t.noticed(ids.embed)) && (await t.state(ids.display)) === 'archive', 'Aufräumen: Ausnahme nach der Ankündigung');
    check((await t.why(ids.display)) === 'fehlt', 'Aufräumen: archiviertes Board noch in der Vorschau');
  } finally {
    await t.end();
  }
}

/* ---- Papierkorb, Ausfall der E-Mail, Bereich ---- */
async function cleanupTrash(ctx) {
  const { check, db, admin } = ctx, t = helpers(ctx);
  const [p, q, silent] = [await t.make('aufr-post'), await t.make('aufr-ohne'), await t.make('aufr-liste')];
  try {
    const [sent, lost, seen] = [await t.old(p, 'Aufr Post'), await t.old(q, 'Aufr ohne Post'), await t.old(silent, 'Aufr gesehen')];
    await t.put({ days: 180, action: 'trash' });
    t.mail = async (m) => {
      if (String(m.user.id) !== p.uid) throw new Error('Probe: Mailserver weg');
      return true;
    };
    await t.run();
    check((await t.bell(q, 'board_unused')).length === 1, 'Aufräumen: ohne E-Mail fehlt auch die Glocke');
    await q.json('GET', '/api/cleanup/mine'); // nur die Zahl für die Übersicht
    await silent.json('GET', '/api/cleanup/mine?opened=1');
    await t.pass(1, 14);
    const states = [await t.state(sent), await t.state(lost), await t.state(seen)].join();
    check(states === 'trash,archive,trash', `Aufräumen: Papierkorb nur mit erreichter Person → ${states}`);
    const [note] = await t.bell(p, 'board_tidied');
    check(note?.excerpt === 'Aufr Post' && note.tidied === 'trash', `Aufräumen: Meldung zum Papierkorb → ${JSON.stringify(note)}`);
    await t.age(sent, 300);
    await p.json('POST', `/api/trash/${sent}/restore`);
    check((await t.why(sent)) === 'fehlt', 'Aufräumen: aus dem Papierkorb zurück und sofort wieder unbenutzt');

    // Bereich: Boards eines Teams. Ist es gelöscht, gilt die Regel für niemanden.
    const team = await admin.json('POST', '/api/teams', { name: 'Aufräumteam' }), tid = String(team.id || team.team.id);
    const [inside, outside] = [await t.old(p, 'Aufr Team'), await t.old(p, 'Aufr kein Team')];
    await db.query('UPDATE boards SET team_id = $2 WHERE id = $1', [inside, tid]);
    await t.put({ days: 180, scope: 'teams', ids: [tid] });
    await t.run();
    check((await t.noticed(inside)) && !(await t.noticed(outside)), 'Aufräumen: Bereich Team');
    await db.query('DELETE FROM teams WHERE id = $1', [tid]);
    await db.query(`UPDATE board_cleanup SET runs = 50, noticed_at = now() - interval '50 days'`);
    await t.run(1);
    check((await t.state(inside)) === 'open' && !(await t.noticed(inside)) && !(await t.noticed(outside)), 'Aufräumen: Regel eines gelöschten Teams gilt für andere');
    const k = await db.one(`INSERT INTO board_classes (name, color, position) VALUES ('Aufräumstufe', '#1971c2', 99) RETURNING id`);
    await db.query('UPDATE boards SET class_id = $2 WHERE id = $1', [outside, k.id]);
    check((await t.why(outside, { scope: 'classes', ids: [String(k.id)] })) === null && (await t.why(inside, { scope: 'classes', ids: [String(k.id)] })) === 'fehlt', 'Aufräumen: Bereich Vertraulichkeitsstufe');
    await db.query('UPDATE boards SET class_id = NULL WHERE id = $1', [outside]);
    await db.query('DELETE FROM board_classes WHERE id = $1', [k.id]);
  } finally {
    await t.end();
  }
}

/* ---- Papierkorb nur, wenn der Hauptbesitzer es selbst weiß: Nur er kann es dort zurückholen ---- */
async function cleanupOwner(ctx) {
  const { check, db } = ctx, t = helpers(ctx);
  const [p, silent, locked, co] = [await t.make('aufr-haupt'), await t.make('aufr-unerreicht'), await t.make('aufr-gesperrt2'), await t.make('aufr-mit2')];
  try {
    const [known, unknown, gone] = [await t.old(p, 'Aufr bekannt'), await t.old(silent, 'Aufr unerreicht'), await t.old(locked, 'Aufr gesperrt')];
    for (const id of [known, unknown, gone]) await t.add(id, co, 'owner');
    t.mail = async (m) => String(m.user.id) !== silent.uid;
    await t.put({ days: 180, action: 'trash' });
    await t.run();
    const list = await co.json('GET', '/api/cleanup/mine');
    check(list.boards.length === 3 && list.boards.every((b) => b.own === false) && list.trashDays > 0 && (await p.json('GET', '/api/cleanup/mine')).boards[0].own === true, `Aufräumen: Liste unterscheidet Mitbesitzer nicht → ${JSON.stringify(list)}`);
    await db.query(`UPDATE users SET status = 'disabled' WHERE id = $1`, [locked.uid]);
    await t.pass(1, 14);
    const states = [await t.state(known), await t.state(unknown), await t.state(gone)].join();
    check(states === 'trash,archive,archive', `Aufräumen: Papierkorb ohne den Hauptbesitzer → ${states}`);
    const [mine] = await t.bell(p, 'board_tidied'), theirs = await t.bell(co, 'board_tidied'), inTrash = theirs.find((n) => n.tidied === 'trash');
    check(mine.own === true && mine.tidied === 'trash' && theirs.length === 2 && inTrash.own === false && inTrash.excerpt === 'Aufr bekannt' && theirs.find((n) => n.tidied === 'archive').excerpt.split(', ').sort().join() === 'Aufr gesperrt,Aufr unerreicht', `Aufräumen: Meldungen an Mitbesitzer → ${JSON.stringify(theirs)}`);
    const letter = t.letters.find((m) => String(m.user.id) === co.uid && m.kind === 'board_tidied' && m.to === 'trash');
    check(letter?.own === false && letter.boards.length === 1, 'Aufräumen: E-Mail an Mitbesitzer nicht unterschieden');
    // Die Bedingung steht auch im UPDATE: Zwischen Auswahl und Verschieben wechselt der Besitzer
    const late = await t.old(p, 'Aufr Wechsel');
    await t.add(late, co, 'owner');
    await t.run(15);
    await db.query(`UPDATE board_cleanup SET runs = 50, noticed_at = now() - interval '50 days'`);
    const real = boards.trash;
    boards.trash = async (id, ...args) => {
      if (id === late) await db.query('UPDATE boards SET owner_id = $2 WHERE id = $1', [id, silent.uid]);
      return real(id, ...args);
    };
    await t.run(16);
    boards.trash = real;
    check((await t.state(late)) === 'open', `Aufräumen: nach Besitzwechsel im Papierkorb → ${await t.state(late)}`);
  } finally {
    await t.end();
  }
}

/* ---- Meldung nach dem Verschieben: nach einem Abbruch nachgeholt, nie doppelt, nie falsch ---- */
async function cleanupReport(ctx) {
  const { check, db, admin } = ctx, t = helpers(ctx);
  const [p, co, heir] = [await t.make('aufr-abbruch'), await t.make('aufr-abbruch2'), await t.make('aufr-erbin')];
  const notify = require('../lib/notify'), real = { note: notify.cleanupNote, archive: boards.setArchived };
  const names = async (who) => (await t.bell(who, 'board_tidied')).map((n) => n.excerpt).sort().join('|');
  const due = () => db.query(`UPDATE board_cleanup SET runs = 50, noticed_at = now() - interval '50 days', reached = told WHERE moved_to IS NULL`);
  // Der Server endet, bevor jemand vom Verschieben erfährt. ok: wer seine Meldung noch bekommt
  const cut = (ok = () => false) => (notify.cleanupNote = async (c, user, m) => {
    if (m.kind === 'board_tidied' && !ok(String(user.id))) throw new Error('Probe: Abbruch');
    return real.note(c, user, m);
  });
  let n = 0;
  try {
    // Zwei Besitzer, einer erfährt es noch
    const both = await t.old(p, 'Aufr halb');
    await t.add(both, co, 'owner');
    await t.put({ days: 180 });
    await t.run(n);
    await due();
    cut((uid) => uid === p.uid);
    await t.run(++n);
    check((await t.state(both)) === 'archive' && (await names(p)) === 'Aufr halb' && !(await names(co)) && (await t.noticed(both)), 'Aufräumen: Vermerk weg, bevor alle es wissen');
    check((await db.query(`SELECT 1 FROM audit_log WHERE event = 'cleanup_moved' AND details->>'board' = $1`, [both])).rows.length === 1, 'Aufräumen: nach einem Abbruch fehlt das Protokoll');
    notify.cleanupNote = real.note;
    // Zurückgeholt oder von Hand anders verschoben: Die Meldung nennt es nicht mehr. Wieder von Hand im Archiv: auch nicht, das war nicht das Aufräumen.
    await p.json('DELETE', `/api/boards/${both}/archive`);
    check(!(await names(p)), `Aufräumen: Meldung nach dem Zurückholen → ${await names(p)}`);
    await p.json('POST', `/api/boards/${both}/archive`);
    check(!(await names(p)), `Aufräumen: Meldung nach dem Archivieren von Hand → ${await names(p)}`);
    await db.query(`UPDATE boards SET archived_at = c.moved_at FROM board_cleanup c WHERE c.board_id = boards.id AND boards.id = $1`, [both]);
    check((await names(p)) === 'Aufr halb', 'Aufräumen: Gegenprobe, liegt noch dort');
    // Selbst eine abgeschaltete Regel lässt die Meldung nicht verfallen
    await t.put(OFF);
    await t.run(++n);
    await t.run(++n);
    check((await names(p)) === 'Aufr halb' && (await names(co)) === 'Aufr halb' && !(await t.noticed(both)), `Aufräumen: nachgeholte Meldung → ${await names(p)} / ${await names(co)}`);

    // Der Server endet zwischen Glocke und E-Mail: Der nächste Lauf verschickt sie, einmal. Ist das Board bis dahin zurückgeholt, nicht mehr.
    {
      const [late, gone] = [await t.old(p, 'Aufr Brief'), await t.old(co, 'Aufr Brief weg')], owed = notify.owedMails, got = (who) => t.letters.filter((m) => String(m.user.id) === who.uid && m.kind === 'board_tidied');
      await t.add(late, heir, 'owner');
      await t.put({ days: 180 });
      await t.run(++n);
      await due();
      t.letters.length = 0;
      let asked = 0; // zu Beginn des Laufs und noch einmal nach den Meldungen
      notify.owedMails = async () => {
        if (asked++) throw new Error('Probe: Ende vor der E-Mail');
        return owed();
      };
      await t.run(++n).catch(() => {});
      notify.owedMails = owed;
      check((await names(p)).includes('Aufr Brief') && !t.letters.length, 'Aufräumen: Ende vor der E-Mail, Vorbereitung');
      await co.json('DELETE', `/api/boards/${gone}/archive`);
      await t.put(OFF);
      await t.run(++n);
      check(got(p).length === 1 && got(p)[0].boards.map((b) => b.name).join() === 'Aufr Brief' && got(p)[0].own && got(heir).length === 1 && !got(co).length, `Aufräumen: nachgeholte E-Mail → ${JSON.stringify(t.letters.map((m) => [m.user.id, m.boards.map((b) => b.name)]))}`);
      await t.run(++n);
      check(got(p).length === 1 && got(heir).length === 1, 'Aufräumen: E-Mail doppelt');
      await db.query('DELETE FROM boards WHERE id = ANY($1::text[])', [[late, gone]]);
    }

    // Zwischen Verschieben und Meldung: zurückgeholt, endgültig gelöscht, neuer Besitzer, von Hand wieder verschoben
    const [back, erased, passed, again] = [await t.old(p, 'Aufr zurück'), await t.old(p, 'Aufr gelöscht'), await t.old(p, 'Aufr vererbt'), await t.old(p, 'Aufr nochmal')];
    await t.put({ days: 180, action: 'trash' });
    await t.run(++n);
    await due();
    cut();
    await t.run(++n);
    check([await t.state(back), await t.state(erased), await t.state(passed), await t.state(again)].join() === 'trash,trash,trash,trash', 'Aufräumen: Vorbereitung');
    // Auch der nächste Lauf scheitert: Verschobenes gilt nicht mehr als unbenutzt, der Vermerk bleibt trotzdem
    await t.run(++n);
    check(await t.noticed(passed), 'Aufräumen: Vermerk nach zwei Abbrüchen weg');
    await p.json('POST', `/api/trash/${back}/restore`);
    await p.json('DELETE', `/api/trash/${erased}`);
    await db.query('UPDATE boards SET owner_id = $2 WHERE id = $1', [passed, heir.uid]);
    await p.json('POST', `/api/trash/${again}/restore`);
    await p.json('DELETE', `/api/boards/${again}`);
    notify.cleanupNote = real.note;
    await t.run(++n);
    await t.run(++n);
    check((await names(p)) === 'Aufr halb' && (await names(heir)) === 'Aufr vererbt' && (await t.bell(heir, 'board_tidied'))[0].own === true, `Aufräumen: Meldung über inzwischen Verändertes → ${await names(p)} / ${await names(heir)}`);
    check(!(await db.one('SELECT 1 AS ok FROM board_cleanup WHERE moved_to IS NOT NULL')) && (await t.state(back)) === 'open', 'Aufräumen: Vermerk bleibt liegen');

    // Ein Fehler nach dem Verschieben eines Boards hält die übrigen nicht auf, und auch dieses wird gemeldet
    const three = [await t.old(co, 'Aufr 1', 303), await t.old(co, 'Aufr 2', 302), await t.old(co, 'Aufr 3', 301)];
    await t.put({ days: 180 });
    await t.run(++n);
    await due();
    boards.setArchived = async (id, ...args) => {
      const r = await real.archive(id, ...args);
      if (id === three[1]) throw new Error('Probe: danach');
      return r;
    };
    await t.run(++n);
    boards.setArchived = real.archive;
    check((await names(co)) === 'Aufr 1, Aufr 2, Aufr 3|Aufr halb' && (await Promise.all(three.map(t.state))).join() === 'archive,archive,archive', `Aufräumen: Fehler bei einem Board → ${await names(co)}`);
    // Die Glocke nennt nur, was noch vorgemerkt ist
    const [kept, left] = [await t.old(heir, 'Aufr doch'), await t.old(heir, 'Aufr übrig')];
    await t.run(++n);
    check((await t.bell(heir, 'board_unused'))[0]?.excerpt === 'Aufr doch, Aufr übrig' || (await t.bell(heir, 'board_unused'))[0]?.excerpt === 'Aufr übrig, Aufr doch', 'Aufräumen: Ankündigung');
    await heir.json('POST', '/api/boards/bulk', { action: 'keep', ids: [kept] });
    check((await t.bell(heir, 'board_unused')).map((x) => x.excerpt).join() === 'Aufr übrig', 'Aufräumen: Glocke nennt Behaltenes');
    await cleanup.touch({ id: left, used_at: new Date(0) });
    check(!(await t.bell(heir, 'board_unused')).length && (await admin.json('GET', '/api/admin/settings')).cleanup.days === 180, 'Aufräumen: Glocke nennt Benutztes');
  } finally {
    notify.cleanupNote = real.note;
    boards.setArchived = real.archive;
    await t.end();
  }
}

/* ---- Gleichzeitig: Öffnen während des Laufs, Besitzwechsel, Tagesgrenze ---- */
async function cleanupRaces(ctx) {
  const { check, db } = ctx, t = helpers(ctx);
  const [p, heir] = [await t.make('aufr-zugleich'), await t.make('aufr-erbe')];
  const dueNow = () => db.query(`UPDATE board_cleanup SET runs = 50, noticed_at = now() - interval '50 days', reached = told`);
  const real = { setArchived: boards.setArchived, trash: boards.trash, perDay: cleanup.LIMITS.perDay };
  const notify = require('../lib/notify'), note = notify.cleanupNote;
  try {
    // Zwischen Auswahl und UPDATE öffnet es jemand: Es bleibt, auch im Speicher unverändert
    for (const [action, fn] of [['archive', 'setArchived'], ['trash', 'trash']]) {
      const [opened, idle] = [await t.old(p, `Aufr offen ${action}`), await t.old(p, `Aufr still ${action}`)];
      await t.put({ days: 180, action });
      await t.run();
      await dueNow();
      const b = await boards.load(opened);
      boards[fn] = async (id, ...args) => {
        if (id === opened) await cleanup.touch(await db.one('SELECT id, used_at FROM boards WHERE id = $1', [id]));
        return real[fn](id, ...args);
      };
      await t.run(1);
      boards[fn] = real[fn];
      check((await t.state(opened)) === 'open' && b.archived === false && !b.removed && !b.restoring && boards.cache.get(opened) === b && (await t.state(idle)) === action, `Aufräumen: beim Öffnen verschoben (${action}) → ${await t.state(opened)} ${b.archived} ${b.removed} ${await t.state(idle)}`);
      boards.forget(opened);
    }
    // Im Speicher mit ungespeicherten Änderungen
    await t.put({ days: 180 });
    const dirty = await t.old(p, 'Aufr ungespeichert');
    await t.run();
    await dueNow();
    const d = await boards.load(dirty);
    d.metaDirty = true;
    check((await boards.setArchived(dirty, true, { where: 'true' })) === false && (await boards.trash(dirty, null, null, { where: 'true' })) === false && d.archived === false, 'Aufräumen: Board mit offenen Änderungen verschoben');
    d.metaDirty = false;
    boards.forget(dirty);
    // Jemand hat es offen
    boards.rooms.set(dirty, new Map());
    check((await boards.setArchived(dirty, true, { where: 'true' })) === false && (await boards.trash(dirty, null, null, { where: 'true' })) === false && (await t.state(dirty)) === 'open', 'Aufräumen: geöffnetes Board verschoben');
    await dueNow();
    await t.run(1);
    check((await t.state(dirty)) === 'open' && !(await t.noticed(dirty)) && (await db.one(`SELECT used_at > now() - interval '1 hour' AS now FROM boards WHERE id = $1`, [dirty])).now, 'Aufräumen: durchgehend geöffnet zählt nicht als Nutzung');
    boards.rooms.delete(dirty);
    boards.forget(dirty);
    await t.age(dirty, 200);
    await t.run(1);

    // Besitzwechsel nach der Ankündigung: Sie beginnt für die neue Person von vorn
    await db.query('UPDATE boards SET owner_id = $2 WHERE id = $1', [dirty, heir.uid]);
    await t.age(dirty, 200);
    await t.run(1);
    const row = await db.one('SELECT runs, told::text[] AS told FROM board_cleanup WHERE board_id = $1', [dirty]);
    check((await t.state(dirty)) === 'open' && row.runs === 0 && row.told.join() === heir.uid && (await t.bell(heir, 'board_unused')).length === 1, `Aufräumen: Besitzwechsel → ${JSON.stringify(row)}`);

    // Scheitert die Meldung, gilt das Board als nicht angekündigt
    const quiet = await t.old(p, 'Aufr stumm');
    notify.cleanupNote = async () => {
      throw new Error('Probe');
    };
    await t.run(1);
    notify.cleanupNote = note;
    await db.query(`UPDATE board_cleanup SET runs = 50, noticed_at = now() - interval '50 days' WHERE board_id = $1`, [quiet]);
    await t.run(2);
    const again = await db.one('SELECT runs, cardinality(told) AS told FROM board_cleanup WHERE board_id = $1', [quiet]);
    check((await t.state(quiet)) === 'open' && again.runs === 0 && again.told === 1, `Aufräumen: ohne Meldung verschoben → ${JSON.stringify(again)}`);

    // Höchstens so viele am Tag, auch wenn der Lauf nach einem Abbruch noch einmal beginnt
    await dueNow();
    cleanup.LIMITS.perDay = 1;
    await t.run(3);
    await db.query(`UPDATE settings SET value = value - 'done' WHERE key = 'board_cleanup'`);
    await cleanup.run(day(3));
    const moved = [await t.state(dirty), await t.state(quiet)].filter((s) => s === 'archive').length;
    check(moved === 1, `Aufräumen: Grenze je Tag → ${moved}`);
  } finally {
    Object.assign(boards, { setArchived: real.setArchived, trash: real.trash });
    cleanup.LIMITS.perDay = real.perDay;
    notify.cleanupNote = note;
    await t.end();
  }
}

/* ---- Rechte ---- */
async function cleanupRights(ctx) {
  const { check, admin, db, BASE } = ctx, t = helpers(ctx);
  const [p, reader, stranger] = [await t.make('aufr-recht'), await t.make('aufr-leser'), await t.make('aufr-fremd')];
  try {
    const id = await t.old(p, 'Aufr Geheimname');
    await t.add(id, reader, 'viewer');
    t.mail = async () => false; // abgeschaltet
    await t.put({ days: 180 });
    await t.run();
    const url = '/api/admin/cleanup/preview?days=180&scope=all';
    for (const who of [p, reader, stranger]) {
      const r = await who.call('GET', url), rule = await who.call('PUT', '/api/admin/settings', { cleanup: { days: 30 } });
      check(r.status === 403 && rule.status === 403 && !r.text.includes('Aufr'), `Aufräumen: Vorschau oder Regel ohne Administration → ${r.status} ${rule.status}`);
    }
    const before = Date.now() - 1000, ok = await admin.call('GET', url);
    check(ok.status === 200 && ok.text.includes('Aufr Geheimname') && ok.data.affected >= 1 && ok.data.countedSince > 0, `Aufräumen: Vorschau → ${ok.status}`);
    check((await admin.call('GET', '/api/admin/cleanup/preview?days=0&scope=all')).status === 400 && (await admin.call('GET', '/api/admin/cleanup/preview?days=180')).status === 400, 'Aufräumen: Vorschau ohne Dauer oder Bereich');
    // Erst wenn der Eintrag da ist, sagt sein Inhalt etwas
    check(await ctx.auditEntry(admin, 'cleanup_previewed', (e) => Date.parse(e.at) >= before && e.details.count === ok.data.affected), 'Aufräumen: Vorschau fehlt im Protokoll');
    check(!(await admin.json('GET', '/api/admin/audit?event=cleanup_previewed')).entries.some((e) => JSON.stringify(e).includes('Aufr Geheimname')), 'Aufräumen: Protokoll der Vorschau nennt Boards');
    for (const who of [reader, stranger]) {
      const seen = [(await who.call('GET', '/api/cleanup/mine?opened=1')).text, (await who.call('GET', '/api/notifications')).text].join();
      check(!seen.includes('Aufr') && !seen.includes(id), `Aufräumen: Fremde erfahren von der Ankündigung → ${seen.slice(0, 200)}`);
    }
    check(!(await db.one('SELECT cardinality(reached) AS n FROM board_cleanup WHERE board_id = $1', [id])).n, 'Aufräumen: Liste Fremder gilt als zugestellt');
    const keep = await stranger.call('POST', '/api/boards/bulk', { action: 'keep', ids: [id], partial: true }), none = await stranger.call('POST', '/api/boards/bulk', { action: 'keep', ids: ['gibtesnicht'], partial: true });
    check(keep.data.refused[0].error === none.data.refused[0].error && (await t.noticed(id)), `Aufräumen: Behalten verrät fremde Boards → ${keep.text}`);
    check((await admin.json('POST', '/api/boards/bulk', { action: 'keep', ids: [id] })).done.length === 1 && !(await t.noticed(id)), 'Aufräumen: Administration behält');
    // Mitbesitzer genügt, ein Gast des Boards nicht
    const both = await t.old(p, 'Aufr gemeinsam'), guest = new ctx.Person('gast');
    await t.add(both, reader, 'owner');
    await admin.json('PUT', '/api/admin/settings', { collab: { guestLinks: true } });
    const { token: invite } = await p.json('POST', `/api/boards/${both}/guest-links`, { role: 'commenter', days: 7 });
    await guest.json('POST', '/api/guest/join', { token: invite, name: 'Gast', consent: true });
    // Mit gültigem Gastlink bliebe es ohnehin stehen, darum hier von Hand vorgemerkt
    await db.query(`INSERT INTO board_cleanup (board_id, last_day) VALUES ($1, '2027-01-01')`, [both]);
    const asGuest = await guest.call('POST', '/api/boards/bulk', { action: 'keep', ids: [both], partial: true });
    check(!asGuest.data?.done?.length && (await t.noticed(both)) && !(await guest.call('GET', '/api/cleanup/mine')).text.includes('Aufr'), `Aufräumen: Gast behält → ${asGuest.status} ${asGuest.text}`);
    check((await reader.json('POST', '/api/boards/bulk', { action: 'keep', ids: [both] })).done.length === 1 && !(await t.noticed(both)), 'Aufräumen: Mitbesitzer kann nicht behalten');
    // Gerade geöffnet, auch wenn die letzte Nutzung lange zurückliegt
    const open = await t.old(p, 'Aufr eben offen');
    await ctx.pollClient(p, `/api/boards/${open}`);
    await t.age(open, 200);
    check((await t.why(open)) === 'open', `Aufräumen: geöffnetes Board in der Vorschau → ${await t.why(open)}`);
    // Die offenen Maßnahmen der vorherigen Retro stehen in der nächsten
    const [prev, next] = [await t.old(p, 'Aufr Retro 1'), await t.old(p, 'Aufr Retro 2')];
    await db.query('UPDATE boards SET prev_retro_id = $2 WHERE id = $1', [next, prev]);
    await p.json('GET', `/api/boards/${next}/previous-actions`);
    check((await t.why(prev)) === 'fehlt', 'Aufräumen: Vorgängerin einer Retro gilt als unbenutzt');
    // Die öffentliche API zählt als Nutzung
    await admin.json('PUT', '/api/admin/settings', { api: { enabled: true } });
    const { token } = await require('../lib/api-tokens').create(await db.one('SELECT * FROM users WHERE id = $1', [reader.uid]), { name: 'Aufr', scope: 'read' });
    await t.age(id, 200);
    const got = await fetch(`${BASE}/api/v1/boards/${id}`, { headers: { Authorization: `Bearer ${token}` } });
    check(got.status === 200 && (await t.why(id)) === 'fehlt', `Aufräumen: API zählt nicht als Nutzung → ${got.status}`);
  } finally {
    await t.end();
  }
}

/* ---- Text der E-Mail ---- */
async function cleanupLetter({ check }) {
  const mail = require('../lib/mail'), settings = require('../lib/settings'), notify = require('../lib/notify');
  const real = { send: mail.send, get: settings.get, siteOrigin: settings.siteOrigin, mailConfigured: settings.mailConfigured }, sent = [];
  const base = await settings.get(), on = { ...base, smtp: { ...base.smtp, host: 'mail.test', from: 'x@mail.test' }, collab: { ...base.collab, mentionEmails: true, trashDays: 30 } };
  mail.send = async (...args) => void sent.push(args);
  settings.get = async () => on;
  settings.mailConfigured = async () => true;
  settings.siteOrigin = async () => 'https://board.test';
  const user = { id: 1, email: 'a@example.org', locale: 'de', notify_email: true };
  const list = Array.from({ length: 22 }, (_, i) => ({ id: 'b' + i, name: `Board ${i}`, own: i !== 3, movesAt: new Date(2027, 0, 20) }));
  try {
    const yes = await notify.cleanupMail({ user, kind: 'board_unused', to: 'trash', boards: list });
    const [, subject, , text, button] = sent[0];
    check(yes === true && subject === 'Unbenutzte Boards werden bald aufgeräumt' && text[0].includes('Papierkorb') && text[1].raw === '20.01.2027: „Board 0“' && text.some((x) => x.raw === '+2') && text.includes('Im Papierkorb werden sie nach 30 Tagen endgültig gelöscht.') && text.includes('Bist du nur Mitbesitzer, kann dort nur der Besitzer das Board zurückholen.') && button.url === 'https://board.test/#unbenutzt', `Aufräumen: E-Mail → ${JSON.stringify(sent[0]).slice(0, 300)}`);
    check((await notify.cleanupMail({ user: { ...user, notify_email: false }, kind: 'board_unused', to: 'trash', boards: list })) === false && sent.length === 1, 'Aufräumen: E-Mail trotz Abwahl im Profil');
    // Danach: Nur der Besitzer findet es im Papierkorb
    await notify.cleanupMail({ user, kind: 'board_tidied', to: 'trash', own: true, boards: [list[0]] });
    await notify.cleanupMail({ user, kind: 'board_tidied', to: 'trash', own: false, boards: [list[3]] });
    await notify.cleanupMail({ user: { ...user, locale: 'en' }, kind: 'board_tidied', to: 'trash', own: false, boards: [{ name: 'Board 3', owner: 'Anna' }, { name: 'Board 4', owner: null }] });
    const [, his, other, named] = sent;
    check(named[3][1].raw === '“Board 3” (owner: Anna)' && named[3][2].raw === '„Board 4“' && named[3].includes('Im Papierkorb werden sie nach 30 Tagen endgültig gelöscht.'), `Aufräumen: Besitzer und Frist → ${JSON.stringify(named)}`);
    check(his[3].at(-1).startsWith('Aus dem Papierkorb kannst du sie 30 Tage') && his[4].url.endsWith('/#papierkorb') && !other[4] && other[3].at(-1).startsWith('Nur der Besitzer kann sie') && !other[3].some((x) => String(x).includes('kannst du')), `Aufräumen: E-Mail an Mitbesitzer → ${JSON.stringify(other).slice(0, 400)}`);
  } finally {
    Object.assign(mail, { send: real.send });
    Object.assign(settings, { get: real.get, siteOrigin: real.siteOrigin, mailConfigured: real.mailConfigured });
  }
}

module.exports = [cleanupRule, cleanupDays, cleanupMoves, cleanupSpared, cleanupTrash, cleanupOwner, cleanupReport, cleanupRaces, cleanupRights, cleanupLetter];
