'use strict';
const log = require('./log').child('identity');
// Externe Identitäten (Keycloak, LDAP, Kerberos): Konto finden, verknüpfen oder anlegen und Angaben abgleichen
const db = require('./db');
const auth = require('./auth');
const settings = require('./settings');
const audit = require('./audit');
const invites = require('./invites');
const i18n = require('./i18n');
const { HttpError } = require('./http');
const { isAddress } = require('./email');
const tidyUp = require('./tidy-up');

const PROVISION_LOCK = 72617002;
const LABEL = { oidc: 'Keycloak', ldap: 'LDAP', kerberos: 'Kerberos' };

const denied = (message, code) => new HttpError(403, message, code);

// Letzte aktive Administration nie durch einen Gruppenabgleich entfernen
async function lastAdmin(c, id) {
  // Dieselbe Sperre wie in der Administration und bei SCIM, damit nicht zwei gleichzeitige Änderungen jeweils auf die andere Person zählen
  await db.lockUsers(c);
  const { n } = (await c.query(`SELECT count(*) AS n FROM users WHERE role = 'admin' AND status = 'active' AND id <> $1`, [id])).rows[0];
  return Number(n) === 0;
}

/* Manche SAML-Anbieter nennen bei jeder Anmeldung eine neue Kennung. Weisen sie sie so aus (transient), legt vibeboard keine Verknüpfung an, sonst
   entstünde jedes Mal eine weitere: Es zählt jedes Mal neu die bestätigte Adresse, und für die Administration genügt das nicht. Eine Verknüpfung, die es
   schon gibt, gilt trotzdem, denn manche nennen auch eine gleichbleibende Kennung so. */
const MAX_LINKS = 10; // je Konto und Anbieter, für wechselnde Kennungen, die der Anbieter nicht als solche ausweist
async function link(c, { provider, externalId, transient }, userId) {
  if (transient) return;
  await c.query('INSERT INTO user_identities (provider, external_id, user_id) VALUES ($1, $2, $3)', [provider, externalId, userId]);
  await c.query(`DELETE FROM user_identities WHERE user_id = $1 AND provider = $2 AND external_id <> $3 AND external_id NOT IN (
    SELECT external_id FROM user_identities WHERE user_id = $1 AND provider = $2 ORDER BY last_login_at DESC NULLS LAST, external_id LIMIT ${MAX_LINKS})`, [userId, provider, externalId]);
}

let warned = false;
async function findOrCreate(c, s, id) {
  const { provider, externalId, transient, stable, formerId = null, email, emailVerified, name } = id;
  const of = async (key) => (await c.query(
    `SELECT u.* FROM user_identities i JOIN users u ON u.id = i.user_id WHERE i.provider = $1 AND i.external_id = $2`, [provider, key])).rows[0];
  let linked = await of(externalId);
  // Derselbe Eintrag unter seiner früheren Kennung: Die Verknüpfung geht auf die neue über, auch bei Administrator-Konten
  if (!linked && formerId && (linked = await of(formerId))) await c.query('UPDATE user_identities SET external_id = $3 WHERE provider = $1 AND external_id = $2', [provider, formerId, externalId]);
  if (linked) {
    await c.query('UPDATE user_identities SET last_login_at = now() WHERE provider = $1 AND external_id = $2', [provider, externalId]);
    return { user: linked, known: true };
  }
  if (transient && !warned) {
    warned = true;
    log.warn('Der Anmeldedienst weist seine Kennungen als wechselnd aus (NameID-Format „transient“). Konten werden über die bestätigte E-Mail-Adresse erkannt, Administrator-Konten können sich so nicht anmelden', { provider });
  }
  if (!email) throw denied('Dein Verzeichniseintrag enthält keine E-Mail-Adresse. Bitte wende dich an deine IT.', 'no_email');
  // Unbestätigte Adressen dürfen weder fremde Konten noch fremde Einladungen übernehmen
  if (!emailVerified) throw denied('Deine E-Mail-Adresse ist beim Anmeldedienst nicht bestätigt.', 'unverified_email');
  const existing = (await c.query(`SELECT * FROM users WHERE lower(email) = lower($1) AND role <> 'guest'`, [email])).rows[0];
  if (existing) {
    // Die Freigabe bliebe hier nur einmal gültig, darum wird sie gar nicht erst verbraucht
    if (existing.role === 'admin' && transient) throw denied('Für Administrator-Konten muss der Anmeldedienst eine gleichbleibende NameID senden. Melde dich bis dahin mit deinem lokalen Kennwort an. Hast du keines, kann eine andere Administration es festlegen.', 'admin_nameid');
    // Admin-Konten nur nach ausdrücklicher Freigabe: Sonst könnte ein Verzeichniseintrag Administrationsrechte übernehmen
    if (existing.role === 'admin' && !existing.external_link_ok) throw denied('Dieses Administrator-Konto ist nicht für die externe Anmeldung freigegeben.', 'admin_link');
    // Der Dienst ändert seine Kennungen nie (stable): Eine zweite gehört einer anderen Person, die jetzt diese Adresse hat, oder der Dienst ist umgezogen.
    // Das kann nur die Administration beurteilen. Lässt sie es zu, gilt die bisherige Kennung nicht weiter.
    let replaced = false;
    if (stable) {
      replaced = !!(await c.query('SELECT 1 FROM user_identities WHERE user_id = $1 AND provider = $2 LIMIT 1', [existing.id, provider])).rows[0];
      if (replaced && !existing.external_link_ok) throw denied('Zu deiner E-Mail-Adresse gibt es schon ein Konto, das zu einer anderen Kennung deines Anmeldedienstes gehört. Bitte wende dich an einen Administrator.', 'other_identity');
      await c.query('DELETE FROM user_identities WHERE user_id = $1 AND provider = $2', [existing.id, provider]);
    }
    await link(c, id, existing.id);
    // Unbestätigtes Konto: Jemand anderes könnte es mit dieser Adresse angelegt haben – sein Kennwort darf nicht weiter gelten
    if (!existing.email_verified_at) {
      await c.query('DELETE FROM tokens WHERE user_id = $1', [existing.id]);
      await c.query('DELETE FROM sessions WHERE user_id = $1', [existing.id]); // getrennt werden offene Verbindungen nach der Transaktion (wipe)
    }
    // Verbraucht ist die Freigabe erst, wenn sie nötig war: Eine Anmeldung über einen anderen Dienst nähme sie sonst dem, für den sie gedacht ist
    const row = (await c.query(
      `UPDATE users SET external_link_ok = external_link_ok AND NOT $3::boolean, password_hash = CASE WHEN email_verified_at IS NULL THEN $2 ELSE password_hash END WHERE id = $1 RETURNING *`,
      [existing.id, auth.EXTERNAL_HASH, replaced || existing.role === 'admin'])).rows[0];
    return { user: row, linked: !transient || !existing.email_verified_at, wipe: replaced || !existing.email_verified_at };
  }
  if (s.auth.provision === 'off') throw denied('Für dich gibt es hier noch kein Konto. Bitte wende dich an einen Administrator.', 'no_account');
  const user = (await c.query(
    `INSERT INTO users (username, email, display_name, password_hash, role, status, color, email_verified_at, password_changed_at, locale)
     VALUES ($1, $2, $1, $3, 'user', $4, $5, now(), now(), $6) RETURNING *`,
    [name, email, auth.EXTERNAL_HASH, s.auth.provision === 'pending' ? 'pending' : 'active', auth.randomColor(), i18n.current()])).rows[0];
  await link(c, id, user.id);
  return { user, created: true };
}

