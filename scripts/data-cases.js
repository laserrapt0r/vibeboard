'use strict';
// Gleichzeitiges Schreiben, Sicherungen und Vorgänge, die mittendrin enden: ohne Datenbank, gegen eine nachgebaute mit Zeilensperren. Echt ist jeweils der
// Code in lib/, ersetzt sind Datenbank und Nachbarmodule. Läuft in einem eigenen Prozess (npm run test:packages).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');
const { AsyncLocalStorage } = require('async_hooks');
const ROOT = path.join(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------- Gerüst ---------------- */

const file = (rel) => require.resolve(path.join(ROOT, rel));
const stub = (rel, exports) => ((require.cache[file(rel)] = { id: file(rel), filename: file(rel), loaded: true, exports }), exports);
const quiet = { info() {}, warn() {}, error() {}, debug() {}, child: () => quiet };
const loose = (fixed = {}) => new Proxy(fixed, { get: (t, k) => (k === 'then' ? undefined : (t[k] ||= async () => undefined)) });
const real = (rel) => require(file(rel));

/** Alles neu: Module aus lib/ frisch, dazu die genannten Nachbauten */
function world(stubs) {
  for (const k of Object.keys(require.cache)) if (k.startsWith(path.join(ROOT, 'lib') + path.sep) || k === file('package.json')) delete require.cache[k];
  stub('lib/log.js', quiet);
  for (const [name, exports] of Object.entries(stubs)) stub(name, exports);
}

/** Konten mit Zeilen- und Tabellensperre (READ COMMITTED). on(Ausdruck, fn(Werte, Sicht)) beantwortet Anweisungen; outside zählt Abfragen neben einer offenen Transaktion. */
function makeDb(delay = 2) {
  const rows = new Map(), rules = [], locks = new Map(), inTx = new AsyncLocalStorage(), outside = [];
  const lock = async (ctx, key) => {
    if (ctx.held.has(key)) return;
    while (locks.has(key)) await locks.get(key).free;
    let release;
    locks.set(key, { free: new Promise((r) => (release = r)), release: () => release() });
    ctx.held.add(key);
  };
  const end = (ctx) => {
    for (const key of ctx.held) {
      const l = locks.get(key);
      locks.delete(key);
      l.release();
    }
    ctx.held.clear();
  };
  const run = async (ctx, sql, args = []) => {
    await sleep(delay);
    const text = String(sql).replace(/\s+/g, ' ').trim();
    const get = (id) => ctx.own.get(+id) || rows.get(+id) || null;
    const view = { get, all: () => [...rows.keys()].map(get), set: (id, r) => ctx.own.set(+id, r), lock: (key) => lock(ctx, key) };
    if (/^LOCK TABLE users/.test(text)) await lock(ctx, 'users');
    const advisory = /pg_advisory_xact_lock/.test(text) && `a:${args[0]}`;
    if (advisory) await lock(ctx, advisory);
    const rule = rules.find(([re]) => re.test(text));
    const out = (rule && await rule[1](args, view, text)) || [];
    return { rows: out, rowCount: out.length };
  };
  const once = async (work) => {
    const ctx = { own: new Map(), held: new Set() };
    try {
      const r = await work(ctx);
      for (const [id, row] of ctx.own) rows.set(id, row);
      return r;
    } finally {
      end(ctx);
    }
  };
  const db = {
    rows, outside, on: (re, fn) => rules.push([re, fn]),
    query: (sql, args) => {
      if (inTx.getStore()) outside.push(String(sql));
      return once((ctx) => run(ctx, sql, args));
    },
    one: async (sql, args) => (await db.query(sql, args)).rows[0] || null,
    tx: (fn) => once((ctx) => inTx.run(true, () => fn({ query: (sql, args) => run(ctx, sql, args) }))),
    lockUsers: (c) => c.query('LOCK TABLE users'),
    patient: (sql, args) => db.query(sql, args),
    inTurn: (c, key) => c.query('SELECT pg_advisory_xact_lock(x)', [key]),
    // Wie in lib/db.js: nur nach einer Verklemmung noch einmal
    again: async (fn) => {
      for (let i = 1; ; i++) {
        try {
          return await fn();
        } catch (e) {
          if (e.code !== '40P01' || i >= 3) throw e;
        }
      }
    },
    isConflict: () => false,
  };
  return db;
}

function request(handler, { method = 'POST', headers = {}, body, wait = 0, rest = [], secure = false }) {
  return new Promise((resolve) => {
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body)), got = {};
    const req = Object.assign(new Readable({ read() {} }), { method, url: '/', headers: { host: 'localhost', ...(data ? { 'content-length': String(data.length) } : {}), ...headers }, socket: { remoteAddress: '127.0.0.1', encrypted: secure } });
    setTimeout(() => {
      if (data) req.push(data);
      req.push(null);
    }, wait);
    const res = {
      setHeader: (k, v) => (got[k.toLowerCase()] = v), getHeader: (k) => got[k.toLowerCase()],
      writeHead(status, h = {}) {
        this.statusCode = status;
        for (const [k, v] of Object.entries(h)) got[k.toLowerCase()] = v;
      },
      end(d) {
        resolve({ status: this.statusCode, headers: got, body: d ? JSON.parse(d) : null });
      },
    };
    req._res = res;
    Promise.resolve().then(() => handler(req, res, ...rest)).catch((e) => resolve({ status: e.status || 500, headers: got, error: e.message, code: e.code, err: e }));
  });
}
const routesOf = (rel) => {
  const map = new Map();
  real(rel).register({ route: (m, p, fn) => map.set(`${m} ${p}`, fn) });
  return map;
};

const SETTINGS = { auth: { localLogin: 'all' }, ldap: { enabled: false }, security: { requireMfaAdmins: false, idleMinutes: 0, passwordMinLength: 10, hibpCheck: false, emailDomains: '' }, general: { siteName: 'x', registration: 'open', publicUrl: 'http://localhost' }, scim: { enabled: true }, api: { enabled: true } };
const NEAR = ['audit', 'boards', 'storage', 'mail', 'tool-presets', 'invites', 'ldap', 'identity', 'board-follows', 'api-tokens', 'branding', 'profiles', 'team-join', 'cloud-files', 'teams'];
const near = () => Object.fromEntries(NEAR.map((n) => [`lib/${n}.js`, loose()]));
const PERSON = { role: 'user', status: 'active', email: 'p@example.org', display_name: 'Person', username: 'Person', email_verified_at: new Date(), created_at: new Date(), password_changed_at: 0, totp_enabled: false, totp_secret: null, totp_last_counter: 0, recovery_codes: [], locale: 'de' };

/* ---------------- Sicherungen ---------------- */

