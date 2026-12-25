'use strict';
const log = require('./log').child('upgrade');
// Versionsverwaltung und automatisches Upgrade beim Start:
// Downgrade-Schutz → Sicherung (pg_dump) → Migrationen → Eintrag in der Versionshistorie
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const db = require('./db');
const pkg = require('../package.json');

const VERSION = pkg.version;
const KEEP_BACKUPS = Math.max(1, Math.floor(Number(process.env.BACKUP_KEEP)) || 10);

// Vergleich nach Semantic Versioning (MAJOR.MINOR.PATCH); Vorabversionen werden nicht verwendet
function compare(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

async function lastVersion() {
  try {
    const r = await db.one('SELECT version FROM app_versions ORDER BY id DESC LIMIT 1');
    return r ? r.version : null;
  } catch {
    return null; // Tabelle existiert vor Schema 3 noch nicht
  }
}

async function history(limit = 20) {
  try {
    return (await db.query('SELECT version, previous, schema, backup, started_at FROM app_versions ORDER BY id DESC LIMIT $1', [limit])).rows;
  } catch {
    return [];
  }
}

function pgDump(file) {
  return new Promise((resolve, reject) => {
    const args = ['--format=custom', '--no-owner', `--file=${file}`];
    if (process.env.DATABASE_URL) args.push(`--dbname=${process.env.DATABASE_URL}`);
    execFile('pg_dump', args, { timeout: 15 * 60000, env: process.env }, (err, stdout, stderr) => {
      if (err) reject(new Error((stderr || err.message).trim().split('\n').pop()));
      else resolve();
    });
  });
}

// Nur Dateien, die diese Stelle selbst benannt hat: Anderes im Ordner bleibt unberührt
const BACKUP_NAME = /^vibeboard-(.+)-schema(\d+)-vor-(\d+\.\d+\.\d+)-(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d)\.dump$/;

// Fertige Sicherungen im Ordner, neueste zuerst. Maßgeblich ist die Zeit im Namen, nicht die Version davor: 4.9.0 stünde sonst vor 4.10.0.
function backupsIn(dir) {
  return fs.readdirSync(dir).map((f) => ({ f, m: BACKUP_NAME.exec(f) })).filter((x) => x.m)
    .map(({ f, m }) => ({ name: f, from: m[1], schema: Number(m[2]), to: m[3], at: m[4] })).sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

// Der Stand vor dem Upgrade: von mehreren Sicherungen vor demselben Upgrade die mit dem ältesten Schema, davon die neueste
const beforeAll = (list) => list.reduce((a, x) => (x.schema < a.schema ? x : a));

// Scheitert eine spätere Migration, sichert jeder neue Start noch einmal, dann schon halb Umgestelltes. Gezählt werden darum Upgrades, nicht Dateien:
// Ein Upgrade beginnt bei einer Version und endet erst, wenn der Start gelingt, auch mit einer nachgelieferten Version: Maßgeblich ist, woher es kommt.
// Behalten werden die neuesten, das laufende in jedem Fall (auch wenn die Uhr zurückgestellt wurde). Von den Sicherungen eines Upgrades bleiben die
// erste, der Stand davor und die letzte, beim laufenden dazu die eben geschriebene (fresh).
function rotate(dir, fresh) {
  const upgrades = new Map();
  for (const x of backupsIn(dir)) {
    upgrades.set(x.from, [...(upgrades.get(x.from) || []), x]);
  }
  const lists = [...upgrades.values()], now = lists.find((list) => list.some((x) => x.name === fresh));
  const kept = [now, ...lists.filter((list) => list !== now)].filter(Boolean).slice(0, KEEP_BACKUPS);
  const keep = new Set([fresh, ...kept.flatMap((list) => [list[0], beforeAll(list), list.at(-1)]).map((x) => x.name)]);
  for (const x of lists.flat()) if (!keep.has(x.name)) fs.rmSync(path.join(dir, x.name), { force: true });
}

// Für die Versionshistorie: Ein früherer Start kann schon gesichert und umgestellt haben, ganz oder teilweise. Zurück führt nur der Stand davor.
function backupOf(from, fresh) {
  const dir = process.env.BACKUP_DIR;
  if (!dir || !from) return fresh;
  try {
    const list = backupsIn(dir).filter((x) => x.from === from), own = list.find((x) => x.name === fresh);
    const first = list.length ? beforeAll(list) : null;
    return own && own.schema <= first.schema ? fresh : first?.name || fresh;
  } catch {
    return fresh;
  }
}

// Sicherung vor dem Anwenden von Migrationen. Ohne BACKUP_DIR wird keine Sicherung erstellt.
async function backupBeforeUpgrade(from, schema) {
  const dir = process.env.BACKUP_DIR;
  if (!dir || process.env.BACKUP_BEFORE_UPGRADE === '0') {
    log.warn('Keine Sicherung vor dem Upgrade', { reason: dir ? 'BACKUP_BEFORE_UPGRADE=0' : 'BACKUP_DIR ist nicht gesetzt' });
    return null;
  }
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = path.join(dir, `vibeboard-${from || 'unbekannt'}-schema${schema}-vor-${VERSION}-${stamp}.dump`);
  log.info('Erstelle Sicherung vor dem Upgrade', { file });
  // Erst unter anderem Namen: Bricht der Start mittendrin ab, zählt die halbe Datei nie als Sicherung
  const part = file + '.part';
  try {
    for (const f of fs.readdirSync(dir)) {
      // Reste eines abgebrochenen Starts; älter als jede laufende Sicherung (pg_dump endet nach 15 Minuten)
      if (f.endsWith('.part') && BACKUP_NAME.test(f.slice(0, -5)) && Date.now() - fs.statSync(path.join(dir, f)).mtimeMs > 3600000) fs.rmSync(path.join(dir, f), { force: true });
    }
    await pgDump(part);
    fs.renameSync(part, file);
  } catch (e) {
    fs.rmSync(part, { force: true });
    throw new Error(`Sicherung vor dem Upgrade fehlgeschlagen (${e.message}). Das Upgrade wurde nicht durchgeführt, die Datenbank ist unverändert. ` +
      'Zum Überspringen der Sicherung BACKUP_BEFORE_UPGRADE=0 setzen.');
  }
  // Aufräumen darf das Upgrade nicht aufhalten
  try {
    rotate(dir, path.basename(file));
  } catch (err) {
    log.warn('Alte Sicherungen konnten nicht entfernt werden', { err });
  }
  return path.basename(file);
}

// Wird beim Start aufgerufen. Wirft einen Fehler, wenn ein Upgrade nicht sicher möglich ist.
async function upgrade() {
  return db.withMigrationLock(async () => {
    const state = await db.schemaState();
    if (state.current > state.target) {
      throw new Error(`Die Datenbank hat Schemaversion ${state.current}, vibeboard ${VERSION} kennt nur bis ${state.target}. ` +
        'Sie wurde mit einer neueren Version verwendet – bitte diese starten. Ein Downgrade wird nicht unterstützt.');
    }
    const from = await lastVersion();
    if (from && compare(from, VERSION) > 0 && process.env.ALLOW_DOWNGRADE !== '1') {
      throw new Error(`Die Datenbank wurde zuletzt mit vibeboard ${from} betrieben, gestartet wird ${VERSION}. ` +
        'Ein Downgrade wird nicht unterstützt (Überschreiben mit ALLOW_DOWNGRADE=1).');
    }
    let backup = null;
    if (state.pending.length && !state.empty) backup = await backupBeforeUpgrade(from, state.current);
    const applied = await db.migrate();
    if (from !== VERSION) {
      if (backup || !applied.length) backup = backupOf(from, backup);
      await db.query('INSERT INTO app_versions (version, previous, schema, backup) VALUES ($1, $2, $3, $4)', [VERSION, from, db.SCHEMA_VERSION, backup]);
      if (from) {
        log.info(`Upgrade von ${from} auf ${VERSION} abgeschlossen`, { from, to: VERSION, migrations: applied.length ? applied : 'keine' });
        require('./audit').log(null, 'app_upgraded', { details: { from, to: VERSION, migrations: applied, backup } });
      }
    }
    return { from, to: VERSION, migrations: applied, backup };
  });
}

module.exports = { VERSION, compare, upgrade, history, rotate, backupsIn };
