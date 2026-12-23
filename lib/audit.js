'use strict';
const logger = require('./log').child('audit');
// Sicherheitsprotokoll: Anmeldungen, Kontoänderungen und Admin-Aktionen
const db = require('./db');
const { clientIp } = require('./http');

const LABELS = {
  review_requested: 'Prüfung angefordert',
  review_decided: 'Über Prüfung entschieden',
  review_restarted: 'Prüfung erneut vorgelegt',
  review_removed: 'Prüfung entfernt',
  tracker_linked: 'Board mit Ticketsystem verbunden',
  tracker_unlinked: 'Verbindung zum Ticketsystem gelöst',
  tracker_connection_created: 'Verbindung zu Ticketsystem angelegt',
  tracker_connection_removed: 'Verbindung zu Ticketsystem gelöscht',
  scim_token_created: 'SCIM-Token erzeugt',
  scim_user_created: 'Konto über SCIM angelegt',
  scim_user_disabled: 'Konto über SCIM gesperrt',
  external_user_created: 'Konto durch externe Anmeldung angelegt',
  external_linked: 'Konto mit externer Anmeldung verknüpft',
  login: 'Anmeldung',
  login_failed: 'Fehlgeschlagene Anmeldung',
  login_mfa_failed: 'Falscher Zwei-Faktor-Code',
  logout: 'Abmeldung',
  register: 'Registrierung',
  email_verified: 'E-Mail bestätigt',
  email_changed: 'E-Mail-Adresse geändert',
  password_changed: 'Kennwort geändert',
  password_reset: 'Kennwort zurückgesetzt',
  mfa_enabled: 'Zwei-Faktor-Anmeldung aktiviert',
  mfa_disabled: 'Zwei-Faktor-Anmeldung deaktiviert',
  recovery_code_used: 'Wiederherstellungscode verwendet',
  sessions_revoked: 'Sitzungen beendet',
  admin_user_created: 'Benutzer angelegt (Admin)',
  admin_user_updated: 'Benutzer geändert (Admin)',
  admin_user_deleted: 'Benutzer gelöscht (Admin)',
  admin_settings: 'Einstellungen geändert (Admin)',
  admin_shape_pack: 'Formenpaket geändert (Admin)',
  admin_board_owner: 'Board-Besitzer geändert (Admin)',
  board_owner_transferred: 'Board an neuen Besitzer übertragen',
  co_owner_added: 'Mitbesitzer ernannt',
  co_owner_removed: 'Mitbesitzer entfernt',
  link_limited: 'Link-Freigaben auf die erlaubte Stufe gesenkt',
  link_expired: 'Ungenutzte Link-Freigaben beendet',
  access_requested: 'Zugriff auf Board angefragt',
  access_granted: 'Zugriffsanfrage angenommen',
  access_denied: 'Zugriffsanfrage abgelehnt',
  upload_blocked: 'Upload abgelehnt (Virenscan/Dateityp)',
  upload_unscanned: 'Upload ungeprüft angenommen (Virenscanner nicht erreichbar)',
  guest_link_created: 'Gastlink erstellt',
  guest_link_revoked: 'Gastlink gesperrt',
  guest_joined: 'Gast beigetreten',
  embed_created: 'Einbettung erstellt',
  embed_revoked: 'Einbettung gesperrt',
  embed_expired: 'Ungenutzte Einbettungen beendet',
  conference_changed: 'Konferenz des Boards geändert',
  link_password_set: 'Kennwort für Link gesetzt',
  link_password_removed: 'Kennwort für Link entfernt',
  board_rights_changed: 'Rechte-Einstellungen des Boards geändert',
  app_upgraded: 'Anwendung aktualisiert',
  board_restored: 'Board-Version wiederhergestellt',
  board_trashed: 'Board in den Papierkorb gelegt',
  board_restored_trash: 'Board aus dem Papierkorb wiederhergestellt',
  board_deleted: 'Board endgültig gelöscht',
  board_archived: 'Board archiviert',
  board_unarchived: 'Board aus dem Archiv zurückgeholt',
  invite_sent: 'Einladung an neue Adresse verschickt',
  webhook_created: 'Webhook eingerichtet',
  webhook_deleted: 'Webhook entfernt',
  api_token_created: 'Zugriffstoken angelegt',
  api_token_revoked: 'Zugriffstoken widerrufen',
};

// Schreibt einen Eintrag; Fehler beim Protokollieren dürfen die eigentliche Aktion nie verhindern
function log(req, event, { userId = null, actorId = null, details = null } = {}) {
  db.query('INSERT INTO audit_log (event, user_id, actor_id, ip, user_agent, details) VALUES ($1, $2, $3, $4, $5, $6)',
    [event, userId, actorId, req ? clientIp(req).slice(0, 64) : null, req ? String(req.headers['user-agent'] || '').slice(0, 200) : null, details])
    .catch((e) => logger.error('Eintrag im Sicherheitsprotokoll fehlgeschlagen', { event, err: e }));
}

module.exports = { log, LABELS };
