'use strict';
// Zugangsdaten in der Datenbank: verschlüsseln, Schlüssel wechseln, verlieren. Läuft in scripts/test-access.js gegen dessen Datenbank, nachdem der
// Server beendet ist. Jeder Schlüssel bekommt frisch geladene Module, wie nach einem Neustart.
const assert = require('assert');
const path = require('path');

const FRESH = ['secret-box', 'credentials', 'settings', 'mail', 'ldap', 'oidc', 'trackers', 'webhooks', 'cloud-files', 'ai-provider'].map((n) => path.join(__dirname, '..', 'lib', n + '.js'));
const K1 = 'erster-schluessel-0123456789-0123456789', K2 = 'zweiter-schluessel-0123456789-0123456789';
const MARK = 'MARKE-GEHEIM-3d7e';

function start(key, old = '') {
  for (const f of FRESH) delete require.cache[f];
  process.env.CREDENTIALS_KEY = key;
  process.env.CREDENTIALS_KEY_OLD = old;
  const m = Object.fromEntries(['secret-box', 'credentials', 'settings', 'mail', 'ldap', 'oidc', 'trackers', 'webhooks', 'ai-provider'].map((n) => [n, require('../lib/' + n)]));
  assert.ok(!('CREDENTIALS_KEY' in process.env) && !('CREDENTIALS_KEY_OLD' in process.env), 'Unterprozesse erbten den Schlüssel');
  return m;
}

