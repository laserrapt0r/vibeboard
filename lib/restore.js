'use strict';
// Spielt eine Sicherung der Datenbank zurück, während vibeboard angehalten ist:
//   node lib/restore.js <Datei>   Datei aus BACKUP_DIR oder Pfad
//   node lib/restore.js -         von der Standardeingabe
//   node lib/restore.js           listet die Sicherungen in BACKUP_DIR auf
// Liest beide Formate von pg_dump: „custom“ (Sicherung vor dem Upgrade) und Klartext. Alles läuft in einer Transaktion: Erst wird geleert, auch von
// Tabellen, die es in der Sicherung noch nicht gab, dann eingespielt. Scheitert etwas oder ist die Datei unvollständig, bleibt die Datenbank, wie sie war.
// Läuft mit den Werkzeugen dieses Images: Die im Container der Datenbank können älter sein als die, die gesichert haben.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { once } = require('events');
const log = require('./log').child('restore');
const db = require('./db');
const version = require('./version');

const HEAD_BYTES = 16384; // so weit reicht der Vorspann mit den Einstellungen der Sitzung mindestens
const TAIL_BYTES = 4096;
const COMPLETE = /\n-- PostgreSQL database dump complete\r?\n/;

// Nur das eigene Schema und nur, was keiner Erweiterung gehört. Das Schema selbst bleibt: Es gehört nicht auf jedem Server dem Benutzer der Anwendung.
const EMPTY = `DO $vb$
DECLARE r record;
BEGIN
  FOR r IN SELECT c.relname AS name, CASE c.relkind WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW' WHEN 'S' THEN 'SEQUENCE' ELSE 'TABLE' END AS kind
             FROM pg_class c WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'S')
              AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')
            ORDER BY c.relkind = 'S', c.relkind IN ('r', 'p') LOOP
    EXECUTE format('DROP %s IF EXISTS %I.%I CASCADE', r.kind, current_schema(), r.name);
  END LOOP;
  FOR r IN SELECT p.oid::regprocedure::text AS name FROM pg_proc p WHERE p.pronamespace = current_schema()::regnamespace AND p.prokind = 'f'
              AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e') LOOP
    EXECUTE 'DROP FUNCTION IF EXISTS ' || r.name || ' CASCADE';
  END LOOP;
END $vb$;
`;
const BEGIN = `BEGIN;
SET LOCAL statement_timeout = 0;
SET LOCAL idle_in_transaction_session_timeout = 0;
SET LOCAL client_min_messages = warning;
SELECT pg_advisory_xact_lock(${db.MIGRATION_LOCK});
${EMPTY}`;
// Eine vollständige Sicherung von etwas anderem darf nichts ersetzen
const COMMIT = `
DO $vb$ BEGIN
  IF (SELECT count(*) FROM pg_catalog.pg_tables WHERE tablename IN ('schema_migrations', 'boards', 'users')) < 3 THEN
    RAISE EXCEPTION 'Das ist keine Sicherung von vibeboard';
  END IF;
END $vb$;
COMMIT;
`;

// pg_dump 17 setzt eine Einstellung, die ältere Server nicht kennen. Nur im Vorspann, nie in den Daten.
const oldServers = (head) => head.replace(/^SET transaction_timeout = 0;\r?\n/m, '');

const ending = (child) => new Promise((resolve) => {
  child.once('error', (err) => resolve({ err }));
  child.once('close', (code) => resolve({ code }));
});

/** Die Sicherung als SQL, stückweise. file: Pfad oder null für die Standardeingabe */
async function* sqlOf(file, input = process.stdin) {
  const source = file ? fs.createReadStream(file) : input;
  const pieces = source[Symbol.asyncIterator]();
  const start = [];
  let n = 0;
  while (n < 5) {
    const { value, done } = await pieces.next();
    if (done) break;
    start.push(Buffer.from(value));
    n += value.length;
  }
  const first = Buffer.concat(start);
  const rest = async function* () {
    yield first;
    for (;;) {
      const { value, done } = await pieces.next();
      if (done) return;
      yield value;
    }
  };
  if (first.subarray(0, 5).toString('latin1') !== 'PGDMP') {
    yield* rest();
    return;
  }
  // Eine Datei liest pg_restore selbst: Darin kann es springen
  if (file) source.destroy();
  const tool = spawn('pg_restore', ['--no-owner', '--no-acl', '--file=-', ...(file ? [file] : [])], { stdio: [file ? 'ignore' : 'pipe', 'pipe', 'inherit'] });
  const end = ending(tool);
  if (!file) {
    tool.stdin.on('error', () => {}); // was schiefging, sagt das Ende des Programms
    require('stream').Readable.from(rest()).pipe(tool.stdin);
  }
  try {
    yield* tool.stdout;
    const { err, code } = await end;
    if (err || code) throw new Error(`pg_restore konnte die Sicherung nicht lesen${err ? ` (${err.code})` : ''}.`);
  } finally {
    tool.kill('SIGKILL');
  }
}

