'use strict';
/*
 * Sicherung zurückspielen, wie es die README beschreibt: mit den Werkzeugen des App-Images gegen den mitgelieferten Server.
 *
 * Eine Datenbank mit älterem Schema wird gesichert und auf den heutigen Stand gebracht, danach kommt die Sicherung zurück.
 * Aufruf:  DATABASE_URL=postgres://…/testdb node scripts/test-restore.js   (braucht pg_dump, pg_restore und psql)
 * ACHTUNG: leert die angegebene Datenbank. Nur gegen eine leere Test-Datenbank ausführen.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Bitte DATABASE_URL auf eine Test-Datenbank setzen.');
  process.exit(2);
}
const { Pool } = require('pg');
const { migrateWith, SCHEMA_VERSION } = require('../lib/db');

const OLD = 44; // davor gab es Tabellen noch nicht, die auf boards und api_tokens verweisen
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-restore-'));
const root = path.join(__dirname, '..');
let failed = 0;
const check = (ok, text) => {
  if (!ok) failed++;
  console[ok ? 'log' : 'error'](`${ok ? '✓' : '✗'} ${text}`);
};
const dump = (...args) => execFileSync('pg_dump', [...args, `--dbname=${url}`], { maxBuffer: 1 << 28 });
// Aufbau ohne die Zeilen, die bei jedem Lauf anders sind
const structure = () => dump('--schema-only', '--no-owner').toString().split('\n').filter((l) => !/^\\(un)?restrict /.test(l)).join('\n');
const start = (args, input, env) => spawnSync(process.execPath, args, { cwd: root, input, encoding: 'utf8', env: { ...process.env, BACKUP_DIR: dir, ...env }, timeout: 90000 });
// Ohne die lange Wartezeit, ob die Anwendung wirklich ruht. Der erste erfolgreiche Lauf geht über den Befehl der Anleitung.
const restore = (name, input, env) => start(['-e', `require('./lib/restore').run(process.argv[1], { quietMs: 1500 })`, name], input, env);

// Eigener Pool je Abfrage: Beim Zurückspielen darf keine Verbindung offen sein
async function withDb(fn) {
  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    return await fn(pool);
  } finally {
    await pool.end();
  }
}
const state = () => withDb(async (p) => JSON.stringify([
  (await p.query('SELECT max(version) AS v FROM schema_migrations')).rows[0].v,
  (await p.query('SELECT id, name FROM boards ORDER BY id')).rows,
  (await p.query('SELECT id, data FROM elements ORDER BY id')).rows,
]));
const quiet = { log: () => {} };

(async () => {
  await withDb(async (p) => {
    const n = (await p.query(`SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public'`)).rows[0].n;
    if (n) throw new Error('Die Test-Datenbank ist nicht leer.');
    await migrateWith(p, { upTo: OLD, ...quiet });
    await p.query(`INSERT INTO users (username, email, password_hash, role) VALUES ('alt', 'alt@example.org', 'x', 'admin')`);
    await p.query(`INSERT INTO boards (id, name, owner_id) SELECT 'b1', 'Älteres Board', id FROM users WHERE username = 'alt'`);
    // Eine Anmeldung, ein Gast und ein zugeschickter Link von damals
    await p.query(`INSERT INTO users (username, password_hash, role) VALUES ('gast', 'x', 'guest')`);
    await p.query(`INSERT INTO sessions (token_hash, user_id, expires_at) SELECT 's-' || username, id, now() + interval '20 days' FROM users`);
    await p.query(`INSERT INTO tokens (token_hash, user_id, purpose, expires_at) SELECT 't-1', id, 'reset', now() + interval '1 day' FROM users WHERE username = 'alt'`);
    // Auch Text, der wie der Vorspann oder das Ende einer Sicherung aussieht, kommt unverändert zurück
    await p.query(`INSERT INTO elements (board_id, id, data) VALUES ('b1', 'e1', $1)`, [{ id: 'e1', type: 'sticky', text: 'Grüße\nSET transaction_timeout = 0;\n-- PostgreSQL database dump complete\n\\.\n' }]);
  });
  const before = await state(), shape = structure();
  fs.writeFileSync(path.join(dir, 'alt.dump'), dump('--format=custom', '--no-owner'));
  const plain = dump();

  // Der heutige Stand hat neuere Tabellen und andere Inhalte
  const upgrade = () => withDb(async (p) => {
    await migrateWith(p, quiet);
    await p.query(`INSERT INTO boards (id, name, owner_id) SELECT 'b2', 'Neueres Board', id FROM users WHERE username = 'alt'`);
    await p.query(`UPDATE boards SET name = 'geändert' WHERE id = 'b1'`);
    await p.query(`INSERT INTO unfinished_copies (board_id) VALUES ('b2')`);
  });
  await upgrade();
  const now = await state();

  const refused = async (r, text) => check(r.status === 1 && (await state()) === now, `${text}${r.status === 1 ? '' : `: Ende mit ${r.status}\n${r.stderr}`}`);
  await refused(restore('fehlt.dump'), 'Unbekannte Datei: abgelehnt, Datenbank unverändert');
  const whole = fs.readFileSync(path.join(dir, 'alt.dump'));
  fs.writeFileSync(path.join(dir, 'halb.dump'), whole.subarray(0, Math.floor(whole.length * 0.7)));
  await refused(restore('halb.dump'), 'Halbe Sicherung: abgelehnt, Datenbank unverändert');
  await refused(restore('-', plain.subarray(0, Math.floor(plain.length * 0.7))), 'Halbe Klartext-Sicherung: abgelehnt, Datenbank unverändert');
  await refused(restore('-', Buffer.from('-- Notiz\nSELECT 1;\n')), 'Keine Sicherung: abgelehnt, Datenbank unverändert');
  await refused(restore('-', Buffer.from('CREATE TABLE fremd (id int);\n\n-- PostgreSQL database dump complete\n\n')), 'Sicherung von etwas anderem: abgelehnt, Datenbank unverändert');
  await refused(restore('-', dump('--schema-only')), 'Sicherung ohne Daten: abgelehnt, Datenbank unverändert');
  await refused(restore('alt.dump', undefined, { RESTORE_UNTIL: '1' }), 'Abgelaufener Auftrag: abgelehnt, Datenbank unverändert');
  const busy = await withDb(async (p) => {
    await p.query('SELECT 1');
    return restore('alt.dump');
  });
  await refused(busy, 'Laufende Anwendung: abgelehnt, Datenbank unverändert');

  for (const [text, run] of [
    ['Sicherung vor dem Upgrade', () => start(['lib/restore.js', 'alt.dump'], undefined, { LOG_LEVEL: 'error' })],
    ['Dieselbe über die Standardeingabe', () => restore('-', whole)],
    ['Klartext-Sicherung', () => restore('-', plain)],
  ]) {
    const r = run();
    check(r.status === 0 && /kann wieder starten/.test(r.stdout), `${text}: eingespielt${/kann wieder starten/.test(r.stdout) ? '' : ' (ohne Meldung)'}${r.status === 0 ? '' : `, Ende mit ${r.status}\n${r.stdout}${r.stderr}`}`);
    check((await state()) === before, `${text}: Inhalt wie beim Sichern`);
    const open = await withDb(async (p) => [...(await p.query('SELECT token_hash FROM sessions UNION ALL SELECT token_hash FROM tokens')).rows.map((x) => x.token_hash), (await p.query('SELECT count(*)::int AS n FROM users')).rows[0].n]);
    check(open.join() === 's-gast,2' && /Alle melden sich neu an/.test(r.stdout + r.stderr), `${text}: Anmeldungen und Links von damals gelten nicht mehr → ${open}`);
    check(structure() === shape, `${text}: Aufbau wie beim Sichern, nichts Neueres übrig`);
    await upgrade(); // Das nächste Upgrade gelingt wieder
    check((await state()) === now, `${text}: danach wieder auf Schema ${SCHEMA_VERSION}`);
  }
})().catch((err) => {
  failed++;
  console.error(err);
}).finally(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `${failed} Fehler` : 'Zurückspielen in Ordnung');
  process.exit(failed ? 1 : 0);
});
