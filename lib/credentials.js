'use strict';
// Zugangsdaten zu anderen Diensten: wo sie liegen und wie sie gelesen werden. Mit CREDENTIALS_KEY stehen sie verschlüsselt in der Datenbank
// (lib/secret-box.js), ohne ihn wie früher im Klartext. Neue Geheimnisse gehören hierher.
//
// Verschlüsseltes ist als solches gekennzeichnet, nie nur am Inhalt erkennbar: Ein Kennwort dürfte auch mit „v1.“ beginnen.
//   settings:             { "sealed": "v1.…" } statt Text
//   tracker_connections:  Spalte sealed zu secret
//   webhooks:             Spalte sealed zu url (die Adresse ist das Geheimnis)
//   cloud_accounts, cloud_revokes: immer verschlüsselt, siehe lib/cloud-files.js; hier nur für den Wechsel des Schlüssels
//
// Lässt sich etwas nicht öffnen, bleibt es unverändert liegen: Mit dem richtigen Schlüssel geht es wieder. Bis dahin meldet jede Funktion, dass die
// Zugangsdaten neu einzutragen sind. Nie mit einem leeren Kennwort weitermachen: Ein LDAP-Bind ohne Kennwort gälte als anonym gelungen.
//
// Bewusst nicht dabei: users.totp_secret (ein verlorener Schlüssel sperrte alle mit zweitem Faktor aus) und server_secrets (daraus entstehen
// Kennungen von Beiträgen, ohne sie ließe sich kein Board öffnen; Zugang zu einem anderen Dienst geben sie nicht).
const db = require('./db');
const box = require('./secret-box');
const log = require('./log').child('credentials');

const SETTINGS = { smtp: ['pass'], ldap: ['bindPassword'], oidc: ['clientSecret'], images: ['pixabayKey'], ai: ['aiKey'] };
const bindSetting = (section, name) => `settings:${section}:${name}`;
const bindTracker = (row) => `tracker:${row.id}:${row.base_url}`;
const bindWebhook = (row) => `webhook:${row.id}`;
const bindCloud = (userId, server) => `cloud:${userId}:${server.id}:${server.base_url}`;
const bindRevoke = (row) => `cloud-revoke:${row.base_url}`;

/* ---------------- Einstellungen ---------------- */

const isSealed = (v) => !!v && typeof v === 'object' && typeof v.sealed === 'string';
const packSetting = (section, name, text) => (text && box.ready() ? { sealed: box.seal(text, bindSetting(section, name)) } : text);
/** Text oder null (nicht zu öffnen) */
const openSetting = (section, name, stored) => (isSealed(stored) ? box.open(stored.sealed, bindSetting(section, name)) : String(stored ?? ''));

const LOST = 'Die gespeicherten Zugangsdaten sind nicht mehr lesbar, weil der Schlüssel des Servers (CREDENTIALS_KEY) fehlt oder ein anderer ist. Trage sie in der Administration neu ein.';
/** Vor jeder Verwendung eines Geheimnisses aus den Einstellungen; cfg ist der Bereich, wie ihn lib/settings.js liefert */
function assertReadable(cfg, name) {
  if (cfg.lost?.includes(name)) throw new Error(LOST);
}

/* ---------------- Zeilen: Ticketsysteme und Webhooks ---------------- */

const packRow = (text, bind) => (box.ready() ? { text: box.seal(text, bind), sealed: true } : { text, sealed: false });
const packTracker = (row) => packRow(row.secret, bindTracker(row));
const packWebhook = (row) => packRow(row.url, bindWebhook(row));
const trackerSecret = (row) => (row.sealed ? box.open(row.secret, bindTracker(row)) : row.secret);
const webhookUrl = (row) => (row.sealed ? box.open(row.url, bindWebhook(row)) : row.url);

/* ---------------- Beim Start ---------------- */

// plain: noch im Klartext, stale: mit dem bisherigen Schlüssel verschlüsselt, lost: nicht zu öffnen, ok: fertig
function judge(sealed, text, bind) {
  if (!sealed) return { state: 'plain', value: text };
  const r = box.read(text, bind);
  return r ? { state: r.old ? 'stale' : 'ok', value: r.value } : { state: 'lost' };
}