// Name und Adresse folgen dem Verzeichnis. Die Rolle nur bei rein externen Konten: Lokale Konten behalten die hier
// vergebene Rolle, sonst ginge ein Notzugang der Administration durch einen Gruppenabgleich verloren.
// isAdmin undefined = keine Zuordnung eingerichtet. Die Adresse der lokalen Administration folgt nicht (auth.ownsAddress).
async function sync(c, user, { email, emailVerified, name, isAdmin }) {
  let role = user.role;
  const managed = user.password_hash === auth.EXTERNAL_HASH;
  if (managed && isAdmin === true) role = 'admin';
  else if (managed && isAdmin === false && role === 'admin') {
    if (await lastAdmin(c, user.id)) log.warn('Letzte Administration bleibt trotz fehlender Gruppe bestehen', { userId: user.id });
    else role = 'user';
  }
  let newEmail = user.email;
  if (email && emailVerified && !auth.ownsAddress(user) && email.toLowerCase() !== String(user.email || '').toLowerCase()) {
    const taken = (await c.query('SELECT 1 FROM users WHERE lower(email) = lower($1) AND id <> $2', [email, user.id])).rows[0];
    if (taken) log.warn('Adresse aus dem Verzeichnis gehört einem anderen Konto – bleibt unverändert', { userId: user.id });
    else newEmail = email;
  }
  // Offene Links gingen noch an die bisherige Adresse
  if (newEmail !== user.email) {
    await c.query('DELETE FROM tokens WHERE user_id = $1', [user.id]);
    await c.query('UPDATE users SET pending_email = NULL WHERE id = $1', [user.id]);
  }
  const row = (await c.query(
    `UPDATE users SET display_name = $2, username = $2, email = $3, role = $4, external_link_ok = external_link_ok AND ($4 <> 'admin' OR role = 'admin'), email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1 RETURNING *`,
    [user.id, name, newEmail, role])).rows[0];
  if (role !== user.role && role !== 'admin') await require('./teams').revokeStaleLinks(c, user.id);
  return row;
}

/**
 * Meldet eine extern geprüfte Identität an und liefert den Benutzer.
 * id: { provider, externalId, transient, stable, formerId, email, emailVerified, name, isAdmin }
 */