/** Dasselbe, umrahmt von einer Transaktion. Der Abschluss kommt nur, wenn die Sicherung bis zum Ende gelesen ist. */
async function* script(pieces) {
  yield BEGIN;
  let head = [], size = 0, tail = Buffer.alloc(0);
  const opened = () => {
    const text = oldServers(Buffer.concat(head).toString('latin1'));
    head = null;
    return Buffer.from(text, 'latin1');
  };
  for await (const piece of pieces) {
    const p = Buffer.from(piece);
    tail = Buffer.concat([tail, p.subarray(-TAIL_BYTES)]).subarray(-TAIL_BYTES);
    if (!head) {
      yield p;
      continue;
    }
    head.push(p);
    size += p.length;
    if (size >= HEAD_BYTES) yield opened();
  }
  if (head) yield opened();
  if (!COMPLETE.test(tail.toString('latin1'))) throw new Error('Die Sicherung ist unvollständig oder keine Sicherung von pg_dump.');
  yield COMMIT;
}

async function restore(file, input) {
  // Eben Beendetes braucht einen Moment, bis die Datenbank es abmeldet
  let others = 1;
  for (let i = 0; i < 10 && others; i++) {
    if (i) await new Promise((r) => setTimeout(r, 500));
    others = (await db.one('SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND usename = current_user AND pid <> pg_backend_pid()')).n;
  }
  if (others) throw new Error(`Mit der Datenbank bestehen noch ${others} andere Verbindungen. Bitte zuerst vibeboard anhalten.`);
  // Knappe Meldungen: Die ausführlichen zitieren den Inhalt der Zeile, an der es scheitert
  const psql = spawn('psql', ['--no-psqlrc', '--quiet', '--set=ON_ERROR_STOP=1', '--set=VERBOSITY=terse', '--set=SHOW_CONTEXT=never', ...(db.DATABASE_URL ? [`--dbname=${db.DATABASE_URL}`] : [])], { stdio: ['pipe', 'ignore', 'inherit'] });
  const end = ending(psql);
  let over = null;
  end.then((x) => (over = x));
  psql.stdin.on('error', () => {}); // psql endet beim ersten Fehler, das meldet end
  try {
    for await (const piece of script(sqlOf(file, input))) {
      if (over) break;
      if (!psql.stdin.write(piece)) await Promise.race([once(psql.stdin, 'drain').catch(() => {}), end]);
    }
    if (!over) psql.stdin.end();
    const { err, code } = await end;
    if (err || code) throw new Error(`Das Einspielen ist gescheitert${err ? ` (psql: ${err.code})` : ''}.`);
  } finally {
    psql.kill('SIGKILL'); // offen ist es nur noch nach einem Fehler: Die Datenbank verwirft dann alles
  }
}

async function main() {
  const name = process.argv[2], dir = process.env.BACKUP_DIR || '';
  if (!name) {
    const list = dir && fs.existsSync(dir) ? version.backupsIn(dir) : [];
    log.info(list.length ? 'Sicherungen vor Upgrades, neueste zuerst:' : 'Keine Sicherungen vor Upgrades gefunden.');
    for (const x of list) log.info(x.name);
    log.info('Zurückspielen: node lib/restore.js <Datei> oder „-“ für die Standardeingabe');
    return;
  }
  const file = name === '-' ? null : /[\\/]/.test(name) ? path.resolve(name) : path.join(dir, name);
  if (file && !fs.existsSync(file)) throw new Error('Diese Datei gibt es nicht.');
  log.info('Sicherung wird zurückgespielt');
  await restore(file);
  const [last] = await version.history(1);
  log.info('Sicherung zurückgespielt. vibeboard kann wieder starten.', { version: last?.version });
}

if (require.main === module) {
  main().then(() => 0, (err) => {
    log.error(`${err.message} Die Datenbank ist unverändert.`);
    return 1;
  }).then((code) => db.pool.end().catch(() => {}).then(() => process.exit(code)));
}

module.exports = { restore, script };
