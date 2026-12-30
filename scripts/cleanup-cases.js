'use strict';
// Fälle zum Aufräumen unbenutzter Boards (lib/board-cleanup.js) gegen Server und Datenbank, aufgerufen aus data-live-cases.js. Der Lauf findet hier im Prozess
// des Tests statt; die Zeit vergeht, indem Zeitpunkte in der Datenbank zurückgesetzt werden, unabhängig von Uhr und Tageszeit.
const cleanup = require('../lib/board-cleanup');
const boards = require('../lib/boards');

const day = (n, hour = 9) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, hour);
};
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
    const [entry] = (await admin.json('GET', '/api/admin/audit?event=cleanup_rule')).entries;
    check(entry?.details.before.startsWith('days=30 ') && entry.details.after.startsWith('days=180 action=archive'), `Aufräumen: Regel im Protokoll → ${JSON.stringify(entry?.details)}`);
    // Nachts nicht, danach genau das eine, jede Person mit einer Meldung, und am selben Tag nicht noch einmal
    await cleanup.run(day(0, 3));
    check(!(await t.noticed(late)), 'Aufräumen: nachts');
    await t.run();
    check((await t.noticed(late)) && !(await t.noticed(soon)) && (await t.state(late)) === 'open', 'Aufräumen: Grenze von 180 Tagen');
    await Promise.all([cleanup.run(day(0)), cleanup.run(day(0))]);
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
    const at = (await p.json('GET', '/api/cleanup/mine')).boards[0].movesAt;
    check(Math.abs(at - Date.now() - 14 * 86400000) < 2 * 3600000, `Aufräumen: genannter Tag → ${new Date(at).toISOString()}`);
    // Behalten: Mitbesitzer genügt; Bearbeitende, Fremde und Gäste nicht
    const keep = (who, id) => who.call('POST', '/api/boards/bulk', { action: 'keep', ids: [id] });
    const no = await keep(ed, a), stranger = await keep(co, kept);
    check(no.data.done.length === 0 && no.data.refused.length === 1 && stranger.data.done.length === 0 && !stranger.text.includes('Aufr') && (await t.noticed(a)) && (await t.noticed(kept)), `Aufräumen: Behalten ohne Recht → ${no.text} ${stranger.text}`);
    check((await keep(p, kept)).data.done.length === 1 && !(await t.noticed(kept)), 'Aufräumen: Behalten');
    check((await admin.json('GET', '/api/admin/audit?event=cleanup_kept')).entries.some((e) => e.details.board === kept), 'Aufräumen: Behalten fehlt im Protokoll');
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
    check((await boards.setArchived(dirty, true, 'true')) === false && (await boards.trash(dirty, null, null, 'true')) === false && d.archived === false, 'Aufräumen: Board mit offenen Änderungen verschoben');
    d.metaDirty = false;
    boards.forget(dirty);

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
    const ok = await admin.call('GET', url);
    check(ok.status === 200 && ok.text.includes('Aufr Geheimname') && ok.data.affected >= 1 && ok.data.countedSince > 0, `Aufräumen: Vorschau → ${ok.status}`);
    check((await admin.call('GET', '/api/admin/cleanup/preview?days=0&scope=all')).status === 400 && (await admin.call('GET', '/api/admin/cleanup/preview?days=180')).status === 400, 'Aufräumen: Vorschau ohne Dauer oder Bereich');
    check(!(await admin.json('GET', '/api/admin/audit?event=cleanup_previewed')).entries.some((e) => JSON.stringify(e).includes('Aufr Geheimname')), 'Aufräumen: Protokoll der Vorschau nennt Boards');
    for (const who of [reader, stranger]) {
      const seen = [(await who.call('GET', '/api/cleanup/mine?opened=1')).text, (await who.call('GET', '/api/notifications')).text].join();
      check(!seen.includes('Aufr') && !seen.includes(id), `Aufräumen: Fremde erfahren von der Ankündigung → ${seen.slice(0, 200)}`);
    }
    check(!(await db.one('SELECT cardinality(reached) AS n FROM board_cleanup WHERE board_id = $1', [id])).n, 'Aufräumen: Liste Fremder gilt als zugestellt');
    const keep = await stranger.call('POST', '/api/boards/bulk', { action: 'keep', ids: [id], partial: true }), none = await stranger.call('POST', '/api/boards/bulk', { action: 'keep', ids: ['gibtesnicht'], partial: true });
    check(keep.data.refused[0].error === none.data.refused[0].error && (await t.noticed(id)), `Aufräumen: Behalten verrät fremde Boards → ${keep.text}`);
    check((await admin.json('POST', '/api/boards/bulk', { action: 'keep', ids: [id] })).done.length === 1 && !(await t.noticed(id)), 'Aufräumen: Administration behält');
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
  const list = Array.from({ length: 22 }, (_, i) => ({ id: 'b' + i, name: `Board ${i}`, movesAt: new Date(2027, 0, 20) }));
  try {
    const yes = await notify.cleanupMail({ user, kind: 'board_unused', to: 'trash', boards: list });
    const [, subject, , text, button] = sent[0];
    check(yes === true && subject === 'Unbenutzte Boards werden bald aufgeräumt' && text[0].includes('Papierkorb') && text[1].raw === '20.01.2027: „Board 0“' && text.some((x) => x.raw === '+2') && button.url === 'https://board.test/#unbenutzt', `Aufräumen: E-Mail → ${JSON.stringify(sent[0]).slice(0, 300)}`);
    check((await notify.cleanupMail({ user: { ...user, notify_email: false }, kind: 'board_unused', to: 'trash', boards: list })) === false && sent.length === 1, 'Aufräumen: E-Mail trotz Abwahl im Profil');
  } finally {
    Object.assign(mail, { send: real.send });
    Object.assign(settings, { get: real.get, siteOrigin: real.siteOrigin, mailConfigured: real.mailConfigured });
  }
}

module.exports = [cleanupRule, cleanupMoves, cleanupSpared, cleanupTrash, cleanupRaces, cleanupRights, cleanupLetter];