module.exports = async function credentialCases() {
  const db = require('../lib/db');
  const one = async (sql, args) => (await db.query(sql, args)).rows[0];
  const dump = async () => JSON.stringify((await db.query(`SELECT value::text AS v FROM settings UNION ALL SELECT secret FROM tracker_connections UNION ALL SELECT url FROM webhooks`)).rows);
  await db.query('DELETE FROM webhooks');
  await db.query('DELETE FROM tracker_connections');
  await db.query('DELETE FROM cloud_accounts');
  await db.query(`DELETE FROM settings WHERE key IN ('smtp', 'ldap', 'oidc', 'images', 'ai')`);
  const uid = (await one(`SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1`)).id;

  // Ohne Schlüssel wie bisher
  let m = start('');
  await m.settings.update('smtp', { host: 'mail.example.org', from: 'x@example.org', user: 'x', pass: 'v1.' + MARK }); // sieht verschlüsselt aus, ist es aber nicht
  await m.settings.update('ldap', { bindDn: 'cn=dienst', bindPassword: MARK, url: 'ldap://127.0.0.1:9' });
  await m.settings.update('oidc', { clientSecret: MARK });
  await m.settings.update('images', { pixabayKey: MARK });
  await m.settings.update('ai', { aiKey: MARK });
  const tid = await m.trackers.createConnection({ id: uid }, { kind: 'jira', name: 'Probe', baseUrl: 'http://127.0.0.1:9', username: 'x', secret: MARK });
  const hook = async (box, url) => {
    const { id } = await one(`SELECT nextval(pg_get_serial_sequence('webhooks', 'id')) AS id`), p = box.packWebhook({ id, url });
    await db.query('INSERT INTO webhooks (id, user_id, url, sealed) VALUES ($1, $2, $3, $4)', [id, uid, p.text, p.sealed]);
    return id;
  };
  const hid = await hook(m.credentials, 'https://chat.example.org/' + MARK);
  const row = { tracker: () => one('SELECT * FROM tracker_connections WHERE id = $1', [tid]), webhook: (id = hid) => one('SELECT * FROM webhooks WHERE id = $1', [id]) };
  assert.strictEqual((await m.credentials.protect()).sealed, 0);
  let s = await m.credentials.status();
  assert.deepStrictEqual([s.key, s.plain, s.lost], ['missing', 7, {}]);
  assert.strictEqual((await m.settings.get()).smtp.pass, 'v1.' + MARK);
  assert.strictEqual(m.credentials.webhookUrl(await row.webhook()), 'https://chat.example.org/' + MARK);

  const intact = async (what) => {
    const all = await m.settings.get();
    assert.deepStrictEqual([all.smtp.pass, all.ldap.bindPassword, all.oidc.clientSecret, all.images.pixabayKey, all.ai.aiKey, all.smtp.lost], ['v1.' + MARK, MARK, MARK, MARK, MARK, undefined], what);
    assert.strictEqual(m.credentials.trackerSecret(await row.tracker()), MARK, what);
    assert.strictEqual(m.credentials.webhookUrl(await row.webhook()), 'https://chat.example.org/' + MARK, what);
    assert.ok(!(await dump()).includes(MARK), what + ': Klartext in der Datenbank');
  };

  // Mit Schlüssel: zwei Server starten zugleich, danach ist nichts mehr zu tun
  m = start(K1);
  await Promise.all([m.credentials.protect(), m.credentials.protect()]);
  assert.strictEqual((await m.credentials.protect()).sealed, 0, 'wiederholter Start verschlüsselt noch einmal');
  await intact('nach dem Verschlüsseln');
  // Neue Werte sofort; andere Felder ändern rührt das Geheimnis nicht an; Geheimnisse gehen nie an die Oberfläche
  await m.settings.update('smtp', { from: 'neu@example.org' });
  await assert.rejects(m.settings.update('smtp', { host: 'neu.example.org' }), /Kennwort neu/);
  await m.settings.update('oidc', { clientSecret: MARK });
  // Gespeichertes gilt nur für die Stelle, für die es eingetragen wurde. Bis dahin war beim Anmeldedienst keine eingetragen.
  await m.settings.update('oidc', { issuer: 'https://sso.example.org' });
  for (const [section, patch, why] of [['oidc', { issuer: 'https://neu.example.org' }, /Client-Geheimnis neu/], ['oidc', { clientId: 'neu' }, /Client-Geheimnis neu/],
    ['ldap', { url: 'ldap://127.0.0.1:10' }, /Kennwort neu/], ['ldap', { bindDn: 'cn=neu' }, /Kennwort neu/], ['ldap', { rejectUnauthorized: false }, /Kennwort neu/]]) {
    await assert.rejects(m.settings.update(section, patch), why, JSON.stringify(patch));
  }
  await m.settings.update('ldap', { baseDn: 'dc=example', url: 'ldap://127.0.0.1:9' });
  await intact('nach dem Ändern');
  // Ohne Adresse entfällt es, statt später an die nächste zu gehen
  await m.settings.update('oidc', { issuer: '' });
  await m.settings.update('oidc', { issuer: 'https://neu.example.org' });
  assert.strictEqual((await m.settings.get()).oidc.clientSecret, '', 'Geheimnis überlebt das Leeren der Adresse');
  await m.settings.update('oidc', { issuer: '', clientSecret: MARK });
  assert.ok(!JSON.stringify(await m.settings.forAdmin()).includes(MARK), 'Geheimnis an die Oberfläche');
  // An eine andere Stelle kopiert, lässt es sich nicht öffnen
  const other = await hook(m.credentials, 'https://andere.example.org/');
  await db.query('UPDATE webhooks SET url = (SELECT url FROM webhooks WHERE id = $1) WHERE id = $2', [hid, other]);
  assert.strictEqual(m.credentials.webhookUrl(await row.webhook(other)), null, 'Verschlüsseltes an anderer Stelle lesbar');
  await db.query('DELETE FROM webhooks WHERE id = $1', [other]);
  await db.query(`UPDATE tracker_connections SET base_url = 'http://fremd.example.org'`);
  assert.strictEqual(m.credentials.trackerSecret(await row.tracker()), null, 'Token gilt auch für eine andere Adresse');
  await db.query(`UPDATE tracker_connections SET base_url = 'http://127.0.0.1:9'`);

  // Schlüssel verloren, zu kurz oder ein anderer: alles meldet sich, nichts ändert sich
  for (const key of ['', 'kurz', K2]) {
    const before = await dump();
    m = start(key);
    s = await m.credentials.protect();
    assert.deepStrictEqual([s.sealed, s.plain, s.lost], [0, 0, { ai: 1, images: 1, ldap: 1, oidc: 1, smtp: 1, tracker: 1, webhook: 1 }], `Schlüssel „${key}“`);
    const all = await m.settings.get();
    assert.strictEqual(all.smtp.pass, '');
    const forAdmin = await m.settings.forAdmin();
    assert.ok(['smtp', 'ldap', 'oidc', 'images', 'ai'].every((k) => forAdmin[k].lost === true), 'Administration erfährt nichts');
    await assert.rejects(m.mail.send('x@example.org', 'a', 'b', []), /neu ein/);
    await assert.rejects(m.ldap.authenticate(all.ldap, 'person', 'kennwort'), /neu ein/, 'LDAP bindet ohne Kennwort weiter');
    await assert.rejects(m.oidc.start(all.oidc, 'http://x/', '/'), /neu ein/);
    assert.strictEqual((await m.trackers.testConnection(tid)).ok, false);
    assert.strictEqual((await m.trackers.connections())[0].lost, true);
    assert.deepStrictEqual((await m.webhooks.list({ userId: uid })).map((w) => [w.lost, w.host]), [[true, '']]);
    assert.strictEqual(await dump(), before, 'Verschlüsseltes verändert');
    // Andere Felder speichern: Das Unlesbare bleibt, wie es ist
    await m.settings.update('ldap', { baseDn: 'dc=' + (key || 'leer') });
    await m.settings.update('images', { search: false });
    await m.settings.update('ai', { hourPerson: 5 });
    await assert.rejects(m['ai-provider'].ask(all.ai, { system: 'x', user: 'x' }), /neu ein/, 'KI-Dienst ohne Schlüssel gefragt');
  }
  m = start(K1);
  await intact('wieder mit dem richtigen Schlüssel');

  // Wechsel: bisheriger Schlüssel daneben, danach genügt der neue. Konten bei Nextcloud und WebDAV gehen mit.
  const cloud = await one(`INSERT INTO cloud_servers (kind, name, base_url) VALUES ('webdav', 'Probe', 'https://wechsel.example.org/') RETURNING id, base_url`), bind = m.credentials.bindCloud(uid, cloud);
  await db.query('INSERT INTO cloud_accounts (user_id, server_id, secret) VALUES ($1, $2, $3)', [uid, cloud.id, m['secret-box'].seal({ password: MARK }, bind)]);
  m = start(K2, K1);
  await intact('während des Wechsels');
  assert.strictEqual((await m.credentials.protect()).sealed, 8, 'Wechsel verschlüsselt nicht neu');
  m = start(K2);
  await intact('nach dem Wechsel');
  assert.deepStrictEqual(m['secret-box'].open((await one('SELECT secret FROM cloud_accounts WHERE server_id = $1', [cloud.id])).secret, bind), { password: MARK });
  await db.query('DELETE FROM cloud_servers WHERE id = $1', [cloud.id]);

  // Verlorenes neu eintragen
  m = start(K1);
  await m.settings.update('smtp', { pass: 'neu-' + MARK });
  assert.deepStrictEqual([(await m.settings.get()).smtp.pass, (await m.settings.get()).smtp.lost], ['neu-' + MARK, undefined]);
  assert.ok(!(await dump()).includes(MARK));
};