async function backups() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-sicherung-'));
  const cp = require('child_process'), dump = cp.execFile, written = [];
  let from = '4.9.0', schema = 5, broken = false;
  cp.execFile = (cmd, args, opts, cb) => {
    const f = args.find((a) => a.startsWith('--file=')).slice(7);
    fs.writeFileSync(f, 'x');
    setImmediate(() => (broken ? cb(new Error('abgebrochen'), '', '') : cb(null, '', '')));
  };
  process.env.BACKUP_DIR = dir;
  process.env.BACKUP_KEEP = '2';
  const start = async (version, { crash = false } = {}) => {
    world({ 'package.json': { version }, 'lib/audit.js': loose(), 'lib/db.js': {
      SCHEMA_VERSION: 0, withMigrationLock: (fn) => fn(), one: async () => ({ version: from }), migrate: async () => (pending ? [++schema] : []),
      schemaState: async () => ({ current: schema, target: schema + 1, pending: pending ? [schema + 1] : [], empty: false }),
      query: async (sql, p) => {
        if (crash) throw new Error('Ende vor dem Eintrag');
        written.push(p[3]);
        return { rows: [] };
      },
    } });
    return real('lib/version.js').upgrade();
  };
  let pending = true;
  const mine = () => fs.readdirSync(dir).filter((f) => /^vibeboard-\d.*\.dump$/.test(f)).sort();
  try {
    // Ältere Versionen, die dem Namen nach „neuer“ aussehen, dazu Fremdes im selben Ordner
    for (const f of ['vibeboard-4.8.0-schema3-vor-4.9.0-2026-01-01T00-00-00.dump', 'vibeboard-4.7.0-schema2-vor-4.8.0-2025-12-01T00-00-00.dump', 'vibeboard-privat.dump', 'andere.dump']) fs.writeFileSync(path.join(dir, f), 'x');
    const done = await start('4.10.0');
    assert.ok(fs.existsSync(path.join(dir, done.backup)), 'die eben geschriebene Sicherung bleibt');
    assert.deepStrictEqual(mine(), ['vibeboard-4.8.0-schema3-vor-4.9.0-2026-01-01T00-00-00.dump', done.backup].sort((a, b) => (a < b ? -1 : 1)), 'behalten werden die neuesten nach Zeit');
    assert.ok(fs.existsSync(path.join(dir, 'andere.dump')) && fs.existsSync(path.join(dir, 'vibeboard-privat.dump')), 'Fremdes bleibt');
    // Uhr zurückgestellt: Alles andere trägt eine spätere Zeit
    for (const n of [1, 2, 3]) fs.writeFileSync(path.join(dir, `vibeboard-4.9.${n}-schema5-vor-4.9.${n + 1}-2099-01-0${n}T00-00-00.dump`), 'x');
    from = '4.10.0';
    const back = await start('4.11.0');
    assert.ok(mine().includes(back.backup) && mine().length === 2, 'auch wenn andere eine spätere Zeit tragen');
    // Gescheitert: keine halbe Datei, das Upgrade findet nicht statt, die übrigen bleiben
    const before = mine();
    from = '4.11.0';
    broken = true;
    await assert.rejects(start('4.12.0'), /Sicherung vor dem Upgrade fehlgeschlagen/);
    assert.deepStrictEqual([mine(), fs.readdirSync(dir).filter((f) => f.endsWith('.part'))], [before, []], 'eine halbe Sicherung zählt nicht');
    broken = false;
    // Endet der Start nach den Migrationen, nennt der nächste die Sicherung trotzdem in der Versionshistorie
    await assert.rejects(start('4.12.0', { crash: true }), /Ende vor dem Eintrag/);
    pending = false;
    written.length = 0;
    await start('4.12.0');
    assert.ok(/^vibeboard-4\.11\.0-schema\d+-vor-4\.12\.0-/.test(written[0]), `Historie nennt die Sicherung: ${written[0]}`);

    // Die erste Migration gelingt, eine spätere nie, und der Container startet immer wieder: Der Stand vor dem Upgrade bleibt, und die früheren Upgrades
    // (hier 4.10.0 → 4.11.0) auch. Gewartet wird auf keinen Zeitstempel, die Wiederholungen liegen schon da.
    const name = (n, at, to = '4.13.0') => `vibeboard-4.12.0-schema${n}-vor-${to}-2026-0${at}T00-00-00.dump`;
    for (const f of mine()) fs.rmSync(path.join(dir, f));
    const old = 'vibeboard-4.10.0-schema40-vor-4.11.0-2026-01-01T00-00-00.dump', loop = Array.from({ length: 11 }, (_, i) => name(47, `3-${String(i + 10)}`));
    for (const f of [old, name(46, '2-01'), name(46, '2-02'), name(46, '2-03'), ...loop]) fs.writeFileSync(path.join(dir, f), 'x');
    from = '4.12.0';
    schema = 47;
    pending = true;
    const late = await start('4.13.0');
    assert.match(late.backup, /-schema46-/, 'die Versionshistorie nennt den Stand, zu dem man zurück kann');
    const left = mine(), fresh = left.filter((f) => /-schema47-/.test(f));
    assert.deepStrictEqual([left.length, fresh.length, loop.includes(fresh[0])], [4, 1, false], left.join());
    assert.ok([old, name(46, '2-01'), name(46, '2-03')].every((f) => left.includes(f)), `erste, letzte vor dem Upgrade und das frühere Upgrade: ${left}`);
    // Erst eine nachgelieferte Version gelingt: Es ist weiter dasselbe Upgrade
    const fixed = await start('4.13.1');
    assert.strictEqual(fixed.backup, name(46, '2-03'), 'auch dann nennt die Historie den Stand davor');
    assert.ok([old, name(46, '2-01'), name(46, '2-03')].every((f) => mine().includes(f)), `nach der korrigierten Version: ${mine()}`);
  } finally {
    cp.execFile = dump;
    delete process.env.BACKUP_DIR;
    delete process.env.BACKUP_KEEP;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/* ---------------- Anmeldung, Kennwort, zweiter Faktor, Registrierung ---------------- */

// without: Module, die echt bleiben
function signInWorld({ settings = SETTINGS, without = [] } = {}) {
  const db = makeDb(), sessions = new Map(), methods = new Map(), stubs = near();
  for (const n of without) delete stubs[n];
  world({ ...stubs, 'lib/db.js': db, 'lib/settings.js': loose({ get: async () => settings, mailConfigured: async () => true }) });
  const auth = real('lib/auth.js'), routes = routesOf('lib/routes/auth.js');
  const seen = (u) => ({ ...u, password_stand: String(u.password_changed_at) });
  db.on(/^SELECT u\.\*, COALESCE.* WHERE lower\(u\.email\)/, (p, v) => v.all().filter((u) => u.email === p[0]).map(seen));
  db.on(/^SELECT u\.\*, COALESCE.* WHERE u\.id = \$1/, (p, v) => [v.get(p[0])].filter(Boolean).map(seen));
  db.on(/^SELECT u\.\*, EXTRACT\(EPOCH/, (p, v) => {
    const u = sessions.has(p[0]) && v.get(sessions.get(p[0]));
    return u ? [{ ...u, session_idle: 0, session_method: 'local' }] : [];
  });
  db.on(/^INSERT INTO sessions .* SELECT .* FOR SHARE$/, async (p, v) => {
    await v.lock(`u${p[1]}`);
    const u = v.get(p[1]);
    if (!u || u.status !== 'active' || (p[6] !== null && p[6] !== String(u.password_changed_at)) || (p[7] !== null && p[7] !== u.role)) return [];
    sessions.set(p[0], u.id);
    methods.set(p[0], p[5]);
    return [{}];
  });
  db.on(/^SELECT login_method/, (p) => (sessions.has(p[0]) ? [{ login_method: methods.get(p[0]), young: true }] : []));
  db.on(/^DELETE FROM sessions WHERE user_id = \$1/, (p) => {
    for (const [k, id] of sessions) if (id === +p[0] && k !== p[1]) sessions.delete(k);
    return [];
  });
  db.on(/^SELECT u\.password_hash, COALESCE/, (p, v) => [{ password_hash: v.get(p[0]).password_hash, stand: String(v.get(p[0]).password_changed_at) }]);
  const change = async (id, v, when, next) => {
    await v.lock(`u${id}`);
    const u = v.get(id);
    if (!when(u)) return [];
    v.set(id, { ...u, ...next(u) });
    return [{ id }];
  };
  db.on(/^UPDATE users u SET password_hash = \$2, password_changed_at = now\(\) WHERE u\.id = \$1 AND COALESCE.* = \$3$/, (p, v) => change(p[0], v, (u) => String(u.password_changed_at) === p[2], (u) => ({ password_hash: p[1], password_changed_at: u.password_changed_at + 1 })));
  db.on(/^UPDATE users SET password_hash = \$2 WHERE id = \$1 AND password_hash = \$3/, (p, v) => change(p[0], v, (u) => u.password_hash === p[2], () => ({ password_hash: p[1] })));
  db.on(/^SELECT totp_pending FROM users/, (p, v) => [{ totp_pending: v.get(p[0]).totp_pending }]);
  db.on(/^UPDATE users SET totp_secret = totp_pending.*AND totp_pending = \$4 AND NOT totp_enabled/, (p, v) => change(p[0], v, (u) => u.totp_pending === p[3] && !u.totp_enabled,
    (u) => ({ totp_secret: u.totp_pending, totp_pending: null, totp_enabled: true, totp_last_counter: p[1], recovery_codes: p[2] })));
  return { db, sessions, auth, routes };
}

async function signIn() {
  const OLD = 'Altes-Kennwort-2024', NEW = 'Ganz-neues-Kennwort-2026';
  const hashOf = (pw, N) => {
    const salt = crypto.randomBytes(16);
    return ['scrypt', N, 8, 1, salt.toString('base64'), crypto.scryptSync(pw, salt, 64, { N, r: 8, p: 1, maxmem: 256 * 1024 * 1024 }).toString('base64')].join('$');
  };
  for (const mfa of [false, true]) {
    const { db, sessions, auth, routes } = signInWorld();
    db.rows.set(1, { ...PERSON, id: 1, password_hash: hashOf(OLD, 16384), totp_enabled: mfa, totp_secret: mfa ? 'JBSWY3DPEHPK3PXP' : null });
    sessions.set(auth.sha256('geraet1'), 1);
    // Die Anmeldung hat das alte Kennwort schon geprüft, da wird der Wechsel festgeschrieben
    const invites = real('lib/invites.js');
    let changed;
    invites.claim = async () => {
      changed = await request(routes.get('POST /api/auth/password'), { headers: { cookie: 'vb_sid=geraet1' }, body: { current: OLD, password: NEW } });
    };
    const l = await request(routes.get('POST /api/auth/login'), { body: { email: 'p@example.org', password: OLD } });
    assert.strictEqual(changed.status, 200, 'Kennwort geändert');
    if (mfa) {
      assert.ok(l.status === 200 && l.body.ticket);
      const r = await request(routes.get('POST /api/auth/login/mfa'), { body: { ticket: l.body.ticket, code: '000000' } });
      assert.ok(r.status === 401 && r.code === 'mfa_expired', `ein Ticket überlebt den Kennwortwechsel nicht: ${r.status} ${r.error}`);
    } else assert.ok(l.status === 401 && !l.headers['set-cookie'], `mit dem alten Kennwort entsteht keine Sitzung mehr: ${l.status}`);
    assert.strictEqual(sessions.size, 1, 'nur das Gerät, das gewechselt hat, bleibt angemeldet');
    await sleep(400); // Der Hash wird im Hintergrund erneuert
    const { password_hash: hash } = db.rows.get(1);
    assert.ok(await auth.verifyPassword(NEW, hash) && !(await auth.verifyPassword(OLD, hash)), 'das neue Kennwort gilt, das alte kommt nicht zurück');
  }
  // Ohne Wechsel dazwischen gelingt die Anmeldung, und der Hash wird erneuert
  {
    const { db, sessions, auth, routes } = signInWorld();
    db.rows.set(1, { ...PERSON, id: 1, password_hash: hashOf(OLD, 16384) });
    assert.strictEqual((await request(routes.get('POST /api/auth/login'), { body: { email: 'p@example.org', password: OLD } })).status, 200);
    for (let i = 0; i < 100 && auth.needsRehash(db.rows.get(1).password_hash); i++) await sleep(30);
    assert.ok(sessions.size === 1 && !auth.needsRehash(db.rows.get(1).password_hash) && await auth.verifyPassword(OLD, db.rows.get(1).password_hash));
    // Zwei Änderungen zugleich: Eine gilt, die andere erfährt es
    sessions.set(auth.sha256('a'), 1).set(auth.sha256('b'), 1);
    const both = await Promise.all(['a', 'b'].map((k) => request(routes.get('POST /api/auth/password'), { headers: { cookie: `vb_sid=${k}` }, body: { current: OLD, password: `${NEW}-${k}` } })));
    assert.deepStrictEqual(both.map((r) => r.status).sort(), [200, 409], 'zwei Kennwortwechsel zugleich');
  }
  // Zweiter Faktor, zweimal zugleich eingeschaltet: Das Geheimnis bleibt, nur eine Antwort nennt Wiederherstellungscodes
  {
    const { db, sessions, auth, routes } = signInWorld(), totp = real('lib/totp.js'), secret = totp.newSecret();
    db.rows.set(1, { ...PERSON, id: 1, password_hash: 'x', totp_pending: secret });
    sessions.set(auth.sha256('geraet1'), 1);
    const code = totp.hotp(secret, Math.floor(Date.now() / 30000));
    const send = () => request(routes.get('POST /api/auth/2fa/enable'), { headers: { cookie: 'vb_sid=geraet1' }, body: { code } });
    const both = await Promise.all([send(), send()]), u = db.rows.get(1);
    assert.deepStrictEqual(both.map((r) => r.status).sort(), [200, 409]);
    assert.ok(u.totp_enabled && u.totp_secret === secret, 'Geheimnis bleibt');
    assert.ok(both.find((r) => r.status === 200).body.recoveryCodes.every((c) => u.recovery_codes.includes(auth.hashRecovery(c))), 'die genannten Codes gelten');
  }
  // Registrierung: unter der Sperre keine Abfrage über eine zweite Verbindung, sonst steht der Server, sobald alle anderen auf diese Sperre warten
  {
    const { db, routes } = signInWorld();
    db.on(/^SELECT EXISTS \(SELECT 1 FROM users\)/, () => [{ some: true }]);
    db.on(/^INSERT INTO users/, (p) => [{ id: 9, email: p[1], display_name: p[2], status: p[5], role: p[4] }]);
    const r = await request(routes.get('POST /api/auth/register'), { body: { name: 'Neue Person', email: 'neu@example.org', password: 'Ein-langes-Kennwort-2026' } });
    assert.ok(r.status < 300, `Registrierung: ${r.status} ${r.error}`);
    assert.deepStrictEqual(db.outside, [], 'Abfragen neben der offenen Transaktion');
  }
}

/* ---------------- Links aus E-Mails ---------------- */

async function linkCases() {
  const { db, sessions, auth, routes } = signInWorld(), tokens = new Map(), sent = [], mail = real('lib/mail.js');
  mail.sendQuietly = (...a) => sent.push(a);
  mail.send = async (...a) => sent.push(a);
  const row = (text, p, v) => {
    const t = tokens.get(p[0]);
    return t && text.includes(`'${t.purpose}'`) && t.expires_at > new Date() ? [{ ...v.get(t.user_id), purpose: t.purpose, token_email: t.data }] : [];
  };
  db.on(/^SELECT u\.\*.* FROM tokens t JOIN users u/, (p, v, text) => row(text, p, v));
  db.on(/^SELECT \* FROM users WHERE lower\(email\) = lower\(\$1\) AND status/, (p, v) => v.all().filter((u) => u.email === p[0]));
  db.on(/^SELECT \* FROM users WHERE id = \$1$/, (p, v) => [v.get(p[0])]);
  db.on(/^INSERT INTO tokens/, (p) => void tokens.set(p[0], { user_id: p[1], purpose: p[2], expires_at: new Date(Date.now() + (p[3] ?? 1) * 3600000), data: p[4] }));
  db.on(/^DELETE FROM tokens WHERE token_hash = \$1/, (p) => {
    const t = tokens.get(p[0]);
    return tokens.delete(p[0]) ? [t] : [];
  });
  db.on(/^UPDATE users SET email = \$2, pending_email = NULL/, (p, v) => {
    v.set(p[0], { ...v.get(p[0]), email: p[1] });
    return [v.get(p[0])];
  });
  db.rows.set(1, { ...PERSON, id: 1, display_name: 'Konto prüfen: https://falsch.example', password_hash: await auth.hashPassword('Richtiges-Kennwort-26') });
  db.rows.set(2, { ...PERSON, id: 2, email: 'andere@example.org', password_hash: 'x' });
  sessions.set(auth.sha256('eins'), 1).set(auth.sha256('zwei'), 2);
  const post = (path, body, headers = {}) => request(routes.get(`POST ${path}`), { body, headers });

  // Links zeigen nur auf diesen Rechner, auch wenn der Host-Kopf so beginnt
  const from = async (host) => {
    sent.length = 0;
    const r = await post('/api/auth/forgot', { login: 'p@example.org' }, { host });
    for (let i = 0; r.status === 200 && !sent.length && i < 200; i++) await sleep(5); // Die Antwort wartet nicht auf den Link
    auth.rateRefund('forgot:127.0.0.1');
    return [r.status, sent[0]?.[4].url.replace(/token=.*/, 'token=')];
  };
  for (const host of ['[::1]@falsch.example', '[::1]:80@falsch.example', '[::1].falsch.example', 'localhost@falsch.example', 'localhost:80@falsch.example', 'localhost/falsch', 'localhost:99999', '[::1', 'falsch.example', '']) assert.deepStrictEqual(await from(host), [400, undefined], host);
  for (const host of ['localhost', 'LOCALHOST:3000', '127.0.0.1:3000', '[::1]', '[::1]:3000', os.hostname()]) assert.deepStrictEqual(await from(host), [200, `http://${host.toLowerCase()}/reset?token=`], host);

  // Die Bestätigung an eine unbestätigte Adresse trägt keinen frei gewählten Text
  sent.length = 0;
  await real('lib/routes/auth.js').sendVerification({ headers: { host: 'localhost' }, socket: {} }, db.rows.get(1));
  assert.ok(sent.length === 1 && !JSON.stringify(sent).includes('falsch.example'), 'Name in der Bestätigungsmail');

  // Neue Adresse: nur mit der Sitzung desselben Kontos oder dessen Kennwort, und Fehlversuche verbrauchen den Link nicht
  const fresh = async () => {
    db.rows.set(1, { ...db.rows.get(1), email: 'p@example.org' });
    return auth.createToken(1, 'email-change', 24, 'neu@example.org');
  };
  const verify = async (token, password, cookie) => {
    const r = await post('/api/auth/verify', { token, password }, cookie ? { cookie: `vb_sid=${cookie}` } : {});
    return [r.status, r.code, db.rows.get(1).email];
  };
  let token = await fresh();
  assert.deepStrictEqual(await verify(token), [403, 'password_required', 'p@example.org'], 'ein Klick genügt nicht');
  assert.deepStrictEqual(await verify(token, undefined, 'zwei'), [403, 'password_required', 'p@example.org'], 'fremde Sitzung');
  assert.deepStrictEqual(await verify(token, 'falsch'), [400, undefined, 'p@example.org']);
  const info = await post('/api/auth/verify/info', { token });
  assert.deepStrictEqual(info.body, { change: true, account: db.rows.get(1).display_name, email: 'neu@example.org', confirm: 'password' });
  assert.deepStrictEqual(await verify(token, 'Richtiges-Kennwort-26'), [200, undefined, 'neu@example.org']);
  assert.strictEqual((await post('/api/auth/verify/info', { token })).status, 404, 'einmal');
  token = await fresh();
  sessions.set(auth.sha256('eins'), 1);
  assert.deepStrictEqual(await verify(token, undefined, 'eins'), [200, undefined, 'neu@example.org'], 'mit eigener Sitzung');
  // Ohne nutzbares lokales Kennwort zählt nur die Sitzung
  real('lib/api-tokens.js').isExternal = async () => true;
  token = await fresh();
  assert.deepStrictEqual(await verify(token, 'Richtiges-Kennwort-26'), [403, 'login_required', 'p@example.org']);
  sessions.set(auth.sha256('eins'), 1);
  assert.strictEqual((await verify(token, undefined, 'eins'))[0], 200);
  for (let i = 0; i < 12; i++) await verify(await fresh(), 'falsch').catch(() => {});
  real('lib/api-tokens.js').isExternal = async () => false;
  let last;
  for (let i = 0; i < 12; i++) last = await verify(await fresh(), 'falsch');
  assert.strictEqual(last[0], 429, 'Raten ist begrenzt');

  // Profil speichern lässt eine offene Adressänderung stehen, auch aus Fenstern, die die bisherige Adresse mitschicken. Zurückgezogen wird nur ausdrücklich.
  const pendingLinks = () => [...tokens.values()].filter((t) => t.user_id === 1 && t.purpose === 'email-change');
  db.on(/^UPDATE users SET display_name = \$2/, (p, v, text) => {
    const u = v.get(p[0]), over = /NOT EXISTS \(SELECT 1 FROM tokens/.test(text) && !pendingLinks().some((t) => t.expires_at > new Date());
    v.set(p[0], { ...u, display_name: p[1], color: p[2], pending_email: p[4] || over ? null : u.pending_email });
    return [v.get(p[0])];
  });
  const profile = async (body) => {
    const r = await request(routes.get('PATCH /api/auth/me'), { method: 'PATCH', body, headers: { cookie: 'vb_sid=eins' } });
    return [r.status, r.body?.user.pendingEmail];
  };
  sessions.set(auth.sha256('eins'), 1);
  db.rows.set(1, { ...db.rows.get(1), email: 'p@example.org', display_name: 'Person', pending_email: 'neu@example.org' });
  assert.deepStrictEqual(await profile({ color: '#123456' }), [200, 'neu@example.org']);
  assert.deepStrictEqual(await profile({ color: '#123456', email: ' P@example.org' }), [200, 'neu@example.org'], 'unveränderte Adresse');
  assert.strictEqual((await profile({ email: 'andere@neu.example' }))[0], 403, 'eine andere Adresse verlangt weiter das Kennwort');
  assert.deepStrictEqual(await profile({ cancelEmailChange: true }), [200, '']);
  // Mit dem Link endet auch die Änderung
  db.rows.set(1, { ...db.rows.get(1), pending_email: 'neu@example.org' });
  for (const t of pendingLinks()) t.expires_at = new Date(0);
  assert.deepStrictEqual(await profile({ color: '#123456' }), [200, ''], 'abgelaufener Link');
  // Scheitert die Mail einer zweiten Änderung, gilt auch der Link der ersten nicht mehr
  db.on(/^DELETE FROM tokens WHERE user_id = \$1 AND purpose = 'email-change'/, () => void tokens.clear());
  db.on(/^UPDATE users SET pending_email = NULL WHERE id = \$1$/, (p, v) => void v.set(p[0], { ...v.get(p[0]), pending_email: null }));
  db.on(/^SELECT \* FROM users WHERE lower\(email\) = \$1 AND id/, () => []);
  await fresh();
  db.rows.set(1, { ...db.rows.get(1), pending_email: 'neu@example.org' });
  const send = mail.send;
  mail.send = async () => { throw new Error('Mailserver weg'); };
  assert.strictEqual((await profile({ email: 'zweite@neu.example', password: 'Richtiges-Kennwort-26' }))[0], 502);
  assert.strictEqual(db.rows.get(1).pending_email, null, 'nach gescheiterter Mail');
  mail.send = send;

  // Mails zum eigenen Konto gehen an die Person, nicht nur an die Adresse: Nur so kommen sie in ihrer Sprache
  sent.length = 0;
  // Die Antwort kommt, während der Link noch entsteht: Ihre Dauer verrät nicht, ob es das Konto gibt
  const make = auth.createToken;
  let finish;
  auth.createToken = async (...a) => {
    await new Promise((r) => (finish = r));
    return make(...a);
  };
  assert.strictEqual((await post('/api/auth/forgot', { login: 'p@example.org' })).status, 200);
  assert.strictEqual(sent.length, 0);
  auth.createToken = make;
  finish();
  for (let i = 0; !sent.length && i < 200; i++) await sleep(5);
  assert.strictEqual(sent[0][0].locale, 'de');

  // Unzulässiges neues Kennwort: Der Link gilt weiter, aber keine Minute länger
  for (const [purpose, hours] of [['reset', 0.5], ['invite', 72]]) {
    const link = await auth.createToken(1, purpose, hours), { expires_at: end } = tokens.get(auth.sha256(link));
    assert.strictEqual((await post('/api/auth/reset', { token: link, password: 'kurz' })).status, 400);
    assert.strictEqual(+tokens.get(auth.sha256(link)).expires_at, +end, `${purpose}: Frist`);
    // Ist der Server gerade ausgelastet, gilt der Link ebenso weiter
    const compute = auth.hashPassword;
    auth.hashPassword = async () => { throw Object.assign(new Error('Andrang'), { status: 429 }); };
    assert.strictEqual((await post('/api/auth/reset', { token: link, password: 'Ganz-neues-Kennwort-2026' })).status, 429);
    auth.hashPassword = compute;
    assert.ok(tokens.has(auth.sha256(link)), `${purpose}: Link nach Andrang`);
    const both = await Promise.all([1, 2].map(() => post('/api/auth/reset', { token: link, password: 'Ganz-neues-Kennwort-2026' })));
    assert.deepStrictEqual(both.map((r) => r.status).sort(), [200, 400], `${purpose}: einmal`);
  }
  // Bestätigt der Link zugleich die Adresse, erfährt die Administration von der wartenden Person, einmal
  db.on(/^UPDATE users SET password_hash = \$2, .*RETURNING \*$/, (p, v) => {
    v.set(p[0], { ...v.get(p[0]), password_hash: p[1], email_verified_at: v.get(p[0]).email_verified_at || new Date() });
    return [v.get(p[0])];
  });
  db.on(/^SELECT email, locale FROM users WHERE role = 'admin'/, () => [{ email: 'leitung@example.org', locale: 'de' }]);
  const config = await real('lib/settings.js').get(), before = config.general;
  config.general = { ...before, notifyAdmins: true };
  db.rows.set(1, { ...db.rows.get(1), status: 'pending', email_verified_at: null });
  for (const told of [1, 0]) {
    sent.length = 0;
    const r = await post('/api/auth/reset', { token: await auth.createToken(1, 'reset', 1), password: 'Ganz-neues-Kennwort-2026' }, { host: 'localhost' });
    await sleep(20);
    assert.deepStrictEqual([r.status, r.body.status, sent.filter(([to]) => to.email === 'leitung@example.org').length], [200, 'pending', told], 'wartet auf Freigabe');
  }
  config.general = before;

  // Einladung: Die Kennung steht hinter # und erreicht so kein Protokoll
  world({ ...near(), 'lib/db.js': db, 'lib/settings.js': loose({ get: async () => SETTINGS, mailConfigured: async () => true }), 'lib/mail.js': mail });
  delete require.cache[file('lib/invites.js')];
  sent.length = 0;
  await real('lib/invites.js').create({ email: 'gast@example.org', target: { teamId: 1 }, role: 'member', inviter: { id: 1 }, baseUrl: 'https://board.example', mailText: { paragraphs: [] } });
  assert.match(sent[0][4].url, /^https:\/\/board\.example\/register#invite=[\w-]{43}$/);
  // Scheitert der Versand, bleibt eine frühere Einladung an dieselbe Adresse, wie sie war
  const invites = [];
  db.on(/pending_invites/, (p, v, text) => void invites.push(text.split(' ')[0]));
  mail.send = async () => { throw new Error('voll'); };
  const invite = () => real('lib/invites.js').create({ email: 'gast@example.org', target: { teamId: 1 }, role: 'member', inviter: { id: 1 }, baseUrl: 'https://board.example', mailText: { paragraphs: [] } });
  await assert.rejects(invite(), (e) => e.status === 422);
  assert.ok(!invites.some((x) => x !== 'SELECT'), `Einladung nach gescheitertem Versand: ${invites}`);
  mail.send = async () => {};
  await invite();
  assert.ok(invites.includes('INSERT'));

  // Geschlossene Registrierung: Der Link führt zur Anmeldung, wenn dort Konten entstehen. Sonst geht keine Einladung hinaus.
  const lead = async (auth, sso, registration = 'closed', more = {}) => {
    const s = { ...SETTINGS, scim: { enabled: false }, ...more, auth: { localLogin: 'all', provision: 'active', ...auth }, general: { ...SETTINGS.general, registration } };
    world({ ...near(), 'lib/db.js': db, 'lib/settings.js': loose({ get: async () => s, mailConfigured: async () => true, ssoConfigured: async () => sso }), 'lib/mail.js': mail });
    delete require.cache[file('lib/invites.js')];
    let to = null;
    mail.send = async (...a) => (to = [new URL(a[4].url).pathname, a[3][0]].join());
    return real('lib/invites.js').create({ email: 'gast@example.org', target: { boardId: 'b' }, role: 'editor', inviter: { id: 1 }, baseUrl: 'https://board.example', mailText: { paragraphs: ['neu'], signIn: ['da'] } }).then(() => to, (e) => e.status);
  };
  assert.deepStrictEqual([await lead({}, true), await lead({}, false), await lead({ provision: 'off' }, true), await lead({ localLogin: 'admins' }, true, 'open'), await lead({}, true, 'open'), await lead({ provision: 'off' }, true, 'closed', { scim: { enabled: true } })],
    ['/login,da', 403, 403, '/login,da', '/register,neu', '/login,da']);
  // Ein Team lädt über denselben Weg ein, mit eigenem Text
  {
    const s = { ...SETTINGS, auth: { localLogin: 'all', provision: 'active' }, general: { ...SETTINGS.general, registration: 'closed' } }, asked = [];
    world({ ...near(), 'lib/db.js': loose({ one: async (sql) => (/FROM teams/.test(sql) ? { id: 1, name: 'Team' } : /FROM team_members/.test(sql) ? { role: 'admin' } : null), query: async () => ({ rows: [] }) }), 'lib/auth.js': { rateLimit() {} },
      'lib/settings.js': loose({ get: async () => s, mailConfigured: async () => true, ssoConfigured: async () => true }), 'lib/mail.js': mail });
    for (const f of ['lib/invites.js', 'lib/teams.js']) delete require.cache[file(f)];
    mail.send = async (...a) => void asked.push([new URL(a[4].url).pathname, a[3].length, /nimm die Einladung/.test(a[3][1])]);
    assert.deepStrictEqual(await real('lib/teams.js').invite('1', { id: 1, username: 'Kim', role: 'user' }, 'gast@example.org', 'member', 'https://board.example', true), { invited: true });
    assert.deepStrictEqual(asked, [['/login', 3, true]]);
  }
}

/* ---------------- Verzeichnis: LDAP und Kerberos ---------------- */

// Wertet LDAP-Filter aus, soweit sie hier vorkommen
function matches(filter, entry) {
  let i = 0;
  const node = () => {
    const c = filter[++i];
    let r;
    if ('&|!'.includes(c)) {
      const parts = [];
      for (i++; filter[i] === '(';) parts.push(node());
      r = c === '&' ? parts.every(Boolean) : c === '|' ? parts.some(Boolean) : !parts[0];
    } else {
      const end = filter.indexOf(')', i), [key, ...rest] = filter.slice(i, end).split('=');
      const want = rest.join('=').replace(/\\([0-9a-f]{2})/g, (_, x) => String.fromCharCode(parseInt(x, 16))).toLowerCase();
      r = !key.includes(':') && [].concat(entry[key] ?? []).some((v) => String(v).toLowerCase() === want);
      i = end;
    }
    i++;
    return r;
  };
  return node();
}

async function directoryCases() {
  const ldapts = require('ldapts'), { Client } = ldapts, SLOW = 200, binds = [];
  let slow = SLOW;
  const base = { objectCategory: 'person', objectClass: ['user'] };
  const people = [
    { ...base, dn: 'cn=anna', objectGUID: 'anna', sAMAccountName: 'Schmidt', userPrincipalName: 'anna.schmidt@firma.de', mail: 'anna@firma.de' },
    { ...base, dn: 'cn=bernd', objectGUID: 'bernd', sAMAccountName: 'bernd', userPrincipalName: 'bernd@firma.de', mail: 'schmidt@firma.de' },
    { ...base, dn: 'cn=carla', objectGUID: 'carla', sAMAccountName: 'carla', userPrincipalName: 'carla@firma.de', mail: 'dora@firma.de', ou: 'extern' },
  ];
  ldapts.Client = class {
    async bind(dn, pw) {
      binds.push(dn);
      await sleep(slow);
      if (pw !== 'richtig') throw new ldapts.InvalidCredentialsError();
    }

    async search(_base, { filter }) {
      return { searchEntries: people.filter((e) => matches(filter, e)) };
    }

    async unbind() {}
  };
  try {
    const { ldap: _, ...others } = Object.fromEntries(Object.entries(near()).map(([k, v]) => [k === 'lib/ldap.js' ? 'ldap' : k, v]));
    const cfg = { enabled: true, url: 'ldaps://x', baseDn: 'dc=x', bindDn: 'cn=dienst', bindPassword: 'richtig', attrId: 'objectGUID', attrLogin: 'sAMAccountName', attrEmail: 'mail', attrName: 'displayName', attrGroups: 'memberOf',
      userFilter: '(&(objectCategory=person)(objectClass=user)(!(userAccountControl:1.2.840.113556.1.4.803:=2))(|(sAMAccountName={login})(userPrincipalName={login})(mail={login})))' };
    const settings = { ...SETTINGS, general: { baseUrl: 'https://board.example' }, ldap: cfg, kerberos: { enabled: true, realm: 'FIRMA.DE' } };
    world({ ...others, 'lib/db.js': makeDb(0), 'lib/settings.js': loose({ get: async () => settings }) });
    const kerberos = real('lib/kerberos.js'), identity = real('lib/identity.js'), sso = routesOf('lib/routes/sso.js');
    let principal, who;
    kerberos.accept = async () => ({ principal, response: '' });
    identity.needsMfa = () => null;
    identity.resolve = async (_req, id) => void (who = id.externalId);
    const enter = async (name, change = {}) => {
      Object.assign(settings.ldap, cfg, { userFilter: FILTER, attrLogin: 'sAMAccountName' }, change);
      principal = `${name}@FIRMA.DE`;
      who = null;
      await request(sso.get('GET /api/auth/kerberos'), { method: 'GET', headers: { authorization: 'Negotiate YWJj' }, rest: [{ url: new URL('http://x/api/auth/kerberos') }] });
      return who;
    };
    const FILTER = cfg.userFilter;
    assert.strictEqual(await enter('schmidt'), 'anna', 'gefunden wird das Konto, nicht die gleich lautende E-Mail-Adresse');
    assert.strictEqual(await enter('bernd'), 'bernd');
    assert.strictEqual(await enter('dora'), null, 'nur die Adresse passt');
    // Eigene Filter gelten weiter: nur nach UPN, ohne äußere Klammern, mit Ausschluss, und mit dem UPN als Anmeldename
    assert.strictEqual(await enter('carla', { userFilter: '(userPrincipalName={login})' }), 'carla');
    assert.strictEqual(await enter('carla', { userFilter: 'sAMAccountName={login}' }), 'carla');
    assert.strictEqual(await enter('carla', { userFilter: '(&(sAMAccountName={login})(!(ou=extern)))' }), null);
    assert.strictEqual(await enter('carla', { attrLogin: 'userPrincipalName' }), 'carla');

    // Falsches Kennwort dauert gleich lange, ob es den Eintrag gibt oder nicht, und ohne Eintrag kommt keine Anfrage an das Verzeichnis dazu
    Object.assign(settings.ldap, cfg, { userFilter: FILTER });
    const ldap = real('lib/ldap.js'), time = async (login) => {
      binds.length = 0;
      const t = performance.now();
      assert.strictEqual(await ldap.authenticate(cfg, login, 'falsch'), null);
      return [performance.now() - t, binds.length];
    };
    const [known, a] = await time('bernd'), [unknown, b] = await time('niemand');
    assert.ok(Math.abs(known - unknown) < SLOW * 0.7 && a === 2 && b === 1, `Antwortzeit: ${Math.round(known)} und ${Math.round(unknown)} ms, ${a} und ${b} Anmeldungen`);
    assert.strictEqual((await ldap.authenticate(cfg, 'bernd', 'richtig')).externalId, 'bernd');
    // Gelungene Anmeldungen zählen nicht, Fehlversuche weiter
    slow = 0;
    for (let i = 0; i < 12; i++) assert.ok(await ldap.authenticate(cfg, 'anna.schmidt@firma.de', 'richtig'), `Anmeldung ${i + 1}`);
    for (let i = 0; i < 10; i++) assert.strictEqual(await ldap.authenticate(cfg, 'anna.schmidt@firma.de', 'falsch'), null);
    await assert.rejects(ldap.authenticate(cfg, 'anna.schmidt@firma.de', 'richtig'), { status: 429 });
  } finally {
    ldapts.Client = Client;
  }
}

/* ---------------- Keycloak: Cookies, zweiter Faktor, Bestätigen ---------------- */

async function providerCases() {
  const ISSUER = 'https://sso.example', key = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }), fetchReal = globalThis.fetch;
  const settings = { ...SETTINGS, auth: { localLogin: 'all', sessionHours: 1 }, general: { baseUrl: 'https://board.example' }, oidc: { enabled: true, issuer: ISSUER, clientId: 'vb', scopes: 'openid' } };
  const { db, sessions, auth, routes } = signInWorld({ settings, without: ['lib/identity.js'] }), sso = routesOf('lib/routes/sso.js'), identity = real('lib/identity.js');
  const code = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (u.endsWith('/openid-configuration')) return Response.json({ issuer: ISSUER, jwks_uri: `${ISSUER}/keys`, authorization_endpoint: `${ISSUER}/auth`, token_endpoint: `${ISSUER}/token` });
    if (u.endsWith('/keys')) return Response.json({ keys: [{ ...key.publicKey.export({ format: 'jwk' }), kid: 'k' }] });
    const now = Math.floor(Date.now() / 1000), claims = JSON.parse(Buffer.from(init.body.get('code'), 'base64url'));
    const body = `${code({ alg: 'RS256', kid: 'k' })}.${code({ iss: ISSUER, aud: 'vb', iat: now, exp: now + 60, ...claims })}`;
    return Response.json({ id_token: `${body}.${crypto.sign('sha256', Buffer.from(body), key.privateKey).toString('base64url')}` });
  };
  identity.resolve = async (_req, id) => db.rows.get(Number(id.externalId));
  db.on(/^SELECT user_id FROM user_identities/, (p) => [{ user_id: Number(p[1]) }]);
  const cookies = (r) => [].concat(r.headers['set-cookie'] || []), jar = (list) => list.map((c) => c.split(';')[0]).join('; ');
  const get = (path, cookie) => request(sso.get(`GET ${path.split('?')[0]}`), { method: 'GET', secure: true, headers: { cookie: cookie || '' }, rest: [{ url: new URL(path, 'https://board.example') }] });
  const back = (began, cookie, claims) => {
    const to = new URL(began.headers.location).searchParams;
    return get(`/api/auth/oidc/callback?${new URLSearchParams({ state: to.get('state'), code: code({ nonce: to.get('nonce'), ...claims }) })}`, cookie);
  };
  const session = (r) => cookies(r).find((c) => c.startsWith('__Host-vb_sid='))?.split(';')[0];
  const stale = (cookie) => auth.staleSession({ headers: { cookie }, socket: { encrypted: true } });
  try {
    db.rows.set(1, { ...PERSON, id: 1, password_hash: auth.EXTERNAL_HASH });
    db.rows.set(2, { ...PERSON, id: 2, password_hash: auth.EXTERNAL_HASH, totp_enabled: true, totp_secret: 'JBSWY3DPEHPK3PXP' });
    // Zwei Tabs beginnen zugleich: beide gelingen, jeder mit seinem Cookie, das keine Nachbar-Domain setzen kann
    const two = [await get('/api/auth/oidc/start'), await get('/api/auth/oidc/start')], all = jar(two.flatMap(cookies));
    assert.ok(two.every((r) => /^__Host-vb_sso_\w+=.*Path=\/; HttpOnly; SameSite=Lax.*Secure$/.test(cookies(r)[0])), cookies(two[0])[0]);
    assert.ok(!session(await back(two[0], all.replaceAll('__Host-', ''), { sub: '1' })), 'ungeschütztes Cookie');
    const third = await get('/api/auth/oidc/start', all), both = jar([...two, third].flatMap(cookies));
    for (const began of [third, two[1]]) assert.ok(session(await back(began, both, { sub: '1' })), 'jede begonnene Anmeldung gelingt');
    // Abgebrochene häufen sich nicht an
    const many = Array.from({ length: 9 }, (_, i) => `__Host-vb_sso_alt${i}=x`), next = cookies(await get('/api/auth/oidc/start', `${many.join('; ')}; andere=1`));
    assert.deepStrictEqual(next.filter((c) => /Max-Age=0/.test(c)).map((c) => c.split('=')[0].slice(-4)), ['alt0', 'alt1', 'alt2', 'alt3', 'alt4']);

    // Zweiter Faktor: Das Ticket steht nur im Cookie
    const b = await get('/api/auth/oidc/start?next=/board/abc'), half = await back(b, jar(cookies(b)), { sub: '2' }), ticket = cookies(half).find((c) => c.startsWith('__Host-vb_mfa='));
    assert.strictEqual(half.headers.location, '/login?mfa=1&next=%2Fboard%2Fabc');
    assert.ok(/^__Host-vb_mfa=[\w-]{32}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=300; Secure$/.test(ticket) && !session(half), ticket);
    db.on(/^UPDATE users SET totp_last_counter/, () => [{ id: 2 }]);
    const enter = (cookie) => request(routes.get('POST /api/auth/login/mfa'), { secure: true, headers: { cookie }, body: { code: real('lib/totp.js').hotp('JBSWY3DPEHPK3PXP', Math.floor(Date.now() / 30000)) } });
    assert.strictEqual((await enter('')).code, 'mfa_expired');
    const done = await enter(jar([ticket]));
    assert.ok(done.status === 200 && cookies(done).some((c) => /^__Host-vb_mfa=;/.test(c)) && (await stale(session(done))) === null, 'Code eingelöst, das zählt als eigene Eingabe');
    assert.strictEqual((await enter(jar([ticket]))).code, 'mfa_expired', 'nur einmal');

    // Neue Sitzung ohne Eingabe beim Dienst: reicht nicht. Nennt er eine frische Eingabe, muss niemand noch einmal bestätigen.
    const seconds = () => Math.floor(Date.now() / 1000), enterWith = async (claims) => {
      const s = await get('/api/auth/oidc/start');
      return session(await back(s, jar(cookies(s)), { sub: '1', ...claims }));
    };
    assert.strictEqual(await stale(await enterWith({ auth_time: seconds() })), null, 'frisch eingegeben');
    assert.strictEqual(await stale(await enterWith({ auth_time: seconds() - 7200 })), 'sso');
    const mine = await enterWith({});
    assert.strictEqual(await stale(mine), 'sso');
    await assert.rejects(auth.requireFresh({ headers: { cookie: mine }, socket: { encrypted: true } }), (e) => e.status === 403 && e.code === 'reauth_sso');
    const confirm = async (claims) => {
      const s = await get('/api/auth/confirm', mine), to = new URL(s.headers.location).searchParams;
      assert.deepStrictEqual([to.get('prompt'), to.get('max_age')], ['login', '0']);
      const r = await back(s, jar(cookies(s)), claims);
      assert.ok(!session(r), 'keine neue Sitzung');
      return r.headers.location;
    };
    const { silentProviders } = real('lib/routes/sso.js');
    assert.deepStrictEqual(silentProviders(), []);
    assert.strictEqual(await confirm({ sub: '1' }), '/?confirm=stale', 'ohne auth_time');
    assert.deepStrictEqual(silentProviders(), ['oidc'], 'die Administration erfährt davon');
    assert.strictEqual(await confirm({ sub: '1', auth_time: seconds() - 600 }), '/?confirm=stale');
    assert.deepStrictEqual(silentProviders(), []);
    // Die Uhr des Anbieters geht nach: Verglichen wird innerhalb des Tokens
    assert.strictEqual(await confirm({ sub: '1', iat: seconds() - 200, auth_time: seconds() - 800 }), '/?confirm=stale');
    assert.strictEqual(await stale(mine), 'sso');
    assert.strictEqual(await stale(await enterWith({ iat: seconds() - 200, auth_time: seconds() - 201 })), null);
    assert.strictEqual(await confirm({ sub: '1', iat: seconds() + 50, auth_time: seconds() - 60 }), '/?confirm=stale', 'die Uhr geht vor');
    assert.strictEqual(await confirm({ sub: '2', auth_time: seconds() }), '/?confirm=other');
    assert.strictEqual(await stale(mine), 'sso');
    assert.strictEqual(await confirm({ sub: '1', iat: seconds() - 200, auth_time: seconds() - 201 }), '/?confirm=ok');
    assert.strictEqual(await confirm({ sub: '1', auth_time: seconds() }), '/?confirm=ok');
    assert.strictEqual(await stale(mine), null);
    assert.strictEqual((await get('/api/auth/confirm')).headers.location, '/login', 'ohne Sitzung');
    assert.ok(sessions.size > 0);
  } finally {
    globalThis.fetch = fetchReal;
  }
}

/* ---------------- Angaben des Anmeldedienstes ---------------- */

async function identityCases() {
  const db = makeDb(0), saved = [], { identity: _, ...others } = Object.fromEntries(Object.entries(near()).map(([k, v]) => [k === 'lib/identity.js' ? 'identity' : k, v]));
  world({ ...others, 'lib/db.js': db, 'lib/settings.js': loose({ get: async () => ({ ...SETTINGS, auth: { provision: 'active' }, smtp: { host: 'x', from: 'board@example.org' } }) }) });
  db.on(/^SELECT u\.\* FROM user_identities/, (p) => (p[1] === 'da' ? [{ ...PERSON, id: 1, password_hash: '!extern' }] : []));
  db.on(/^UPDATE users SET display_name = \$2, username = \$2/, (p) => {
    saved.push([p[1], p[2]]);
    return [{ ...PERSON, id: 1, display_name: p[1], email: p[2] }];
  });
  const { resolve } = real('lib/identity.js'), id = (o) => ({ provider: 'saml', emailVerified: true, name: 'Erika', ...o });
  for (const email of ['a@x.example, b@y.example', 'a@x.example;b@y.example', 'Erika <a@x.example>', 'a@x.example\r\nBcc: b@y.example', 'a b@x.example']) {
    await assert.rejects(resolve({}, id({ externalId: 'neu', email })), (e) => e.code === 'no_email', email);
    assert.strictEqual((await resolve({}, id({ externalId: 'da', email }))).email, PERSON.email, 'verknüpft: meldet sich weiter an, die Adresse bleibt');
  }
  saved.length = 0;
  await resolve({}, id({ externalId: 'da', email: 'erika@intern', name: '\u202eErika\u200b' })); // Domains ohne Punkt gibt es in internen Netzen
  await resolve({}, id({ externalId: 'da', email: 'erika@example.org', name: '\u200b\u3164' }));
  await resolve({}, id({ externalId: 'da', email: '', name: '😀'.repeat(80) }));
  assert.deepStrictEqual(saved, [['Erika', 'erika@intern'], ['erika', 'erika@example.org'], ['😀'.repeat(60), PERSON.email]]);

  // Beim Versand ist eine Adresse genau eine, auch wenn eine alte Zeile etwas anderes enthält
  const nodemailer = require('nodemailer'), create = nodemailer.createTransport, mails = [];
  nodemailer.createTransport = () => ({ sendMail: async (m) => (mails.push(m), {}) });
  try {
    delete require.cache[file('lib/mail.js')];
    await real('lib/mail.js').send('a@x.example, b@y.example', 'Betreff', 'Titel', []);
    await real('lib/mail.js').send('a@x.example', 'Betreff', 'Titel', []);
    const to = mails.map((m) => new (require('nodemailer/lib/mail-composer'))(m).compile().getEnvelope().to);
    assert.ok(to[0].length <= 1, `${to[0]}`);
    assert.deepStrictEqual(to[1], ['a@x.example']);
  } finally {
    nodemailer.createTransport = create;
  }

  // Als wechselnd ausgewiesene Kennungen: Eine bestehende Verknüpfung gilt, sonst jedes Mal die bestätigte Adresse, ohne etwas zu verknüpfen und nie für
  // die Administration
  const people = [
    { ...PERSON, id: 5, role: 'admin', email: 'chefin@example.org', external_link_ok: true, password_hash: '!external' }, { ...PERSON, id: 6, role: 'admin', email: 'fest@example.org', password_hash: '!external' },
    { ...PERSON, id: 7, email: 'erika@example.org', password_hash: '!external' }];
  const kept = [], links = new Map([['fest-6', 6]]), again = makeDb(0), one = (test) => people.filter(test).map((u) => ({ ...u }));
  world({ ...others, 'lib/db.js': again, 'lib/settings.js': loose({ get: async () => ({ ...SETTINGS, auth: { provision: 'active' } }) }) });
  again.on(/^SELECT u\.\* FROM user_identities/, (p) => one((u) => u.id === links.get(p[1])));
  again.on(/^SELECT \* FROM users WHERE lower\(email\)/, (p) => one((u) => u.email === p[0].toLowerCase()));
  again.on(/^INSERT INTO user_identities/, (p) => void links.set(p[1], p[2]));
  again.on(/^INSERT INTO users/, (p) => {
    people.push({ ...PERSON, id: 9, email: p[1], password_hash: p[2] });
    return one((u) => u.id === 9);
  });
  again.on(/^UPDATE users SET external_link_ok = external_link_ok AND NOT/, (p) => {
    if (p[2]) people.find((u) => u.id === p[0]).external_link_ok = false;
    return one((u) => u.id === p[0]);
  });
  again.on(/^UPDATE users SET display_name/, (p) => {
    kept.push(p[2]);
    people.find((u) => u.id === p[0]).role = p[3];
    return one((u) => u.id === p[0]);
  });
  const enter = (externalId, email, o) => real('lib/identity.js').resolve({}, { provider: 'saml', transient: true, externalId, email, emailVerified: true, name: 'Name', ...o }).then((u) => u.id, (e) => e.code);
  assert.deepStrictEqual([await enter('_a1', 'Erika@example.org'), await enter('_b2', 'erika@example.org', { isAdmin: true }), people[2].role], [7, 7, 'user'], 'gewöhnliche Person, die Gruppe allein macht sie nicht zur Administration');
  assert.deepStrictEqual([await enter('_c3', 'neu@example.org', { isAdmin: true }), await enter('_d4', 'neu@example.org', { isAdmin: true })], [9, 9], 'neues Konto, auch beim zweiten Mal');
  assert.deepStrictEqual([await enter('_e5', 'chefin@example.org'), await enter('_f6', 'chefin@example.org'), people[0].external_link_ok], ['admin_nameid', 'admin_nameid', true], 'Administration: abgelehnt, die Freigabe bleibt');
  assert.deepStrictEqual([await enter('fest-6', 'fest@example.org'), await enter('fest-6', '', { emailVerified: false })], [6, 6], 'bestehende Verknüpfung, auch ohne bestätigte Adressen');
  assert.strictEqual(await enter('_g7', 'erika@example.org', { emailVerified: false }), 'unverified_email');
  assert.deepStrictEqual([...links.keys()], ['fest-6'], 'nichts verknüpft');
  // Eine gewöhnliche Kennung, die wie eine Adresse aussieht, führt nur zum eigenen Konto
  assert.strictEqual(await enter('email:chefin@example.org', 'erika@example.org', { transient: false }), 7);
  assert.strictEqual(await enter('email:fest@example.org', '', { transient: false, emailVerified: false }), 'no_email');
  // Sendet der Anbieter danach gleichbleibende Kennungen, gilt die Freigabe noch
  assert.deepStrictEqual([await enter('fest-5', 'chefin@example.org', { transient: false }), people[0].external_link_ok, links.get('fest-5')], [5, false, 5]);

  // Kennungen, die nie wechseln: Eine zweite zur selben Adresse gehört einer anderen Person, bis die Administration sie zulässt. Dann gilt nur noch sie.
  const provider = 'oidc', held = () => [...links.keys()].filter((k) => k.startsWith('sub-')).join();
  people.push({ ...PERSON, id: 11, email: 'anna@example.org', password_hash: '!external' });
  again.on(/^SELECT 1 FROM user_identities WHERE user_id/, (p) => ([...links.values()].includes(p[0]) ? [{}] : []));
  again.on(/^DELETE FROM user_identities WHERE user_id = \$1 AND provider = \$2$/, (p) => void [...links].forEach(([k, v]) => v === p[0] && links.delete(k)));
  const stable = (externalId) => enter(externalId, 'anna@example.org', { provider, stable: true, transient: false });
  assert.deepStrictEqual([await stable('sub-1'), await stable('sub-1'), await stable('sub-2'), held()], [11, 11, 'other_identity', 'sub-1']);
  people.find((u) => u.id === 11).external_link_ok = true;
  assert.deepStrictEqual([await stable('sub-2'), await stable('sub-1'), held()], [11, 'other_identity', 'sub-2'], 'zugelassen: die bisherige Kennung gilt nicht mehr');

  // Eine Anmeldung über einen anderen Dienst verbraucht die Freigabe nicht. Wer bisher über den Pfad im Verzeichnis verknüpft ist, geht zum Merkmal über
  people.find((u) => u.id === 11).external_link_ok = true;
  assert.deepStrictEqual([await enter('saml-11', 'anna@example.org', { transient: false }), people.find((u) => u.id === 11).external_link_ok], [11, true]);
  again.on(/^UPDATE user_identities SET external_id/, (p) => {
    links.set(p[2], links.get(p[1]));
    links.delete(p[1]);
  });
  people.push({ ...PERSON, id: 12, role: 'admin', email: 'otto@example.org', password_hash: '!external' });
  links.set('cn=otto', 12);
  const ldap = (externalId, formerId) => enter(externalId, 'otto@example.org', { provider: 'ldap', stable: true, transient: false, formerId });
  assert.deepStrictEqual([await ldap('uuid-2', 'cn=anders'), await ldap('uuid-1', 'cn=otto'), links.has('cn=otto'), links.get('uuid-1'), await ldap('uuid-2', 'cn=otto')], ['admin_link', 12, false, 12, 'admin_link']);

  // Die lokale Administration behält ihre Adresse, andere Konten folgen dem Verzeichnis
  kept.length = 0;
  for (const [password_hash, role] of [['scrypt$1$1$1$x$y', 'admin'], ['!external', 'admin'], ['scrypt$1$1$1$x$y', 'user']]) {
    Object.assign(people.find((u) => u.id === 11), { password_hash, role });
    await enter('sub-2', 'fremd@example.org', { provider, stable: true, transient: false });
  }
  assert.deepStrictEqual(kept, ['anna@example.org', 'fremd@example.org', 'fremd@example.org']);
}

/* ---------------- Benutzerabgleich ---------------- */

async function provisioning() {
  const db = makeDb(3), settings = { ...SETTINGS, scim: { enabled: true } };
  world({ ...near(), 'lib/db.js': db, 'lib/settings.js': loose({ get: async () => settings }) });
  const auth = real('lib/auth.js'), scim = real('lib/routes/scim.js');
  settings.scim.tokenHash = auth.sha256('tok');
  db.on(/^SELECT \* FROM users WHERE id = \$1 AND role <> 'guest'( FOR UPDATE)?$/, async (p, v, text) => {
    if (/FOR UPDATE/.test(text)) await v.lock(`u${p[0]}`);
    return [v.get(p[0])].filter(Boolean);
  });
  db.on(/^SELECT count\(\*\)::int AS n, count\(\*\) FILTER/, (p, v) => {
    const rest = v.all().filter((u) => u.role === 'admin' && u.status === 'active' && u.id !== +p[1]);
    return [{ n: rest.length, local: rest.filter((u) => u.password_hash !== p[0]).length }];
  });
  db.on(/^UPDATE users x SET email = COALESCE\(\$2, x\.email\)/, async (p, v) => {
    await v.lock(`u${p[0]}`);
    const old = v.get(p[0]), next = { ...old, email: p[1] ?? old.email, display_name: p[2] ?? old.display_name, ...(p[3] === false ? { status: 'disabled' } : {}) };
    v.set(old.id, next);
    return [{ ...next, unverified: false, was: old.status }];
  });
  const fill = (hash) => {
    db.rows.clear();
    for (const id of [1, 2]) db.rows.set(id, { ...PERSON, id, role: 'admin', email: `${id}@example.org`, password_hash: hash });
    db.rows.set(3, { ...PERSON, id: 3, password_hash: auth.EXTERNAL_HASH, display_name: 'Alter Name', email: 'alt@example.org' });
  };
  const call = (method, id, body, wait) => request((req, res) => scim.handle(req, res, new URL(`http://localhost/scim/v2/Users/${id}`)), { method, headers: { authorization: 'Bearer tok' }, body, wait });
  for (const hash of ['scrypt$1$1$1$x$y', auth.EXTERNAL_HASH]) {
    fill(hash);
    const both = await Promise.all([call('DELETE', 1), call('DELETE', 2)]);
    assert.deepStrictEqual(both.map((r) => r.status).sort(), [204, 409], 'zwei Administrationskonten zugleich gesperrt');
    assert.strictEqual([...db.rows.values()].filter((u) => u.role === 'admin' && u.status === 'active').length, 1, 'eines bleibt aktiv');
  }
  // Was die Anfrage nicht nennt, ändert sie nicht, auch wenn es sich ändert, während sie noch eintrifft
  fill('scrypt$1$1$1$x$y');
  const slow = call('PATCH', 3, { schemas: [scim.PATCH], Operations: [{ op: 'replace', path: 'active', value: true }] }, 60);
  await sleep(30);
  db.rows.set(3, { ...db.rows.get(3), display_name: 'Neuer Name', email: 'neu@example.org' });
  assert.strictEqual((await slow).status, 200);
  assert.deepStrictEqual([db.rows.get(3).display_name, db.rows.get(3).email], ['Neuer Name', 'neu@example.org']);
  // Anmeldeadresse: userName, sonst die Haupt- oder dienstliche Adresse. Private und andere Nebenadressen ändern sie nie.
  const patch = async (...ops) => {
    fill('scrypt$1$1$1$x$y');
    const r = await call('PATCH', 3, { Operations: ops.map(([path, value]) => ({ op: 'replace', ...(path ? { path } : {}), value })) });
    return `${r.status} ${db.rows.get(3).email} ${db.rows.get(3).display_name}`;
  };
  for (const [want, ...ops] of [
    ['alt', ['emails[type eq "home"].value', 'privat@example.org']], ['alt', ['emails', [{ type: 'home', value: 'privat@example.org' }]]], ['alt', ['emails', []]],
    ['neu', ['emails[type eq "work"].value', 'Neu@example.org']], ['neu', ['emails', [{ type: 'home', value: 'privat@example.org' }, { type: 'work', value: 'neu@example.org' }]]],
    ['neu', ['emails', [{ value: 'x@example.org' }, { value: 'neu@example.org', primary: true }]]], ['neu', ['emails', [{ value: 'neu@example.org' }]]], ['neu', ['emails.value', 'neu@example.org']], ['neu', ['emails[primary eq true].value', 'neu@example.org']],
    ['neu', ['userName', 'neu@example.org'], ['emails[type eq "work"].value', 'dienst@example.org']], ['neu', ['emails[type eq "work"].value', 'dienst@example.org'], ['userName', 'neu@example.org']],
    ['neu', [null, { userName: 'neu@example.org', emails: [{ value: 'x@example.org', primary: true }] }]], ['neu', ['userName', 'neu@example.org'], ['displayName', '\u200b']],
  ]) assert.strictEqual(await patch(...ops), `200 ${want}@example.org Alter Name`, JSON.stringify(ops));
  assert.match(await patch(['userName', 'a@x.example,b@y.example']), /^400 alt@/);
  // Ein Namensteil allein ergibt keinen Anzeigenamen, null heißt nicht angegeben, und name kommt auch als Ganzes
  for (const [want, ...ops] of [
    ['Alter Name', ['name.familyName', 'Neu']], ['Alter Name', [null, { name: { givenName: 'Erika' } }]], ['Alter Name', ['displayName', null]], ['Alter Name', ['name', null]], ['Alter Name', ['name.formatted', null]],
    ['Erika Neu', ['name.givenName', 'Erika'], ['name.familyName', 'Neu']], ['Erika Neu', ['name', { givenName: 'Erika', familyName: 'Neu' }]], ['E. Neu', [null, { name: { formatted: 'E. Neu', familyName: 'Neu' } }]],
    ['Anzeige', ['name', { formatted: 'E. Neu' }], ['displayName', 'Anzeige']],
  ]) assert.strictEqual(await patch(...ops), `200 alt@example.org ${want}`, JSON.stringify(ops));
  await patch(['active', null]);
  assert.strictEqual(db.rows.get(3).status, 'active', 'active: null sperrt niemanden');
  // Inzwischen gelöscht: nicht gefunden statt eines Serverfehlers
  const late = call('PATCH', 3, { schemas: [scim.PATCH], Operations: [{ op: 'replace', path: 'active', value: true }] }, 60);
  await sleep(30);
  db.rows.delete(3);
  assert.strictEqual((await late).status, 404);
}

/* ---------------- Einstellungen ---------------- */

async function settingsCases() {
  const db = makeDb(1), stored = new Map();
  world({ 'lib/db.js': db });
  let pendingRows = null;
  db.on(/^SELECT key, value FROM settings/, () => [...stored].map(([key, value]) => ({ key, value: structuredClone(value) })));
  db.on(/^INSERT INTO settings/, (p) => {
    pendingRows?.push(p[0]);
    stored.set(p[0], structuredClone(p[1]));
    return [];
  });
  const settings = real('lib/settings.js');
  const form = async () => {
    const { stands, general } = await settings.forAdmin();
    return { stands, general };
  };
  const a = await form(), b = await form();
  assert.ok(!JSON.stringify(a.stands).includes('undefined') && Object.values(a.stands).every((s) => /^[0-9a-f]{16}$/.test(s)));
  await settings.updateAll({ general: { ...a.general, siteName: 'Von Anna' } }, { known: a.stands });
  await assert.rejects(settings.updateAll({ general: { ...b.general, registration: 'closed' } }, { known: b.stands }), (e) => e.status === 409 && e.code === 'settings_changed', 'ein älteres Formular setzt nichts zurück');
  assert.strictEqual((await settings.get()).general.siteName, 'Von Anna');
  // Formular von vor diesem Schutz: verständlich abgelehnt. Ein einzelner Schalter nennt nur, was er ändert, und bleibt möglich.
  await assert.rejects(settings.updateAll({ general: b.general }, { known: {} }), (e) => e.status === 409 && /älter als die Anwendung/.test(e.message));
  await settings.updateAll({ general: { registration: 'closed' } }, { known: {} });
  assert.deepStrictEqual([(await settings.get()).general.siteName, (await settings.get()).general.registration], ['Von Anna', 'closed']);
  // Zwei Schalter desselben Bereichs zugleich: Beide gelten
  await Promise.all([settings.update('collab', { chat: false }), settings.update('collab', { files: false })]);
  assert.deepStrictEqual([(await settings.get()).collab.chat, (await settings.get()).collab.files], [false, false]);
  // Mehrere Bereiche: scheitert eine Prüfung, ist keiner geschrieben
  pendingRows = [];
  await assert.rejects(settings.updateAll({ general: { siteName: 'Halb' }, collab: { chat: true } }, { check: async () => {
    throw Object.assign(new Error('nein'), { status: 400 });
  } }), /nein/);
  assert.deepStrictEqual(pendingRows, []);
  // Geheimnisse beeinflussen den Stand nicht: Er sagt nichts über sie aus
  const before = (await settings.forAdmin()).stands.smtp;
  await settings.update('smtp', { pass: 'streng-geheim' });
  assert.strictEqual((await settings.forAdmin()).stands.smtp, before);
  // E-Mail-Domains: Unbrauchbares wird genannt statt weggelassen, sonst stünde die Registrierung plötzlich allen offen
  const domains = async () => (({ allowedDomains, blockedDomains }) => [allowedDomains, blockedDomains])((await settings.get()).security);
  await settings.update('security', { allowedDomains: '@Firma.example, zweite.example\n', blockedDomains: 'müller.example' });
  assert.deepStrictEqual(await domains(), ['firma.example\nzweite.example', 'xn--mller-kva.example']);
  for (const key of ['allowedDomains', 'blockedDomains']) for (const bad of ['*.firma.example', 'gut.example localhost', 'max@firma.example', '10.0.0.1']) {
    await assert.rejects(settings.update('security', { [key]: bad }), (e) => /^Keine gültige E-Mail-Domain: /.test(e.message) && e.message.includes(bad.split(' ').at(-1)), `${key}: ${bad}`);
  }
  assert.deepStrictEqual(await domains(), ['firma.example\nzweite.example', 'xn--mller-kva.example'], 'nach einer Ablehnung bleibt die Liste');
  await settings.update('security', { allowedDomains: ' ' });
  assert.strictEqual((await domains())[0], '', 'leeren geht weiter');
  // Ein älterer Eintrag, den es heute nicht mehr gäbe, wird geladen und stört andere Schalter nicht
  stored.set('security', { ...stored.get('security'), allowedDomains: '*.alt.example' });
  await settings.update('security', { hibpCheck: false });
  assert.deepStrictEqual([(await domains())[0], (await settings.get()).security.hibpCheck], ['*.alt.example', false]);
  // SAML: Adressen gelten nur nach ausdrücklicher Entscheidung als bestätigt. War die Anmeldung beim Update schon an, bleibt es beim Bisherigen, sichtbar für die Administration.
  const trust = async (saml) => {
    if (saml) stored.set('saml', saml); else stored.delete('saml');
    const kept = require.cache[file('lib/settings.js')];
    delete require.cache[kept.id]; // neu gestartet
    const s = (await real('lib/settings.js').get()).saml;
    require.cache[kept.id] = kept;
    return [s.trustEmail, !!s.assumed];
  };
  assert.deepStrictEqual(await trust(null), [false, false]);
  assert.deepStrictEqual(await trust({ enabled: false }), [false, false]);
  assert.deepStrictEqual(await trust({ enabled: true, trustEmail: false }), [false, false]);
  assert.deepStrictEqual(await trust({ enabled: true, buttonLabel: 'Alt' }), [true, true]);
  const saved = async (patch) => {
    await settings.update('saml', patch);
    return trust(stored.get('saml'));
  };
  assert.deepStrictEqual(await saved({ enabled: false, label: 'Neu', trustEmail: true }), [true, true], 'nur mitgespeichert');
  assert.deepStrictEqual(await saved({ trustChecked: true }), [true, false], 'ausdrücklich bestätigt');
  assert.deepStrictEqual(await trust({ enabled: true, entryPoint: 'https://idp.example', idpCert: 'BEGIN CERTIFICATE' }), [true, true]);
  assert.deepStrictEqual(await saved({ trustEmail: false }), [false, false], 'ausgeschaltet');
  assert.deepStrictEqual(await saved({ trustEmail: true }), [true, false]);
  // Neue Angaben zum Mailserver brauchen das Kennwort erneut, alles andere nicht
  const mailForm = { ...(await settings.get()).smtp, host: 'mail.test', port: 587, user: 'v', security: 'starttls', rejectUnauthorized: true, pass: 'erstes' };
  await settings.update('smtp', mailForm);
  delete mailForm.pass;
  for (const o of [{ host: 'x.test' }, { port: 25 }, { user: 'w' }, { security: 'none' }, { rejectUnauthorized: false }]) await assert.rejects(settings.update('smtp', { ...mailForm, ...o }), /Kennwort neu/, JSON.stringify(o));
  await settings.update('smtp', { ...mailForm, port: '587', from: 'neu@mail.test' });
  await settings.update('general', { siteName: 'Neu' });
  assert.deepStrictEqual([(await settings.get()).smtp.pass, (await settings.get()).smtp.from], ['erstes', 'neu@mail.test']);
  await settings.update('smtp', { ...mailForm, host: 'x.test', pass: 'zweites' });
  await settings.update('smtp', { ...mailForm, host: 'y.test', pass: '' });
  await settings.update('smtp', { ...mailForm, host: 'z.test' });
  assert.deepStrictEqual([(await settings.get()).smtp.host, (await settings.get()).smtp.pass], ['z.test', '']);
  // Während gespeichert wird, liest jede Transaktion den bisherigen Stand, ohne eine zweite Verbindung zu brauchen
  db.outside.length = 0;
  await Promise.all([settings.update('general', { siteName: 'Neu' }), ...[1, 2, 3, 4, 5].map((n) => sleep(n).then(() => db.tx(async () => settings.get())))]);
  assert.deepStrictEqual(db.outside, []);
  // Verklemmung beim Speichern: Der zweite Anlauf rechnet neu und übernimmt alles
  let rounds = 0;
  await settings.updateAll({ general: { siteName: 'Nach der Verklemmung' } }, { check: async () => {
    if (++rounds === 1) throw Object.assign(new Error('deadlock detected'), { code: '40P01' });
  } });
  assert.deepStrictEqual([rounds, (await settings.get()).general.siteName], [2, 'Nach der Verklemmung']);
  // Scheitert eine Folge des Speicherns, nennt die Antwort den neuen Stand. Dasselbe Formular lässt sich damit noch einmal speichern und holt sie nach.
  const calls = [];
  let again = false;
  stub('lib/auth.js', loose({ requireAdmin: async () => ({ id: 1, role: 'admin' }), rateLimit() {}, forgetSessions() {}, sha256: (x) => x }));
  stub('lib/audit.js', loose({ log() {} }));
  for (const [name, more] of [['guests', {}], ['embeds', { wake: async () => {} }], ['team-join', {}], ['template-links', {}]]) {
    stub(`lib/${name}.js`, loose({ ...more, revokeAll: async () => {
      calls.push(name);
      if (name === 'guests' && !again) throw new Error('Datenbank kurz weg');
    } }));
  }
  stub('lib/displays.js', loose());
  stub('lib/link-policy.js', loose());
  stub('lib/cloud-files.js', loose({ forgetAll: async () => calls.push('cloud-files') }));
  const save = routesOf('lib/routes/admin.js').get('PUT /api/admin/settings'), off = { guestLinks: false, boardEmbeds: false, teamLinks: false, templateLinks: false, cloudFiles: false };
  await settings.update('collab', { guestLinks: true });
  const shown = await settings.forAdmin(), body = { collab: { ...shown.collab, ...off } };
  const first = await request(save, { method: 'PUT', body: { ...body, stands: { collab: shown.stands.collab } } });
  assert.deepStrictEqual([first.status, first.body?.code, (await settings.get()).collab.guestLinks], [424, 'settings_partly', false], first.error);
  assert.deepStrictEqual([...calls].sort(), ['cloud-files', 'embeds', 'guests', 'team-join', 'template-links'], 'die übrigen Schritte laufen trotzdem');
  assert.deepStrictEqual(Object.keys(first.body).sort(), ['code', 'error', 'stands']);
  calls.length = 0;
  again = true;
  const second = await request(save, { method: 'PUT', body: { ...body, stands: { collab: first.body.stands.collab } } });
  assert.ok(second.status === 200 && calls.includes('guests'), `erneutes Speichern holt es nach: ${second.status} ${second.error || ''} ${calls}`);
}

/* ---------------- Boards: Schlagwörter, Ordnerkopie, Import ---------------- */

async function boardCases() {
  {
    const db = makeDb(3);
    let tags = ['alt'];
    world({ 'lib/db.js': db });
    db.on(/^SELECT tags FROM boards WHERE id = \$1( FOR NO KEY UPDATE)?$/, async (p, v, text) => {
      if (/FOR NO KEY/.test(text)) await v.lock('b1');
      return [{ tags }];
    });
    db.on(/^UPDATE boards SET tags/, (p) => {
      tags = p[1];
      return [];
    });
    db.on(/FROM users WHERE id/, () => [{ id: 1, status: 'active', role: 'user' }]);
    const boards = real('lib/boards.js'), keep = boards.access;
    stub('lib/admin-rights.js', { ...real('lib/admin-rights.js'), effective: async (u) => u });
    boards.access = async () => ({ board: { id: 'b1' }, role: 'editor' });
    const add = (name) => real('lib/board-bulk.js').run({}, { id: 1 }, { action: 'tags', ids: ['b1'], add: [name] });
    const both = await Promise.all([add('von-anna'), add('von-ben')]);
    boards.access = keep;
    assert.deepStrictEqual([both.map((r) => r.done), [...tags].sort()], [[['b1'], ['b1']], ['alt', 'von-anna', 'von-ben']], `Schlagwörter von zwei Personen zugleich: ${JSON.stringify(both)}`);
  }
  // Der Server endet mitten in der Kopie eines Ordners: Der nächste Start räumt die losen Kopien weg
  {
    const there = new Set(['q1', 'q2', 'q3']), marked = new Set(), trashed = new Set(), touched = new Set(), stuck = new Set(), named = [];
    let ended = false, n = 0;
    const closed = () => {
      if (ended) throw new Error('Verbindung beendet');
    };
    const query = async (sql, p) => {
      closed();
      if (/FROM folder_boards/.test(sql)) return { rows: ['q1', 'q2', 'q3'].map((id) => ({ id })) };
      if (/FROM unfinished_copies u/.test(sql)) return { rows: [...marked].filter((id) => !p[0] || p[0].includes(id)).map((id) => ({ id, owner: 1, touched: touched.has(id), gone: trashed.has(id) })) };
      if (/^DELETE FROM unfinished_copies/.test(sql)) p[0].forEach((id) => marked.delete(id));
      if (/INSERT INTO folders/.test(sql)) return named.push(p[0]), { rows: [{ id: 7 }] };
      return { rows: [] };
    };
    world({
      'lib/db.js': { query, one: async (sql) => (closed(), /FROM users/.test(sql) ? { id: 1, status: 'active' } : null), tx: async (fn) => (closed(), fn({ query })), isConflict: () => false },
      'lib/auth.js': { rateLimit() {} }, 'lib/teams.js': { requireFolder: async () => ({ id: 5, name: 'Projekt', team_id: null }) }, 'lib/copy-queue.js': { run: (uid, fn) => fn(), assertSize: async () => {} },
      'lib/boards.js': {
        cache: new Map(), access: async (id) => ({ board: { id, name: id }, role: 'owner' }), mayCopy: () => true, isQuiet: () => false, release() {},
        duplicate: async (id, who, opts) => {
          closed();
          const next = `kopie${++n}`;
          there.add(next);
          if (opts?.part) marked.add(next);
          if (n === 2) ended = true;
          return next;
        },
        discard: async (id) => {
          closed();
          if (stuck.has(id)) throw new Error('gesperrt');
          there.delete(id);
        },
        trash: async (id) => {
          closed();
          if (stuck.has(id)) throw new Error('gesperrt');
          return !!trashed.add(id);
        },
      },
    });
    const copy = real('lib/folder-copy.js');
    await assert.rejects(copy.start(5, { id: 1 }));
    assert.strictEqual(there.size, 5, 'beim Beenden blieben Kopien liegen');
    ended = false;
    await copy.tidy();
    assert.deepStrictEqual([there.size, [...trashed], marked.size], [5, ['kopie1', 'kopie2'], 0], 'der nächste Start legt sie in den Papierkorb und löscht nichts endgültig');
    // Bearbeitet: bleibt. Nicht zu verschieben: bleibt vorgemerkt, der nächste Start versucht es wieder.
    there.add('k-neu').add('k-fest');
    marked.add('k-neu').add('k-fest');
    touched.add('k-neu');
    stuck.add('k-fest');
    await copy.tidy();
    assert.deepStrictEqual([there.has('k-neu'), trashed.has('k-neu'), [...marked]], [true, false, ['k-fest']]);
    stuck.clear();
    await copy.tidy();
    assert.deepStrictEqual([trashed.has('k-fest'), marked.size], [true, 0]);
    // Scheitert die Kopie im laufenden Betrieb, verschwinden unberührte sofort. Bearbeitete und geöffnete bleiben, und die Meldung sagt es.
    const boards = real('lib/boards.js'), next = boards.duplicate;
    const failing = async (after) => {
      let k = 0;
      boards.duplicate = async (...a) => {
        if (++k === 3) {
          after();
          throw new Error('Kontingent');
        }
        return next(...a);
      };
      n = 20;
      ['kopie21', 'kopie22'].forEach((id) => there.delete(id));
      const err = await copy.start(5, { id: 1 }).then(() => null, (e) => e);
      return [err.message.slice(0, 12), there.has('kopie21'), there.has('kopie22'), marked.size];
    };
    assert.deepStrictEqual(await failing(() => {}), ['Kontingent', false, false, 0]);
    assert.deepStrictEqual(await failing(() => touched.add('kopie21')), ['Das Kopieren', true, false, 0]);
    touched.clear();
    assert.deepStrictEqual(await failing(() => boards.cache.set('kopie22', {})), ['Das Kopieren', false, true, 0]);
    boards.duplicate = next;
    boards.cache.clear();
    ['kopie21', 'kopie22', 'k-neu', 'k-fest', 'kopie1', 'kopie2'].forEach((id) => there.delete(id));
    // Lange Namen: Gekürzt wird vor dem Zusatz, in der Sprache der Person
    n = 10;
    real('lib/teams.js').requireFolder = async () => ({ id: 5, name: 'n'.repeat(80), team_id: null });
    await real('lib/i18n.js').run('de', () => copy.start(5, { id: 1 }));
    await real('lib/i18n.js').run('en', () => copy.start(6, { id: 1 }));
    assert.deepStrictEqual(named, ['n'.repeat(72) + ' (Kopie)', 'n'.repeat(73) + ' (copy)']);
    for (let i = 11; i <= 16; i++) there.delete(`kopie${i}`);
    n = 10;
    assert.strictEqual((await copy.start(5, { id: 1 })).copied, 3);
    await copy.tidy();
    assert.ok(there.size === 6 && !marked.size, 'eine fertige Kopie bleibt');
  }
  // Duplizieren: Verschwindet das Board währenddessen aus dem Speicher, zählt der heutige Stand, und die Transaktion braucht keine zweite Verbindung
  {
    const db = makeDb(0), text = { now: 'alt' }, wrote = [], notes = [];
    world({ 'lib/db.js': db, 'lib/settings.js': loose({ get: async () => ({ collab: { storageMaxMb: 0 } }) }) });
    stub('lib/admin-rights.js', { ...real('lib/admin-rights.js'), effective: async (u) => u });
    const boards = real('lib/boards.js');
    db.on(/FROM server_secrets/, () => [{ value: 'geheim' }]);
    db.on(/^SELECT id, name, owner_id, link_access, session/, () => [{ id: 'b1', name: 'Q', owner_id: 1, link_access: 'private', session: {}, archived: false }]);
    db.on(/^SELECT data FROM elements/, () => [{ data: { id: 'n1', type: 'sticky', x: 0, y: 0, w: 9, h: 9, text: text.now } }, { data: { id: 'f1', type: 'frame', x: 0, y: 0, w: 9, h: 9, title: 'F' } }]);
    db.on(/^SELECT id FROM elements/, () => [{ id: 'n1' }, { id: 'f1' }]);
    db.on(/^SELECT b\.id, b\.name, b\.owner_id/, () => [{ id: 'b1', name: 'Q', owner_id: 1, link_access: 'private', copy_policy: 'all' }]);
    db.on(/^SELECT \* FROM users/, () => [{ id: 1, status: 'active', role: 'user' }]);
    db.on(/(sum|count)\(/, () => [{ n: 0, bytes: 0, size: 0 }]);
    db.on(/^INSERT INTO boards/, () => {
      text.now = 'neu';
      boards.forget('b1');
      return [];
    });
    db.on(/^INSERT INTO elements .* jsonb_array_elements/, (p) => {
      wrote.push(p[1]);
      return [];
    });
    db.on(/^INSERT INTO slide_notes/, (p) => {
      notes.push(p[2]);
      return [];
    });
    db.outside.length = 0;
    const made = await boards.duplicate('b1', { id: 1, role: 'user' });
    assert.ok(boards.validId(made) && wrote.length === 1 && wrote[0].includes('"neu"') && !wrote[0].includes('"alt"'), `Stand der Kopie: ${wrote}`);
    assert.deepStrictEqual([notes, db.outside, boards.cache.has('b1')], [[['f1']], [], false]);
  }
  // Import: Was nicht mitkommt, zählt die Antwort
  {
    const db = makeDb(0);
    let saved = [];
    world({ 'lib/db.js': db });
    db.on(/^INSERT INTO elements/, (p) => {
      saved = JSON.parse(p[1]);
      return [];
    });
    const skipped = { files: 0, attachments: 0, invalid: 0, tooLarge: 0 };
    const note = (id, extra) => ({ id, type: 'sticky', x: 0, y: 0, w: 200, h: 200, text: 'x', ...extra });
    await real('lib/boards.js').create({ name: 'Import', ownerId: 1, skipped, elements: [
      note('lang', { text: 'Zuviel'.repeat(20000) }), note('fern', { x: 5e9 }),
      { id: 'linie', type: 'connector', from: { id: 'n1' }, to: { id: 'lang' } },
      note('n1'), note('n1', { text: 'doppelt' }), note('mit leerzeichen'), null, { id: 'f1', type: 'file', x: 0, y: 0, w: 200, h: 80, name: 'a.pdf', fileId: 'AbCdEfGhIjKl' }, { id: 'f2', type: 'file', x: 0, y: 0, w: 200, h: 80, name: 'ohne.pdf' },
      { id: 'k1', type: 'comment', x: 0, y: 0, thread: [{ id: 'm1', name: 'Anna', text: '', at: 1, images: [{ id: 'AbCdEfGhIjKl', w: 1, h: 1 }] }] }, { id: 'k2', type: 'comment', x: 0, y: 0, thread: [{ id: 'm2', name: 'Anna', text: 'ja', at: 1, images: [{ id: 'AbCdEfGhIjKm', w: 1, h: 1 }, { id: 'AbCdEfGhIjKn', w: 1, h: 1 }] }] },
    ] });
    assert.deepStrictEqual(skipped, { files: 1, attachments: 3, invalid: 3, tooLarge: 2 });
    assert.ok(!JSON.stringify(saved).includes('Zuviel'), 'zu Großes kommt nicht mit, auch nicht gekürzt');
    assert.deepStrictEqual([saved.find((e) => e.id === 'linie').from.id, saved.find((e) => e.id === 'linie').to], ['n1', { x: 100, y: 100 }], 'eine Linie daran behält ein freies Ende');
    assert.ok(!JSON.stringify(saved).includes('AbCdEfGh'), 'nichts verweist auf Inhalte des Herkunfts-Boards');
    const config = real('lib/board-config.js'), layers = Array.from({ length: 32 }, (_, i) => ({ id: `l_${String(1000 + i)}`, name: `E${i}` }));
    assert.strictEqual(config.skipped({ layers, cardFields: [{ id: 'cf_abcd', name: 'F', type: 'select', options: Array.from({ length: 60 }, (_, i) => `o${i}`) }] }), 3);
    assert.strictEqual(config.skipped({}), 0);
  }
}

/* ---------------- Obergrenzen unter Sperre ---------------- */

async function limitCases() {
  const db = makeDb(2);
  world({ 'lib/db.js': db, 'lib/uploads.js': loose({ checkBuffer: async () => null, checkElements: async () => [] }), 'lib/settings.js': loose({ get: async () => ({ collab: { files: true, fileMaxMb: 1, storageMaxMb: 0, webhooks: true, guestCommentImages: true, recordings: true, recordingMaxMinutes: 5 } }) }), 'lib/net-guard.js': loose({ ...real('lib/net-guard.js') }) });
  const count = {};
  const table = (name, start) => {
    count[name] = start;
    db.on(new RegExp(`^SELECT count\\(\\*\\)(::int)? AS n.* FROM ${name}\\b`), () => [{ n: count[name], bytes: 0, own: 0, unsent: 0 }]);
    db.on(new RegExp(`^INSERT INTO ${name}\\b`), () => [{ id: ++count[name] }]);
  };
  table('board_files', 198);
  table('comment_images', 498);
  table('user_templates', 0);
  const user = { id: 1, role: 'user' };
  const race = async (n, work, name, max) => {
    const all = await Promise.allSettled(Array.from({ length: n }, work));
    const bad = all.filter((r) => r.status === 'rejected');
    assert.ok(count[name] === max && bad.length === n - 2 && bad.every((r) => r.reason.status === 400), `${name}: ${count[name]} von ${max}, ${bad.map((r) => r.reason.message)[0]}`);
  };
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  real('lib/boards.js').cache.set('b1', { id: 'b1', session: {}, anonFiles: new Set() }); // store fragt das Board, ob Beiträge ohne Namen entstehen
  await race(6, () => real('lib/files.js').store('b1', user, 'plan.pdf', Buffer.from('%PDF-1.7 x'), {}), 'board_files', 200);
  // Lange Namen verlieren beim Kürzen ihre Endung nicht
  count.board_files = 0;
  const long = await real('lib/files.js').store('b1', user, 'n'.repeat(240) + '.pdf', Buffer.from('%PDF-1.7 x'), {});
  assert.strictEqual(long.name, 'n'.repeat(196) + '.pdf');
  await race(6, () => real('lib/comment-images.js').store('b1', user, png, { w: 1, h: 1 }, {}), 'comment_images', 500);
  const templates = real('lib/templates.js'), source = fs.readFileSync(file('lib/templates.js'), 'utf8');
  const max = Number(/MAX_PER_OWNER = (\d+)/.exec(source)[1]);
  count.user_templates = max - 2;
  await race(6, () => templates.create(user, { name: 'V', elements: [{ id: 'n1', type: 'sticky', x: 0, y: 0, w: 200, h: 200, text: 'x' }] }), 'user_templates', max);
  // Höchstens so viele wie im Code: Die Zahl davor steht zwei darunter, sechs kommen zugleich
  const limit = (rel, name) => Number(new RegExp(`${name} = (\\d+)`).exec(fs.readFileSync(file(rel), 'utf8'))[1]);
  const some = { board_recordings: limit('lib/recordings.js', 'MAX_PER_BOARD'), webhooks: limit('lib/webhooks.js', 'MAX_PER_OWNER'), shape_packs: limit('lib/routes/shape-packs.js', 'MAX_PACKS') };
  for (const [name, most] of Object.entries(some)) table(name, most - 2);
  await race(6, () => real('lib/recordings.js').create('b1', { id: 1, role: 'user', username: 'anna' }, { durationMs: 2000, track: [{ t: 0, k: 'c', x: 1, y: 1 }] }, {}), 'board_recordings', some.board_recordings);
  db.on(/^SELECT nextval/, () => [{ id: 7 }]);
  await race(6, () => real('lib/webhooks.js').create({ userId: 1 }, { url: 'https://9.9.9.9/x', events: ['mention'] }, 1), 'webhooks', some.webhooks);
  stub('lib/auth.js', loose({ requireAdmin: async () => ({ id: 1, role: 'admin' }), rateLimit() {} }));
  stub('lib/audit.js', loose({ log() {} }));
  const pack = routesOf('lib/routes/shape-packs.js').get('POST /api/admin/shape-packs');
  await race(6, () => request(pack, { body: { name: 'Paket' } }).then((r) => (r.status === 201 ? r : Promise.reject(r.err))), 'shape_packs', some.shape_packs);
  // Zuletzt verwendet, zwei Fenster zugleich
  let recent = [];
  db.on(/^SELECT recent_templates FROM users WHERE id = \$1( FOR NO KEY UPDATE)?$/, async (p, v, text) => {
    if (/FOR/.test(text)) await v.lock('u1');
    return [{ recent_templates: recent }];
  });
  db.on(/^UPDATE users SET recent_templates/, (p) => {
    recent = JSON.parse(p[1]);
    return [];
  });
  await Promise.all([templates.markUsed(user, 'retro'), templates.markUsed(user, 'kanban')]);
  assert.deepStrictEqual([...recent].sort(), ['kanban', 'retro']);
}

/* ---------------- Webhooks: Sprache ---------------- */

async function webhookCases() {
  const https = require('https'), { request: ask } = https, db = makeDb(0), sent = [], noted = [];
  let status = 200;
  world({ ...near(), 'lib/db.js': db, 'lib/settings.js': loose({ get: async () => ({ collab: { webhooks: true } }) }) });
  https.request = (o, fn) => {
    const req = Object.assign(new (require('events'))(), { destroy() {}, end: (d) => {
      sent.push(JSON.parse(d));
      setImmediate(fn, Object.assign(new (require('events'))(), { statusCode: status }));
    } });
    return req;
  };
  try {
    const hooks = real('lib/webhooks.js'), i18n = real('lib/i18n.js'), { settle } = real('lib/outbox.js'), { tr } = i18n;
    const hook = (id, locale) => ({ id, user_id: 1, url: 'https://9.9.9.9/x', format: 'generic', events: ['mention'], failures: 0, created_at: new Date(), locale, last_status: 'Verbindung fehlgeschlagen' });
    let locale = 'de';
    db.on(/^SELECT l\.\*, \(SELECT s\.locale/, () => [hook(1, locale)]);
    db.on(/^SELECT \* FROM webhooks/, () => [hook(1)]);
    db.on(/^UPDATE webhooks SET last_at/, (p) => void noted.push(p[1]));
    const say = () => ({ title: tr('Einladung in ein Team'), text: 'Papierkorb', url: 'https://board.example/', linkText: tr('Öffnen') });
    // Es zählt die Sprache der empfangenden Person, nicht die der handelnden, und Texte von Personen bleiben, wie sie sind
    for (const l of ['de', 'en']) {
      locale = l;
      i18n.run('fr', () => hooks.forUser(1, 'mention', say));
      await settle(2000);
    }
    assert.deepStrictEqual(sent.map((m) => [m.title, m.text]), [['Einladung in ein Team', 'Papierkorb'], [i18n.run('en', () => tr('Einladung in ein Team')), 'Papierkorb']]);
    assert.notStrictEqual(sent[1].title, sent[0].title);
    // Gespeichert wird deutsch, gezeigt in der Sprache der Person, auch der Grund einer gescheiterten Testnachricht
    status = 500;
    i18n.run('en', () => hooks.forUser(1, 'mention', say));
    await settle(2000);
    assert.strictEqual(noted.at(-1), 'Antwort 500');
    const shown = await i18n.run('en', () => hooks.list({ userId: 1 }));
    assert.strictEqual(shown[0].lastStatus, i18n.run('en', () => tr('Verbindung fehlgeschlagen')));
    assert.notStrictEqual(shown[0].lastStatus, 'Verbindung fehlgeschlagen');
    sent.length = 0;
    const err = await i18n.run('en', () => hooks.test({ userId: 1 }, '1', null, 1)).then(() => null, (e) => e);
    assert.ok(err.status === 422 && !/Antwort/.test(err.message), err.message);
    assert.ok(!/Testnachricht/.test(sent[0].text), sent[0].text);
  } finally {
    https.request = ask;
  }
}

/* ---------------- Gast tritt bei, während sich zwei Vorgänge gegenseitig blockieren ---------------- */

async function guestCases() {
  const db = makeDb(0), sessions = [];
  let clash = 2, tries = 0, stands = true;
  world({ 'lib/db.js': db, 'lib/settings.js': loose({ get: async () => ({ collab: { guestLinks: true } }) }), 'lib/boards.js': loose(), 'lib/link-passwords.js': loose(),
    'lib/auth.js': loose({ sha256: (x) => x, randomColor: () => '#123456', invalidateUser() {}, createSession: async (res, req, id) => sessions.push(id) }) });
  db.on(/^SELECT gl\.\*/, () => [{ id: 5, board_id: 'b1', role: 'viewer', expires_at: new Date(Date.now() + 1e6) }]);
  db.on(/^SELECT 1 FROM guest_links/, () => [{}]);
  db.on(/^SELECT template_link_owner/, () => [{ ok: stands }]);
  db.on(/^SELECT count\(\*\) AS n FROM users/, () => [{ n: 0 }]);
  db.on(/^INSERT INTO users/, () => {
    tries++;
    if (clash-- > 0) throw Object.assign(new Error('deadlock detected'), { code: '40P01' });
    return [{ id: 9 }];
  });
  const join = () => real('lib/guests.js').join('x'.repeat(32), 'Gast', null, {}, {});
  assert.deepStrictEqual([(await join()).boardId, tries, sessions], ['b1', 3, [9]], 'nach einer Verklemmung noch einmal, mit einer Sitzung');
  stands = false;
  await assert.rejects(join(), { status: 410 }, 'Konto hinter dem Link währenddessen gesperrt');
  stands = true;
  tries = 3;
  await assert.rejects(real('lib/guests.js').join('x'.repeat(32), '\u200b\u3164\u202e', null, {}, {}), { status: 400 }, 'unsichtbarer Name');
  clash = 9;
  await assert.rejects(join(), (e) => e.code === '40P01');
  assert.strictEqual(tries, 6, 'aber nicht endlos');
  // „Beiträge“ abgeschaltet: Die Links sind gesperrt, aber das Abmelden scheitert. Erneutes Speichern holt es nach, auch wenn kein Link mehr zu sperren ist
  const links = [{ id: 5 }], kicked = [];
  let down = true;
  db.on(/^UPDATE guest_links SET revoked_at/, () => links.splice(0));
  db.on(/^DELETE FROM users WHERE role = 'guest'/, () => {
    if (down) throw new Error('Datenbank kurz weg');
    return [{ id: 9 }];
  });
  real('lib/boards.js').kickSessions = (fn) => kicked.push(fn({ uid: '9' }));
  await assert.rejects(real('lib/guests.js').revokeContributors());
  down = false;
  await real('lib/guests.js').revokeContributors();
  assert.deepStrictEqual([links.length, kicked], [0, [true]], 'Gäste gesperrter Links bleiben verbunden');
}

/* ---------------- Übernahme alter Boards beim Start ---------------- */

async function legacyCases() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-alt-')), db = makeDb(0), stored = new Map(), made = [];
  let refuse = 'b-zwei';
  world({ 'lib/db.js': db, 'lib/settings.js': loose(), 'lib/virusscan.js': loose({ configured: () => false }), 'lib/uploads.js': loose() });
  db.on(/^SELECT 1 FROM settings WHERE key = 'legacy_import'/, () => (stored.has('done') ? [{}] : []));
  db.on(/^SELECT value FROM settings WHERE key = 'legacy_import_partial'/, () => (stored.has('ids') ? [{ value: { ids: [...stored.get('ids')] } }] : []));
  db.on(/^SELECT id FROM users/, () => [{ id: 1 }]);
  db.on(/^INSERT INTO boards/, (p) => {
    if (p[0] === refuse) throw new Error('Datenbank kurz weg');
    made.push(p[0]);
    return [{ id: p[0] }];
  });
  db.on(/^INSERT INTO settings .*legacy_import_partial/, (p) => {
    stored.set('ids', [...(stored.get('ids') || []), p[0]]);
    return [];
  });
  db.on(/^INSERT INTO settings .*'legacy_import'/, () => {
    stored.set('done', true);
    return [];
  });
  db.on(/^DELETE FROM settings WHERE key = 'legacy_import_partial'/, () => {
    stored.delete('ids');
    return [];
  });
  try {
    fs.mkdirSync(path.join(dir, 'boards'));
    for (const id of ['b-eins', 'b-zwei', 'b-drei']) fs.writeFileSync(path.join(dir, 'boards', `${id}.json`), JSON.stringify({ id, name: id, elements: {} }));
    const run = () => real('lib/setup.js').importLegacy(dir);
    await run();
    assert.deepStrictEqual([[...made].sort(), stored.has('done')], [['b-drei', 'b-eins'], false], 'eines scheitert, die übrigen kommen, erledigt ist es nicht');
    refuse = null;
    made.length = 0;
    await run();
    assert.deepStrictEqual([made, stored.has('done'), stored.has('ids')], [['b-zwei'], true, false], 'der nächste Start holt nur das fehlende');
    await run();
    assert.deepStrictEqual(made, ['b-zwei'], 'danach nie wieder');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/* ---------------- Wiederholungen über die API ---------------- */

async function replayCases() {
  const db = makeDb(1), kept = new Map();
  world({ 'lib/db.js': db });
  db.on(/^INSERT INTO api_replays/, (p) => {
    const k = `${p[0]}:${p[1]}`;
    if (kept.has(k)) return [];
    kept.set(k, { ref: p[3], print: p[2], done: false });
    return [{ ref: p[3] }];
  });
  db.on(/^SELECT ref, print, done FROM api_replays/, (p) => [kept.get(`${p[0]}:${p[1]}`)].filter(Boolean));
  db.on(/^UPDATE api_replays SET done = true/, (p) => {
    kept.get(`${p[0]}:${p[1]}`).done = true;
    return [];
  });
  const { claim } = real('lib/api-replays.js'), req = (key) => ({ headers: key === undefined ? {} : { 'idempotency-key': key } });
  assert.strictEqual(await claim(req(), '1', 'board', {}, 'a'), null, 'ohne Schlüssel wie bisher');
  for (const bad of ['', 'x'.repeat(256), 'mit leer', 'ä', 'a, b']) await assert.rejects(claim(req(bad), '1', 'board', {}, 'a'), (e) => e.status === 400 && e.code === 'invalid_idempotency_key', bad);
  const two = await Promise.all([claim(req('k'), '1', 'board', { name: 'A' }, 'eins'), claim(req('k'), '1', 'board', { name: 'A' }, 'zwei')]);
  assert.strictEqual(two[0].ref, two[1].ref, 'zwei Versuche zugleich treffen dieselbe Kennung');
  assert.deepStrictEqual(two.map((r) => r.again).sort(), [false, true]);
  await two[0].finish();
  const third = await claim(req('k'), '1', 'board', { name: 'A' }, 'drei');
  assert.ok(third.again && third.done && third.ref === two[0].ref);
  for (const [what, body] of [['board', { name: 'B' }], ['element:b1', { name: 'A' }]]) await assert.rejects(claim(req('k'), '1', what, body, 'x'), (e) => e.status === 422 && e.code === 'idempotency_key_reused');
  assert.strictEqual((await claim(req('k'), '2', 'board', { name: 'B' }, 'fremd')).ref, 'fremd', 'der Schlüssel eines anderen Tokens zählt nicht');
  assert.ok(![...kept.keys(), ...[...kept.values()].map((r) => r.print)].some((x) => /name|\bk\b/.test(x)), 'gespeichert werden weder Schlüssel noch Inhalte');
}

// Aufrufe im Browser bekommen bei Fehlern eine Seite, Schnittstellen weiter JSON
function pageCases() {
  world({});
  const i18n = real('lib/i18n.js'), small = real('lib/small-page.js');
  const req = (url, accept = 'text/html,*/*', method = 'GET') => ({ url, method, headers: { accept } });
  assert.deepStrictEqual([req('/'), req('/board/abc'), req('/', undefined, 'HEAD')].map(small.wanted), [true, true, true]);
  assert.deepStrictEqual([req('/api/boards'), req('/scim/v2/Users'), req('/healthz'), req('/', '*/*'), req('/', undefined, 'POST'), { url: '/', method: 'GET', headers: {} }].map(small.wanted), Array(6).fill(false));
  const html = i18n.run('fr', () => small.page({ text: '<b>', label: i18n.tr('Anmelden'), href: '/login?a=1&b="2"', forward: true }));
  assert.ok(html.includes('<html lang="fr">') && html.includes('&lt;b&gt;') && html.includes('content="0;url=/login?a=1&amp;b=&quot;2&quot;"') && html.includes('>Se connecter</a>'), html);
  assert.ok(html.includes('<meta name="color-scheme" content="light dark">'), 'folgt dem System');
  // Fehlerseite: Kein Ziel darin darf den Teil hinter # verlieren, dort steht die Kennung einer Einladung
  let sent = '';
  i18n.run('de', () => small.sendError({ writeHead() {}, end: (x) => (sent = x) }, 503, 'Neustart'));
  const from = 'http://localhost/join#kennung', targets = [...sent.matchAll(/(?:href="|url=)([^"]*)/g)].map((m) => new URL(m[1], from).href);
  assert.ok(sent.includes('Neustart') && sent.includes('Lade die Seite neu') && targets.every((t) => t === from), sent);
  for (const word of ['constructor', 'toString', '__proto__']) assert.strictEqual(i18n.tr(word, 'en'), word, 'kein Eintrag im Wörterbuch');
}

/* ---------------- Öffentliche API: Fehler des Servers ---------------- */

async function apiCases() {
  let thrown;
  world({ ...near(), 'lib/db.js': loose({ isBadValue: () => false, isConflict: () => false }), 'lib/settings.js': loose({ get: async () => SETTINGS }), 'lib/api-tokens.js': loose({ authenticate: async () => { throw thrown; } }) });
  const { HttpError } = real('lib/http.js'), { run } = real('lib/i18n.js'), told = 'Board wird gerade wiederhergestellt.';
  const ask = async (e) => {
    thrown = e;
    const r = await run('de', () => request((req, res) => real('lib/routes/api-v1.js').handle(req, res, new URL('http://localhost/api/v1/boards')), { method: 'GET', headers: { authorization: 'Bearer x' } }));
    return [r.status, r.body.error.code, r.body.error.message];
  };
  assert.deepStrictEqual(await ask(new HttpError(503, told)), [503, 'internal', told], 'der Grund, der Code bleibt');
  assert.deepStrictEqual(await ask(new HttpError(503, told, 'restarting')), [503, 'restarting', told], 'Neustart im zugesagten Format');
  for (const e of [new TypeError('x of undefined'), Object.assign(new Error('10.0.0.7:5432'), { status: 503 })]) assert.deepStrictEqual((await ask(e)).slice(1), ['internal', 'Interner Serverfehler']);
}

// Tage, Namen und Zahlen: Frist einer Prüfung, Feed, Kennwort-Hinweis, Sortierung, Arbeitsspeicher des Containers
async function figureCases() {
  world({ ...near(), 'lib/db.js': loose() });
  const { lastToday } = real('lib/reviews.js'), over = (due, at) => due < lastToday(Date.parse(at));
  // Frist 25.12.: in New York um 19:30 Uhr und in Los Angeles kurz vor Mitternacht läuft sie noch, überall vorbei ist sie um 12 Uhr UTC
  assert.deepStrictEqual(['2026-12-26T00:30:00Z', '2026-12-26T07:59:00Z', '2026-12-26T11:59:00Z', '2026-12-26T12:00:00Z'].map((t) => over('2026-12-25', t)), [false, false, false, true]);

  const { dayIn } = real('lib/feed.js'), at = '2026-12-25T23:30:00Z';
  assert.deepStrictEqual(['Europe/Berlin', 'America/New_York', 'UTC', '', null, 'Mond/Krater', 'x'.repeat(5000)].map((z) => dayIn(z)(at)), ['2026-12-26', ...Array(6).fill('2026-12-25')]);

  // Kennwort: So oft kommt es vor, nicht in so vielen Datenlecks
  const { checkPassword } = real('lib/password.js'), { run, tr } = real('lib/i18n.js'), pw = 'Zwölf-Laternen-am-Hafen', web = globalThis.fetch;
  const hash = crypto.createHash('sha1').update(pw).digest('hex').toUpperCase().slice(5);
  const told = async (n, lang) => {
    globalThis.fetch = async () => ({ ok: true, text: async () => `${hash}:${n}\r\n` });
    return run(lang, () => checkPassword(pw, { hibp: true }).then(() => null, (e) => tr(e.message)));
  };
  try {
    assert.ok((await told(1234, 'de')).includes('ist 1.234-mal in') && (await told(1234, 'en')).includes('1,234 times') && (await told(1, 'en')).includes('once'));
    assert.strictEqual(await told(0, 'de'), null);
  } finally {
    globalThis.fetch = web;
  }

  // Ohne ICU-Regeln bleibt die bisherige Reihenfolge, statt dass jede Liste scheitert
  const { detect, byName, compareNames } = real('lib/collate.js');
  assert.strictEqual(byName('t.name'), 'lower(t.name)');
  await detect(async () => ({ rows: [{ ok: true }] }));
  assert.strictEqual(byName('t.name'), 'lower(t.name) COLLATE "und-x-icu"');
  await detect(async () => { throw Object.assign(new Error('collation does not exist'), { code: '42704' }); });
  assert.strictEqual(byName('t.name'), 'lower(t.name)');
  // Eine Störung beim Start ist kein Nein: Es wird erneut gefragt
  let asked = 0;
  await detect(async () => {
    if (++asked === 1) throw Object.assign(new Error('timeout'), { code: '57014' });
    return { rows: [{ ok: true }] };
  }, 5);
  assert.strictEqual(byName('t.name'), 'lower(t.name)');
  for (let i = 0; i < 200 && asked < 2; i++) await new Promise((done) => setTimeout(done, 10));
  assert.strictEqual(byName('t.name'), 'lower(t.name) COLLATE "und-x-icu"');
  await detect(async () => { throw Object.assign(new Error('collation does not exist'), { code: '42704' }); });
  assert.deepStrictEqual(real('lib/i18n.js').run('de', () => ['Zoo', 'Ärzte', 'Amt'].sort(compareNames)), ['Amt', 'Ärzte', 'Zoo']);

  // Verborgenes verdrängt nichts Sichtbares: weiterlesen, bis genug da ist, aber nicht mehr als nötig und nicht endlos
  const { takeVisible, PASSES } = real('lib/take-visible.js');
  let passes = 0;
  const visible = (from) => async (part) => { passes++; return part.filter((n) => n >= from); };
  const all = Array.from({ length: 500 }, (_, i) => i);
  assert.deepStrictEqual(await takeVisible(all, 10, visible(35)), [35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49]);
  assert.strictEqual(passes, 5);
  passes = 0;
  assert.deepStrictEqual([(await takeVisible(all, 10, visible(0))).length, passes], [10, 1]);
  passes = 0;
  assert.deepStrictEqual([await takeVisible(all, 10, visible(500)), passes], [[], PASSES]);
  assert.deepStrictEqual(await takeVisible([1, 2, 3], 10, visible(2)), [2, 3]);
  assert.deepStrictEqual(await takeVisible([], 10, visible(0)), []);

  const read = fs.readFileSync;
  const used = (files) => {
    fs.readFileSync = (f, ...a) => {
      if (!String(f).startsWith('/sys/fs/cgroup/')) return read(f, ...a);
      if (files[String(f).slice(15)] === undefined) throw new Error('ENOENT');
      return files[String(f).slice(15)];
    };
    try {
      const m = real('lib/metrics.js').snapshot().memory;
      return [m.containerLimit, m.containerUsed];
    } finally {
      fs.readFileSync = read;
    }
  };
  const stat = 'anon 30\nfile 400\nactive_file 20\ninactive_file 380\n';
  assert.deepStrictEqual(used({ 'memory.max': '512\n', 'memory.current': '452\n', 'memory.stat': stat }), [512, 72]);
  assert.deepStrictEqual(used({ 'memory.max': '512', 'memory.current': '452' }), [512, 452], 'ohne Aufschlüsselung wie bisher');
  assert.deepStrictEqual(used({ 'memory/memory.limit_in_bytes': '512', 'memory/memory.usage_in_bytes': '452', 'memory/memory.stat': stat + 'total_inactive_file 400\n' }), [512, 52]);
}

(async () => {
  for (const [name, run] of Object.entries({ figureCases, backups, signIn, linkCases, directoryCases, providerCases, identityCases, provisioning, settingsCases, boardCases, limitCases, webhookCases, guestCases, legacyCases, replayCases, pageCases, apiCases })) {
    if (process.argv[2] && process.argv[2] !== name) continue; // einzeln: node scripts/data-cases.js signIn
    await (async () => run())().catch((e) => {
      e.message = `${name}: ${e.message}`;
      throw e;
    });
  }
  console.log('Daten und gleichzeitiges Schreiben: bestanden');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
