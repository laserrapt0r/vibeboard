'use strict';
// Zugangsdaten verschlüsselt ablegen (AES-256-GCM). Der Schlüssel steht nie in der Datenbank, sondern in der Umgebung (CREDENTIALS_KEY):
// Eine Sicherung oder ein Abzug der Datenbank allein genügt nicht, um sie zu lesen. Was gespeichert wird und wo, steht in lib/credentials.js.
//
// bind nennt, wozu ein Geheimnis gehört (etwa Person und Server). Es geht in die Prüfsumme ein: In einer anderen Zeile lässt es sich nicht öffnen.
// Zum Wechsel des Schlüssels nennt CREDENTIALS_KEY_OLD den bisherigen. Damit wird nur gelesen, nie geschrieben.
const crypto = require('crypto');

const MIN = 32;
const take = (name) => {
  const raw = String(process.env[name] || '').trim();
  delete process.env[name]; // Unterprozesse (Sicherung, Umwandlung) sollen ihn nicht erben
  return raw;
};
const derive = (raw) => Buffer.from(crypto.hkdfSync('sha256', raw, 'vibeboard', 'credentials v1', 32));
const stateOf = (raw) => (!raw ? 'missing' : raw.length < MIN ? 'short' : 'ready');

const raw = take('CREDENTIALS_KEY'), rawOld = take('CREDENTIALS_KEY_OLD');
const state = stateOf(raw), oldState = stateOf(rawOld);
const key = state === 'ready' ? derive(raw) : null;
const oldKey = key && oldState === 'ready' && rawOld !== raw ? derive(rawOld) : null;

const ready = () => !!key;

function seal(value, bind) {
  if (!key) throw new Error('CREDENTIALS_KEY fehlt');
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(bind));
  const body = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
  return 'v1.' + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
}

function openWith(k, sealed, bind) {
  if (!k || typeof sealed !== 'string' || !sealed.startsWith('v1.')) return null;
  try {
    const b = Buffer.from(sealed.slice(3), 'base64url'), d = crypto.createDecipheriv('aes-256-gcm', k, b.subarray(0, 12), { authTagLength: 16 });
    d.setAAD(Buffer.from(bind));
    d.setAuthTag(b.subarray(12, 28));
    return { value: JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')) };
  } catch {
    return null;
  }
}

/** { value, old } oder null. old: ließ sich nur mit dem bisherigen Schlüssel öffnen und ist neu zu verschlüsseln */
function read(sealed, bind) {
  const now = openWith(key, sealed, bind);
  if (now) return { ...now, old: false };
  const before = openWith(oldKey, sealed, bind);
  return before && { ...before, old: true };
}

/** null: nicht zu öffnen (Schlüssel fehlt oder ist ein anderer, Daten verändert oder an anderer Stelle) */
const open = (sealed, bind) => read(sealed, bind)?.value ?? null;

module.exports = { seal, open, read, ready, state: () => state, oldState: () => oldState };