const TABLES = [
  { name: 'tracker', load: 'SELECT id, base_url, secret AS text, sealed FROM tracker_connections', bind: bindTracker,
    save: (r, text) => ['UPDATE tracker_connections SET secret = $1, sealed = true WHERE id = $2 AND secret = $3 AND sealed = $4', [text, r.id, r.text, r.sealed]] },
  { name: 'webhook', load: 'SELECT id, url AS text, sealed FROM webhooks', bind: bindWebhook,
    save: (r, text) => ['UPDATE webhooks SET url = $1, sealed = true WHERE id = $2 AND url = $3 AND sealed = $4', [text, r.id, r.text, r.sealed]] },
  { name: 'cloud', load: 'SELECT a.user_id, s.id, s.base_url, a.secret AS text, true AS sealed FROM cloud_accounts a JOIN cloud_servers s ON s.id = a.server_id', bind: (r) => bindCloud(r.user_id, r),
    save: (r, text) => ['UPDATE cloud_accounts SET secret = $1 WHERE user_id = $2 AND server_id = $3 AND secret = $4', [text, r.user_id, r.id, r.text]] },
  { name: 'cloud', load: 'SELECT id, base_url, secret AS text, true AS sealed FROM cloud_revokes', bind: bindRevoke,
    save: (r, text) => ['UPDATE cloud_revokes SET secret = $1 WHERE id = $2 AND secret = $3', [text, r.id, r.text]] },
];

async function settingRows(c, lock = '') {
  const rows = (await c.query(`SELECT key, value FROM settings WHERE key = ANY($1::text[]) ORDER BY key${lock}`, [Object.keys(SETTINGS)])).rows;
  return rows.flatMap((r) => SETTINGS[r.key].filter((n) => r.value?.[n]).map((n) => {
    const v = r.value[n];
    return { key: r.key, name: n, ...judge(isSealed(v), isSealed(v) ? v.sealed : String(v), bindSetting(r.key, n)) };
  }));
}

/** Für Administration und Startprotokoll: wie viel im Klartext liegt und was sich nicht öffnen lässt. Keine Werte, keine Adressen. */
async function status() {
  const all = (await settingRows(db)).map((x) => ({ place: x.key, state: x.state }));
  for (const t of TABLES) for (const r of (await db.query(t.load)).rows) all.push({ place: t.name, state: judge(r.sealed, r.text, t.bind(r)).state });
  const lost = {};
  for (const x of all) if (x.state === 'lost') lost[x.place] = (lost[x.place] || 0) + 1;
  return { key: box.state(), oldKey: box.oldState(), plain: all.filter((x) => x.state === 'plain').length, stale: all.filter((x) => x.state === 'stale').length, lost };
}

/**
 * Verschlüsselt, was noch im Klartext oder unter dem bisherigen Schlüssel liegt. Darf beliebig oft laufen, auch in zwei Servern zugleich: Jeder Wert
 * wird nur ersetzt, wenn er noch so dasteht, wie er gelesen wurde.
 */
async function protect() {
  let sealed = 0;
  if (box.ready()) {
    sealed += await db.again(() => db.tx(async (c) => {
      let n = 0;
      for (const x of await settingRows(c, ' FOR UPDATE')) {
        if (x.state !== 'plain' && x.state !== 'stale') continue;
        await c.query('UPDATE settings SET value = jsonb_set(value, ARRAY[$2], $3::jsonb) WHERE key = $1', [x.key, x.name, JSON.stringify(packSetting(x.key, x.name, x.value))]);
        n++;
      }
      return n;
    }));
    for (const t of TABLES) {
      for (const r of (await db.query(t.load)).rows) {
        const x = judge(r.sealed, r.text, t.bind(r));
        if (x.state === 'plain' || x.state === 'stale') sealed += (await db.query(...t.save(r, box.seal(x.value, t.bind(r))))).rowCount;
      }
    }
  }
  if (sealed) log.info('Zugangsdaten verschlüsselt', { count: sealed });
  const s = await status();
  if (s.plain && s.key !== 'ready') log.warn('Zugangsdaten liegen im Klartext in der Datenbank: CREDENTIALS_KEY fehlt oder ist zu kurz (mindestens 32 Zeichen)', { count: s.plain });
  if (Object.keys(s.lost).length) log.error('Verschlüsselte Zugangsdaten lassen sich nicht öffnen: CREDENTIALS_KEY fehlt oder ist ein anderer. Sie bleiben unverändert gespeichert', { places: s.lost });
  if (s.oldKey === 'short') log.warn('CREDENTIALS_KEY_OLD ist zu kurz und wird nicht beachtet');
  return { sealed, ...s };
}

module.exports = { SETTINGS, LOST, packSetting, openSetting, isSealed, assertReadable, packTracker, packWebhook, trackerSecret, webhookUrl, bindCloud, bindRevoke, status, protect };
