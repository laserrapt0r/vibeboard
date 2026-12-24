'use strict';
// Zugangsdaten einzelner Personen verschlüsselt ablegen (AES-256-GCM). Der Schlüssel steht nie in der Datenbank, sondern in der Umgebung
// (CREDENTIALS_KEY): Eine Sicherung oder ein Abzug der Datenbank allein genügt nicht, um sie zu lesen. Ohne Schlüssel bleibt aus, was ihn braucht.
//
// bind nennt, wozu ein Geheimnis gehört (Person und Server). Es geht in die Prüfsumme ein: In einer anderen Zeile lässt es sich nicht öffnen.
const crypto = require('crypto');

const MIN = 32;
const raw = String(process.env.CREDENTIALS_KEY || '').trim();
const state = !raw ? 'missing' : raw.length < MIN ? 'short' : 'ready';
const key = state === 'ready' ? Buffer.from(crypto.hkdfSync('sha256', raw, 'vibeboard', 'credentials v1', 32)) : null;
delete process.env.CREDENTIALS_KEY; // Unterprozesse (Sicherung, Umwandlung) sollen ihn nicht erben

const ready = () => !!key;

function seal(value, bind) {
  if (!key) throw new Error('CREDENTIALS_KEY fehlt');
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(bind));
  const body = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
  return 'v1.' + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
}

/** null: mit diesem Schlüssel nicht zu öffnen (Schlüssel gewechselt, Daten verändert oder an anderer Stelle) */
function open(sealed, bind) {
  if (!key || typeof sealed !== 'string' || !sealed.startsWith('v1.')) return null;
  try {
    const b = Buffer.from(sealed.slice(3), 'base64url'), d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12), { authTagLength: 16 });
    d.setAAD(Buffer.from(bind));
    d.setAuthTag(b.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
  } catch {
    return null;
  }
}

module.exports = { seal, open, ready, state: () => state };
