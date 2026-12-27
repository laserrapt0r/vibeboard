'use strict';
// Browsertests: echte Tastatur und Maus, mehrere Personen, gegen einen echten Server mit PostgreSQL.
//   npm run test:browser                    alle Tests; startet den Server selbst (DATABASE_URL nötig, Chrome installiert)
//   npm run test:browser -- gemeinsam-tippen nur diesen
//   BROWSER_SHARD=2/6 npm run test:browser  nur der zweite von sechs Teilen (CI: Teile laufen gleichzeitig, jeder mit eigener Datenbank)
//   npm run test:browser -- --list           nur ausgeben, was laufen würde
// Mit BASE und VB_SERVER_CMD laufen sie gegen einen fertigen Server, zum Beispiel einen Testcontainer.
// Jeder Test beginnt mit frisch gestartetem Server, sonst griffen die Anmeldegrenzen über die Tests hinweg.
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TIMEOUT_MS = 300000;
const own = !process.env.BASE;
const env = {
  ...process.env,
  PORT: process.env.PORT || '3310',
  ADMIN_EMAIL: process.env.ADMIN_EMAIL || 'admin@test.example',
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || 'Rotkehlchen-Wolke-47',
  CREDENTIALS_KEY: process.env.CREDENTIALS_KEY || 'nur-fuer-die-browsertests-0123456789',
};
env.BASE = env.BASE || `http://127.0.0.1:${env.PORT}`;

const ctl = (action) => {
  const cmd = process.env.VB_SERVER_CMD
    ? process.env.VB_SERVER_CMD.replace('{action}', action)
    : `${process.execPath} ${path.join(__dirname, 'serverctl.js')} ${action}`;
  const r = spawnSync(cmd, { shell: true, env, stdio: 'inherit' });
  if (r.status) throw new Error(`Server: ${action} gescheitert`);
};
const sleep = (ms) => spawnSync(process.execPath, ['-e', `setTimeout(() => {}, ${ms})`]);

const listOnly = process.argv.includes('--list');
const wanted = process.argv.slice(2).filter((a) => a !== '--list');
const all = fs.readdirSync(__dirname).filter((f) => /^test-.*\.js$/.test(f)).map((f) => f.slice(5, -3)).sort();
if (wanted.some((t) => !all.includes(t))) throw new Error(`Unbekannter Test. Vorhanden: ${all.join(', ')}`);

// Aufteilen: lange Tests zuerst, jeder in den bisher kürzesten Teil. Alle Teile rechnen dasselbe aus,
// damit läuft jeder Test in genau einem Teil. Die Sekunden stammen aus einem CI-Lauf und steuern nur die Verteilung;
// wer hier fehlt, zählt mit dem üblichen Wert.
const SECONDS = {
  'zusammenspiel': 211, 'kommentare-zellen-mindmap': 111, 'gleichzeitig-aendern': 110, 'offline': 89,
  'touch-export-karten': 89, 'praesentieren-formatieren': 79, 'rechte-bedienung': 70, 'hinweise-beim-arbeiten': 63,
  'datenverlust': 62, 'gemeinsam-tippen': 62, 'lesbarkeit-reihenfolge': 54, 'cursor-und-tabellen': 50,
  'gaeste-pruefungen': 48, 'anordnung-karten': 55, 'symbole': 43, 'oberflaeche': 42,
  'teams-untaetigkeit-erscheinungsbild': 220, 'palette-format-formeln': 42, 'bilder-anhaenge': 45, 'widgets-wiedergabe': 90, 'aufnahmen-bereichsvorlagen': 60, 'display-standardansicht-notizfeld': 120, 'synchronisierte-kopien': 40, 'rundgang-kamera': 85, 'ki-funktionen': 50, 'suche-wiederherstellen-mindmap': 35, 'gesten-und-rueckfragen': 45, 'ganze-ablaeufe': 45, 'widrige-umstaende': 60, 'selten-benutzt': 45,
};
const seconds = (name) => SECONDS[name] || 20;
function shard(names, spec) {
  if (!spec) return names;
  const [, i, n] = (/^(\d+)\/(\d+)$/.exec(spec) || []).map(Number);
  if (!(i >= 1 && i <= n)) throw new Error(`BROWSER_SHARD ungültig: ${spec} (erwartet z. B. 2/6)`);
  const parts = Array.from({ length: n }, () => ({ sec: 0, names: [] }));
  for (const name of [...names].sort((a, b) => seconds(b) - seconds(a) || (a < b ? -1 : 1))) {
    const part = parts.reduce((min, x) => (x.sec < min.sec ? x : min));
    part.sec += seconds(name);
    part.names.push(name);
  }
  return parts[i - 1].names.sort();
}
const list = shard(wanted.length ? all.filter((t) => wanted.includes(t)) : all, process.env.BROWSER_SHARD);
if (listOnly) {
  console.log(list.join('\n'));
  process.exit(0);
}

let failed = 0;
try {
  if (own) ctl('start');
  const seed = spawnSync(process.execPath, [path.join(__dirname, 'seed.js')], { env, stdio: 'inherit' });
  if (seed.status) throw new Error('Testkonten konnten nicht angelegt werden');
  for (const name of list) {
    ctl('restart');
    if (!own) sleep(6000);
    const r = spawnSync(process.execPath, [path.join(__dirname, `test-${name}.js`)], { env, cwd: os.tmpdir(), encoding: 'utf8', timeout: TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 });
    const lines = String(r.stdout || '').split('\n');
    const ok = lines.filter((l) => l.startsWith('ok')).length;
    const bad = lines.filter((l) => l.startsWith('FAIL') && !/^FAIL \d+$/.test(l));
    const good = r.status === 0 && !bad.length;
    console.log(`${good ? 'ok  ' : 'FAIL'} ${name}: ${ok} Prüfungen${bad.length ? `, ${bad.length} fehlgeschlagen` : ''}${r.signal ? `, abgebrochen (${r.signal})` : ''}`);
    if (!good) {
      failed++;
      bad.slice(0, 10).forEach((l) => console.log(`     ${l.slice(0, 300)}`));
      // Abbruch mitten im Test: Grund und Stelle stehen am Ende der Ausgabe
      const stop = lines.findIndex((l) => l.startsWith('ABBRUCH'));
      if (stop >= 0) console.log(lines.slice(stop, stop + 12).map((l) => `     ${l.slice(0, 300)}`).join('\n'));
      if (r.stderr) console.log(String(r.stderr).split('\n').slice(0, 12).join('\n'));
    }
  }
} finally {
  if (own) ctl('stop');
}
console.log(failed ? `${failed} von ${list.length} Browsertests fehlgeschlagen` : `${list.length} Browsertests bestanden`);
process.exit(failed ? 1 : 0);