async function resolve(req, id) {
  const s = await settings.get();
  // Was keine einzelne Adresse ist, gilt als nicht angegeben: Wer schon verknüpft ist, meldet sich weiter an und behält seine bisherige
  const email = isAddress(id.email) ? id.email : '';
  if (id.email && !email) log.warn('Der Anmeldedienst liefert eine unzulässige E-Mail-Adresse', { provider: id.provider });
  id = { ...id, email };
  const name = auth.nameFrom(id.name, email.split('@')[0], id.externalId, 'Konto');
  const result = await db.again(() => db.tx(async (c) => {
    // Gleichzeitige Erstanmeldungen derselben Person dürfen kein zweites Konto anlegen
    await c.query('SELECT pg_advisory_xact_lock($1)', [PROVISION_LOCK]);
    const found = await findOrCreate(c, s, { ...id, name });
    // Ohne Verknüpfung macht die Gruppe niemanden zur Administration: Schon die nächste Anmeldung würde abgelehnt
    const isAdmin = id.transient && !found.known && id.isAdmin ? undefined : id.isAdmin;
    return { ...found, before: found.user, was: found.user.role, user: await sync(c, found.user, { ...id, name, isAdmin }) };
  }));
  const user = result.user;
  auth.invalidateUser(user.id);
  // Erst trennen, das Übrige kann scheitern: Offene Verbindungen tragen noch die bisherigen Rechte
  if (result.wipe) await auth.destroyUserSessions(user.id);
  if (result.was !== user.role) {
    require('./boards').kickUser(null, user.id);
    await require('./api-tokens').capLocal({ sessions: true });
    if (user.role !== 'admin') await tidyUp(() => require('./guests').dropStale());
  }
  if (result.created) audit.log(req, 'external_user_created', { userId: user.id, details: { provider: id.provider } });
  if (result.linked) audit.log(req, 'external_linked', { userId: user.id, details: { provider: id.provider } });
  if (result.was !== user.role) audit.log(req, 'external_role_changed', { userId: user.id, details: { provider: id.provider, from: result.was, to: user.role } });
  if (String(result.before.email).toLowerCase() !== String(user.email).toLowerCase()) {
    audit.log(req, 'email_changed', { userId: user.id, details: { from: result.before.email, to: user.email, provider: id.provider } });
    if (user.password_hash !== auth.EXTERNAL_HASH) require('./mail').addressChanged(result.before, user.email);
  }
  if (user.status === 'disabled') throw denied('Dein Konto wurde deaktiviert.', 'disabled');
  await invites.claim(user).catch((e) => log.error('Einladungen konnten nicht eingelöst werden', { userId: user.id, err: e }));
  if (user.status === 'pending') {
    if (result.created) require('./routes/auth').notifyAdminsAboutPending(req, user).catch((e) => log.error('Admin-Benachrichtigung fehlgeschlagen', { userId: user.id, err: e }));
    throw denied('Dein Konto wartet noch auf die Freigabe durch einen Administrator.', 'pending');
  }
  if (user.locale !== i18n.current()) db.query('UPDATE users SET locale = $2 WHERE id = $1', [user.id, i18n.current()]).catch(() => {});
  return user;
}

/** Gehört diese externe Identität zum Konto userId? Manche SAML-Anbieter nennen bei jeder Anmeldung eine neue Kennung. Eine, die noch zu keinem Konto
 * gehört, zählt deshalb über die Adresse, aber nur, wo sie auch zum Anmelden an diesem Konto reichte (findOrCreate). */
async function belongsTo({ provider, externalId, transient, stable, formerId = null, email, emailVerified, allowed }, userId) {
  if (!allowed) return false;
  for (const key of [externalId, formerId]) {
    const linked = key && await db.one('SELECT user_id FROM user_identities WHERE provider = $1 AND external_id = $2', [provider, key]);
    if (linked) return String(linked.user_id) === String(userId);
  }
  if (!emailVerified || !isAddress(email)) return false;
  return !!(await db.one(`SELECT 1 AS own FROM users WHERE id = $1 AND lower(email) = lower($2) AND email_verified_at IS NOT NULL AND (role <> 'admin' OR (external_link_ok AND NOT $3::boolean))
    AND (external_link_ok OR NOT $4::boolean OR NOT EXISTS (SELECT 1 FROM user_identities i WHERE i.user_id = users.id AND i.provider = $5))`, [userId, email, !!transient, !!stable, provider]));
}

// Sitzung erst nach dem zweiten Faktor, wenn das Konto einen hat
function needsMfa(user, method) {
  return user.totp_enabled ? auth.createMfaTicket(user.id, method) : null;
}

// Sitzung für extern angemeldete Personen: kürzer, damit im Verzeichnis gesperrte Konten bald herausfallen
// provedAt: Zeitpunkt, zu dem die Person nachweislich selbst etwas eingegeben hat (siehe auth.prove)
async function startSession(req, res, user, method, provedAt = 0) {
  const hours = (await settings.get()).auth.sessionHours;
  auth.prove(await auth.createSession(res, req, user.id, { expiresAt: new Date(Date.now() + hours * 3600000), method }), provedAt);
  audit.log(req, 'login', { userId: user.id, details: { method } });
}

module.exports = { resolve, belongsTo, startSession, needsMfa, LABEL };
