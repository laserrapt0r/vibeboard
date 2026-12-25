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
const logger = require('./log');
const log = logger.child('restore');
const db = require('./db');
const version = require('./version');

const HEAD_BYTES = 16384; // so weit reicht der Vorspann mit den Einstellungen der Sitzung mindestens
const TAIL_BYTES = 4096;
const QUIET_MS = 25000, GRACE_MS = 5000;
const COMPLETE = /\n-- PostgreSQL database dump complete\r?\n/;

// Nur das eigene Schema und nur, was keiner Erweiterung gehört. „public“ selbst bleibt: Es gehört nicht auf jedem Server dem Benutzer der Anwendung.
const EMPTY = `DO $vb$
DECLARE r record;
BEGIN
  -- Ein eigenes Schema legt die Sicherung selbst wieder an
  IF current_schema() <> 'public' THEN
    EXECUTE format('DROP SCHEMA %I CASCADE', current_schema());
    RETURN;
  END IF;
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
// Eine vollständige Sicherung von etwas anderem oder nur des Aufbaus darf nichts ersetzen
const COMMIT = `
DO $vb$
DECLARE place text; steps bigint := 0;
BEGIN
  SELECT schemaname INTO place FROM pg_catalog.pg_tables WHERE tablename IN ('schema_migrations', 'boards', 'users', 'elements') GROUP BY schemaname HAVING count(*) = 4 LIMIT 1;
  IF place IS NOT NULL THEN
    EXECUTE format('SELECT count(*) FROM %I.schema_migrations', place) INTO steps;
  END IF;
  IF steps = 0 THEN
    RAISE EXCEPTION 'Das ist keine Sicherung von vibeboard oder eine ohne Daten';
  END IF;
  -- Was seit der Sicherung abgemeldet oder verbraucht wurde, gälte sonst wieder: Alle Konten melden sich neu an, zugeschickte Links entfallen.
  -- Gäste behalten ihre Sitzung, an ihr hängt die Zuordnung ihrer Beiträge.
  IF to_regclass(format('%I.sessions', place)) IS NOT NULL THEN
    EXECUTE format('DELETE FROM %1$I.sessions s USING %1$I.users u WHERE u.id = s.user_id AND u.role <> ''guest''', place);
  END IF;
  IF to_regclass(format('%I.tokens', place)) IS NOT NULL THEN
    EXECUTE format('DELETE FROM %I.tokens', place);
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
  const tool = spawn('pg_restore', ['--no-owner', '--no-acl', '--no-comments', '--file=-', ...(file ? [file] : [])], { stdio: [file ? 'ignore' : 'pipe', 'pipe', 'inherit'] });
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

// Ein laufendes vibeboard ohne Besuch hat zeitweise keine Verbindung offen, fragt aber alle 15 bis 20 Sekunden etwas ab, und die Verbindung bleibt danach
// noch 10 Sekunden. Darum muss über die ganze Zeit Ruhe sein. Eben Beendetes braucht einen Moment, bis die Datenbank es abmeldet.
async function assertStopped(quietMs) {
  const begin = Date.now();
  for (let since = begin; Date.now() - since < quietMs; await new Promise((r) => setTimeout(r, 500))) {
    const { n } = await db.one('SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND usename = current_user AND pid <> pg_backend_pid()');
    if (!n) continue;
    if (Date.now() - begin > GRACE_MS) throw new Error(`Mit der Datenbank bestehen noch ${n} andere Verbindungen. Bitte zuerst vibeboard anhalten.`);
    since = Date.now();
  }
}

async function restore(file, { input, quietMs = QUIET_MS } = {}) {
  await assertStopped(quietMs);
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

async function main(name, options) {
  logger.setLevel('info'); // Sonst bliebe je nach LOG_LEVEL aus, ob es geklappt hat
  const dir = process.env.BACKUP_DIR || '';
  if (!name) {
    const list = dir && fs.existsSync(dir) ? version.backupsIn(dir) : [];
    log.info(list.length ? 'Sicherungen vor Upgrades, neueste zuerst:' : 'Keine Sicherungen vor Upgrades gefunden.');
    for (const x of list) log.info(x.name);
    log.info('Zurückspielen: node lib/restore.js <Datei> oder „-“ für die Standardeingabe');
    return;
  }
  const file = name === '-' ? null : /[\\/]/.test(name) ? path.resolve(name) : path.join(dir, name);
  if (file && !fs.existsSync(file)) throw new Error('Diese Datei gibt es nicht.');
  // Kubernetes und Helm: Ein Auftrag von früher, etwa durch „helm rollback“ wiederbelebt, darf nicht noch einmal alles ersetzen
  const until = Number(process.env.RESTORE_UNTIL);
  if (until && Date.now() / 1000 > until) throw new Error('Dieser Auftrag zum Zurückspielen ist abgelaufen.');
  log.info('Prüfe, ob vibeboard angehalten ist (25 Sekunden), und spiele dann die Sicherung zurück');
  await restore(file, options);
  const [last] = await version.history(1);
  log.info('Sicherung zurückgespielt. vibeboard kann wieder starten.', { version: last?.version });
  log.warn('Alle melden sich neu an. Es gilt der Stand der Sicherung: Seither gesperrte Konten, geänderte Kennwörter, Rollen und Freigaben sowie widerrufene Zugriffstokens und Gastlinks bitte prüfen.');
}

const run = (name, options) => main(name, options).then(() => 0, (err) => {
  log.error(`${err.message} Die Datenbank ist unverändert.`);
  return 1;
}).then((code) => db.pool.end().catch(() => {}).then(() => process.exit(code)));

if (require.main === module) run(process.argv[2]);

module.exports = { run, script };
