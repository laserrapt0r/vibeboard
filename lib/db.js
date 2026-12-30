'use strict';
const log = require('./log').child('db');
// PostgreSQL-Anbindung und Schema-Migrationen
const { Pool } = require('pg');

// Entweder DATABASE_URL oder die Standard-Variablen PGHOST, PGUSER, PGPASSWORD, PGDATABASE, PGPORT
const DATABASE_URL = process.env.DATABASE_URL || (process.env.PGHOST ? '' : 'postgres://vibeboard:vibeboard@localhost:5432/vibeboard');

if (!process.env.DATABASE_URL && !process.env.PGHOST && process.env.NODE_ENV === 'production') log.warn('Keine Datenbank eingestellt: Es gelten Adresse und Zugangsdaten für die Entwicklung. Bitte DATABASE_URL setzen.');

// Höchstwartezeit auf eine freie Verbindung: Im Alltag sind es Millisekunden, neben großen Exporten auch einmal Sekunden. Ohne Grenze wartete der
// Server für immer, wenn alle Verbindungen auf etwas warten, das selbst eine braucht. Laufende Abfragen und Migrationen begrenzt sie nicht.
// Deshalb gilt in Transaktionen: nur über die übergebene Verbindung abfragen, nie über query oder one.
const WAIT_MS = 60000;
// Höchstdauer einer einzelnen Anweisung und des Stillstands in einer offenen Transaktion, damit nichts Hängengebliebenes eine Verbindung oder Sperre für
// immer behält. Reichlich bemessen, denn auch Dateien von 100 MB gehen als eine Anweisung hinein. Ausgenommen sind Migrationen und was über patient läuft.
// Sicherungen schreibt pg_dump über eine eigene Verbindung. Gesetzt je Verbindung statt beim Verbinden: Manche Verbindungsvermittler lehnen Angaben dort ab.
const givenLimit = (process.env.DB_STATEMENT_TIMEOUT || '').trim();
// Nur eine Zahl zählt: „10m“ schaltete die Grenze sonst still ab
const LIMIT_S = /^\d+(\.\d+)?$/.test(givenLimit) ? Math.min(86400, Math.round(Number(givenLimit))) : 600;
if (givenLimit && !/^\d+(\.\d+)?$/.test(givenLimit)) log.warn('DB_STATEMENT_TIMEOUT ist keine Zahl in Sekunden, es gilt der Standardwert', { seconds: LIMIT_S });
const UNLIMITED = 'SET LOCAL statement_timeout = 0; SET LOCAL idle_in_transaction_session_timeout = 0';
// Der Pool gibt eine neue Verbindung erst heraus, wenn das erledigt ist
const setLimits = (client) => client.query(`SET statement_timeout = '${LIMIT_S}s'; SET idle_in_transaction_session_timeout = '${LIMIT_S}s'`)
  .catch((err) => log.warn('Zeitgrenzen der Datenbankverbindung nicht gesetzt', { err }));
const pool = new Pool({ ...(DATABASE_URL ? { connectionString: DATABASE_URL } : {}), max: Number(process.env.DB_POOL_SIZE) || 10, connectionTimeoutMillis: WAIT_MS, ...(LIMIT_S ? { onConnect: setLimits } : {}) });
pool.on('error', (err) => log.error('Datenbankfehler im Verbindungspool', err));

const query = (text, params) => pool.query(text, params);

async function one(text, params) {
  const r = await pool.query(text, params);
  return r.rows[0] || null;
}

/**
 * Verbindung für mehrere Anweisungen: { client, release(unbrauchbar) }. Beendet die Datenbank sie, während gerade keine Anweisung läuft (Neustart, Zeitgrenze),
 * meldet pg das als Ereignis. Ohne Zuhörer beendete es den ganzen Server; so scheitert nur dieser Vorgang bei seiner nächsten Anweisung.
 */
async function borrow(from = pool) {
  const client = await from.connect();
  let lost = null;
  const onError = (err) => {
    if (!lost) log.warn('Verbindung zur Datenbank endete während eines Vorgangs', { code: err.code });
    lost = err;
  };
  client.on('error', onError);
  return {
    client,
    release(broken = false) {
      client.off('error', onError); // ab hier hört wieder der Pool zu
      client.release(lost || broken);
    },
  };
}

async function tx(fn) {
  const { client, release } = await borrow();
  let broken = false;
  try {
    await client.query('BEGIN');
    const res = await fn(client);
    await client.query('COMMIT');
    return res;
  } catch (e) {
    // Scheitert schon das Zurückrollen, ist die Verbindung unbrauchbar: nicht in den Pool zurückgeben
    await client.query('ROLLBACK').catch(() => (broken = true));
    throw e;
  } finally {
    release(broken);
  }
}

/** Eine Anweisung ohne Zeitgrenze: nur für Aufräumen und anderes im Hintergrund, das bei großem Bestand lange braucht */
const patient = (text, params) => tx(async (c) => {
  await c.query(UNLIMITED);
  return c.query(text, params);
});

// Konten anlegen oder entziehen, eines nach dem anderen. Hält gerade ein anderer Vorgang die Tabelle, endet der Versuch nach fünf Sekunden (409),
// statt dass sich hinter ihm jede Anmeldung staut.
async function lockUsers(c) {
  await c.query(`SET LOCAL lock_timeout = '5s'`);
  await c.query('LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE');
}

// Verklemmung oder unvereinbare gleichzeitige Änderung: Die Transaktion ist zurückgerollt
const isClash = (e) => e?.code === '40P01' || e?.code === '40001';
// Dazu: zu lange auf eine Sperre gewartet (lock_timeout). server.js macht aus beidem eine verständliche Meldung (409).
const isConflict = (e) => isClash(e) || e?.code === '55P03';
// Ein Wert, den die Datenbank nicht annimmt (Zeichen, Zahlenbereich, Schreibweise). server.js und die Schnittstellen antworten mit 400 statt 500.
const isBadValue = (e) => ['22021', '22P02', '22P05', '22003'].includes(e?.code);

// Nach einer Verklemmung noch einmal versuchen. fn läuft dann ganz von vorn, darf also außerhalb der Datenbank nichts bewirken.
async function again(fn, rounds = 3) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (!isClash(e) || i >= rounds) throw e;
    }
  }
}

// Jede Migration läuft genau einmal (Version in schema_migrations)
const MIGRATIONS = [
  `CREATE TABLE users (
     id            BIGSERIAL PRIMARY KEY,
     username      TEXT NOT NULL,
     email         TEXT,
     display_name  TEXT,
     color         TEXT NOT NULL DEFAULT '#4262ff',
     password_hash TEXT NOT NULL,
     role          TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
     status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'disabled')),
     created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
     last_login_at TIMESTAMPTZ
   );
   CREATE UNIQUE INDEX users_username_key ON users (lower(username));
   CREATE UNIQUE INDEX users_email_key ON users (lower(email)) WHERE email IS NOT NULL;

   CREATE TABLE sessions (
     token_hash  TEXT PRIMARY KEY,
     user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
     expires_at  TIMESTAMPTZ NOT NULL,
     user_agent  TEXT
   );
   CREATE INDEX sessions_user_idx ON sessions (user_id);

   CREATE TABLE tokens (
     token_hash  TEXT PRIMARY KEY,
     user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     purpose     TEXT NOT NULL,
     expires_at  TIMESTAMPTZ NOT NULL
   );

   CREATE TABLE settings (
     key   TEXT PRIMARY KEY,
     value JSONB NOT NULL
   );

   CREATE TABLE boards (
     id          TEXT PRIMARY KEY,
     name        TEXT NOT NULL,
     owner_id    BIGINT REFERENCES users(id) ON DELETE SET NULL,
     link_access TEXT NOT NULL DEFAULT 'private' CHECK (link_access IN ('private', 'view', 'edit')),
     session     JSONB NOT NULL DEFAULT '{}'::jsonb,
     thumbnail   BYTEA,
     created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE INDEX boards_owner_idx ON boards (owner_id);

   CREATE TABLE board_members (
     board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     user_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     role     TEXT NOT NULL CHECK (role IN ('editor', 'viewer')),
     added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (board_id, user_id)
   );
   CREATE INDEX board_members_user_idx ON board_members (user_id);

   CREATE TABLE board_visits (
     board_id   TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     visited_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (board_id, user_id)
   );

   CREATE TABLE elements (
     board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     id       TEXT NOT NULL,
     data     JSONB NOT NULL,
     PRIMARY KEY (board_id, id)
   );`,

  // 2: E-Mail-Bestätigung, Zwei-Faktor-Anmeldung, Sitzungsdetails, Sicherheitsprotokoll
  `ALTER TABLE users
     ADD COLUMN email_verified_at   TIMESTAMPTZ,
     ADD COLUMN pending_email       TEXT,
     ADD COLUMN totp_secret         TEXT,
     ADD COLUMN totp_pending        TEXT,
     ADD COLUMN totp_enabled        BOOLEAN NOT NULL DEFAULT false,
     ADD COLUMN totp_last_counter   BIGINT NOT NULL DEFAULT -1,
     ADD COLUMN recovery_codes      TEXT[] NOT NULL DEFAULT '{}',
     ADD COLUMN password_changed_at TIMESTAMPTZ;
   -- bestehende Konten gelten als bestätigt
   UPDATE users SET email_verified_at = created_at;
   UPDATE users SET email = lower(email) WHERE email IS NOT NULL;

   ALTER TABLE sessions
     ADD COLUMN last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     ADD COLUMN ip TEXT;

   ALTER TABLE tokens ADD COLUMN data TEXT;
   CREATE INDEX tokens_user_idx ON tokens (user_id);

   CREATE TABLE audit_log (
     id         BIGSERIAL PRIMARY KEY,
     at         TIMESTAMPTZ NOT NULL DEFAULT now(),
     event      TEXT NOT NULL,
     user_id    BIGINT REFERENCES users(id) ON DELETE SET NULL,
     actor_id   BIGINT REFERENCES users(id) ON DELETE SET NULL,
     ip         TEXT,
     user_agent TEXT,
     details    JSONB
   );
   CREATE INDEX audit_log_at_idx ON audit_log (at DESC);
   CREATE INDEX audit_log_user_idx ON audit_log (user_id);`,
];

// Migration 3: Versionshistorie der Anwendung
MIGRATIONS.push(`CREATE TABLE app_versions (
     id         BIGSERIAL PRIMARY KEY,
     version    TEXT NOT NULL,
     previous   TEXT,
     schema     INT NOT NULL,
     backup     TEXT,
     started_at TIMESTAMPTZ NOT NULL DEFAULT now()
   );`);

// Migration 4: Versionen (Sicherungspunkte) von Boards
MIGRATIONS.push(`CREATE TABLE board_versions (
     id            BIGSERIAL PRIMARY KEY,
     board_id      TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     kind          TEXT NOT NULL DEFAULT 'manual' CHECK (kind IN ('manual', 'auto', 'restore')),
     label         TEXT,
     name          TEXT NOT NULL,
     element_count INT NOT NULL DEFAULT 0,
     created_by    BIGINT REFERENCES users(id) ON DELETE SET NULL,
     created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
     data          JSONB NOT NULL
   );
   CREATE INDEX board_versions_board_idx ON board_versions (board_id, created_at DESC);
   CREATE INDEX elements_card_assignee_idx ON elements (lower(data->>'assignee')) WHERE data->>'type' = 'card';`);

// Migration 5: Zusammenarbeit im Team – Rolle „Kommentieren“, Benachrichtigungen, Aktivitätsverlauf, Gastzugang,
// Teams und Ordner, Aufzeichnungen
MIGRATIONS.push(`ALTER TABLE board_members DROP CONSTRAINT board_members_role_check;
   ALTER TABLE board_members ADD CONSTRAINT board_members_role_check CHECK (role IN ('editor', 'commenter', 'viewer'));
   ALTER TABLE boards DROP CONSTRAINT boards_link_access_check;
   ALTER TABLE boards ADD CONSTRAINT boards_link_access_check CHECK (link_access IN ('private', 'view', 'comment', 'edit'));
   ALTER TABLE users DROP CONSTRAINT users_role_check;
   ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin', 'user', 'guest'));
   ALTER TABLE users
     ADD COLUMN notify_email     BOOLEAN NOT NULL DEFAULT true,
     ADD COLUMN guest_link_id    BIGINT,
     ADD COLUMN guest_expires_at TIMESTAMPTZ;
   ALTER TABLE board_visits ADD COLUMN previous_visit_at TIMESTAMPTZ;

   CREATE TABLE notifications (
     id         BIGSERIAL PRIMARY KEY,
     user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     board_id   TEXT REFERENCES boards(id) ON DELETE CASCADE,
     kind       TEXT NOT NULL CHECK (kind IN ('mention', 'reply', 'task')),
     actor_id   BIGINT REFERENCES users(id) ON DELETE SET NULL,
     actor_name TEXT,
     element_id TEXT,
     excerpt    TEXT,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     read_at    TIMESTAMPTZ
   );
   CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);

   CREATE TABLE board_activity (
     id           BIGSERIAL PRIMARY KEY,
     board_id     TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     user_id      BIGINT REFERENCES users(id) ON DELETE SET NULL,
     user_name    TEXT,
     user_color   TEXT,
     kind         TEXT NOT NULL,
     element_id   TEXT,
     element_type TEXT,
     label        TEXT,
     count        INT NOT NULL DEFAULT 1,
     at           TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE INDEX board_activity_board_idx ON board_activity (board_id, at DESC);

   CREATE TABLE guest_links (
     id         BIGSERIAL PRIMARY KEY,
     board_id   TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     token_hash TEXT NOT NULL UNIQUE,
     role       TEXT NOT NULL CHECK (role IN ('viewer', 'commenter')),
     label      TEXT,
     created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     expires_at TIMESTAMPTZ NOT NULL,
     revoked_at TIMESTAMPTZ
   );
   CREATE INDEX guest_links_board_idx ON guest_links (board_id);
   -- Gastkonten verschwinden mit ihrem Link (und damit auch ihre Sitzungen)
   ALTER TABLE users ADD CONSTRAINT users_guest_link_fk FOREIGN KEY (guest_link_id) REFERENCES guest_links(id) ON DELETE CASCADE;

   CREATE TABLE teams (
     id         BIGSERIAL PRIMARY KEY,
     name       TEXT NOT NULL,
     created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE TABLE team_members (
     team_id  BIGINT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
     user_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     role     TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
     added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (team_id, user_id)
   );
   CREATE INDEX team_members_user_idx ON team_members (user_id);
   ALTER TABLE boards
     ADD COLUMN team_id   BIGINT REFERENCES teams(id) ON DELETE SET NULL,
     ADD COLUMN team_role TEXT NOT NULL DEFAULT 'editor' CHECK (team_role IN ('editor', 'commenter', 'viewer'));
   CREATE INDEX boards_team_idx ON boards (team_id);

   CREATE TABLE folders (
     id         BIGSERIAL PRIMARY KEY,
     name       TEXT NOT NULL,
     user_id    BIGINT REFERENCES users(id) ON DELETE CASCADE,
     team_id    BIGINT REFERENCES teams(id) ON DELETE CASCADE,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     CHECK ((user_id IS NULL) <> (team_id IS NULL))
   );
   CREATE INDEX folders_user_idx ON folders (user_id);
   CREATE INDEX folders_team_idx ON folders (team_id);
   CREATE TABLE folder_boards (
     folder_id BIGINT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
     board_id  TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     PRIMARY KEY (folder_id, board_id)
   );
   CREATE INDEX folder_boards_board_idx ON folder_boards (board_id);

   CREATE TABLE board_recordings (
     id          BIGSERIAL PRIMARY KEY,
     board_id    TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     created_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
     author_name TEXT,
     title       TEXT NOT NULL,
     duration_ms INT NOT NULL,
     track       JSONB NOT NULL,
     audio       BYTEA,
     audio_type  TEXT,
     created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE INDEX board_recordings_board_idx ON board_recordings (board_id, created_at DESC);`);

// Migration 6: Anmeldung nur per E-Mail – der Name ist ein Anzeigename und muss nicht eindeutig sein;
// Team-Mitgliedschaft erst nach angenommener Einladung
MIGRATIONS.push(`DROP INDEX users_username_key;
   CREATE INDEX users_username_idx ON users (lower(username));
   UPDATE users SET display_name = username WHERE display_name IS NULL OR btrim(display_name) = '';

   CREATE TABLE team_invitations (
     team_id    BIGINT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
     user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     role       TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
     invited_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (team_id, user_id)
   );
   CREATE INDEX team_invitations_user_idx ON team_invitations (user_id);

   ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
   ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('mention', 'reply', 'task', 'team_invite'));
   ALTER TABLE notifications ADD COLUMN team_id BIGINT REFERENCES teams(id) ON DELETE CASCADE;`);

// Migration 7: Papierkorb und Retro-Serien, eigene Vorlagen, Dateianhänge, Umfrage-Ergebnisse, Webhooks
MIGRATIONS.push(`ALTER TABLE boards
     ADD COLUMN deleted_at    TIMESTAMPTZ,
     ADD COLUMN deleted_by    BIGINT REFERENCES users(id) ON DELETE SET NULL,
     ADD COLUMN prev_retro_id TEXT REFERENCES boards(id) ON DELETE SET NULL;
   CREATE INDEX boards_deleted_idx ON boards (deleted_at) WHERE deleted_at IS NOT NULL;
   CREATE INDEX boards_prev_retro_idx ON boards (prev_retro_id);

   CREATE TABLE user_templates (
     id          BIGSERIAL PRIMARY KEY,
     name        TEXT NOT NULL,
     description TEXT NOT NULL DEFAULT '',
     icon        TEXT NOT NULL DEFAULT '⭐',
     owner_id    BIGINT REFERENCES users(id) ON DELETE CASCADE,
     team_id     BIGINT REFERENCES teams(id) ON DELETE CASCADE,
     data        JSONB NOT NULL,
     created_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
     created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
     CHECK ((owner_id IS NULL) <> (team_id IS NULL))
   );
   CREATE INDEX user_templates_owner_idx ON user_templates (owner_id);
   CREATE INDEX user_templates_team_idx ON user_templates (team_id);

   CREATE TABLE board_files (
     board_id   TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     id         TEXT NOT NULL,
     name       TEXT NOT NULL,
     mime       TEXT NOT NULL,
     size       INT NOT NULL,
     sha256     TEXT NOT NULL,
     data       BYTEA NOT NULL,
     preview    BYTEA,
     created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (board_id, id)
   );

   CREATE TABLE board_polls (
     id           BIGSERIAL PRIMARY KEY,
     board_id     TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     kind         TEXT NOT NULL,
     question     TEXT NOT NULL DEFAULT '',
     results      JSONB NOT NULL,
     participants INT NOT NULL DEFAULT 0,
     created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE INDEX board_polls_board_idx ON board_polls (board_id, created_at);

   CREATE TABLE webhooks (
     id          BIGSERIAL PRIMARY KEY,
     user_id     BIGINT REFERENCES users(id) ON DELETE CASCADE,
     team_id     BIGINT REFERENCES teams(id) ON DELETE CASCADE,
     name        TEXT NOT NULL DEFAULT '',
     url         TEXT NOT NULL,
     format      TEXT NOT NULL DEFAULT 'generic' CHECK (format IN ('generic', 'slack', 'teams', 'matrix')),
     events      TEXT[] NOT NULL DEFAULT '{}',
     created_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
     created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
     last_at     TIMESTAMPTZ,
     last_status TEXT,
     failures    INT NOT NULL DEFAULT 0,
     CHECK ((user_id IS NULL) <> (team_id IS NULL))
   );
   CREATE INDEX webhooks_user_idx ON webhooks (user_id);
   CREATE INDEX webhooks_team_idx ON webhooks (team_id);`);

// Migration 8: Einladungen an Adressen ohne Konto; bevorzugte Sprache für E-Mails
MIGRATIONS.push(`CREATE TABLE pending_invites (
     id         BIGSERIAL PRIMARY KEY,
     email      TEXT NOT NULL,
     board_id   TEXT REFERENCES boards(id) ON DELETE CASCADE,
     team_id    BIGINT REFERENCES teams(id) ON DELETE CASCADE,
     role       TEXT NOT NULL,
     invited_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
     token_hash TEXT NOT NULL UNIQUE,
     accepted   BOOLEAN NOT NULL DEFAULT false,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     expires_at TIMESTAMPTZ NOT NULL,
     CHECK ((board_id IS NULL) <> (team_id IS NULL))
   );
   CREATE UNIQUE INDEX pending_invites_board_idx ON pending_invites (board_id, email) WHERE board_id IS NOT NULL;
   CREATE UNIQUE INDEX pending_invites_team_idx ON pending_invites (team_id, email) WHERE team_id IS NOT NULL;
   CREATE INDEX pending_invites_email_idx ON pending_invites (email);
   ALTER TABLE users ADD COLUMN locale TEXT;`);

// Migration 9: externe Anmeldung (Keycloak, LDAP, Kerberos) und zuletzt verwendete Vorlagen
MIGRATIONS.push(`CREATE TABLE user_identities (
     provider      TEXT NOT NULL,
     external_id   TEXT NOT NULL,
     user_id       BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
     last_login_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (provider, external_id)
   );
   CREATE INDEX user_identities_user_idx ON user_identities (user_id);
   ALTER TABLE users ADD COLUMN external_link_ok BOOLEAN NOT NULL DEFAULT false;
   ALTER TABLE users ADD COLUMN recent_templates JSONB NOT NULL DEFAULT '[]';
   ALTER TABLE sessions ADD COLUMN login_method TEXT NOT NULL DEFAULT 'local';`);

// Migration 10: Freigaben, Anbindung an Jira und Azure DevOps, zentrale Vorlagen
MIGRATIONS.push(`CREATE TABLE reviews (
     id         BIGSERIAL PRIMARY KEY,
     board_id   TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     element_id TEXT NOT NULL,
     note       TEXT NOT NULL DEFAULT '',
     due        TEXT NOT NULL DEFAULT '',
     created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     UNIQUE (board_id, element_id)
   );
   CREATE TABLE review_people (
     review_id    BIGINT NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
     user_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     decision     TEXT CHECK (decision IN ('approved', 'rejected')),
     comment      TEXT NOT NULL DEFAULT '',
     content_hash TEXT,
     decided_at   TIMESTAMPTZ,
     PRIMARY KEY (review_id, user_id)
   );
   ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
   ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('mention', 'reply', 'task', 'team_invite', 'review', 'review_result'));

   CREATE TABLE tracker_connections (
     id         BIGSERIAL PRIMARY KEY,
     kind       TEXT NOT NULL CHECK (kind IN ('jira', 'azure')),
     name       TEXT NOT NULL,
     base_url   TEXT NOT NULL,
     username   TEXT NOT NULL DEFAULT '',
     secret     TEXT NOT NULL,
     created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE TABLE board_trackers (
     board_id      TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
     connection_id BIGINT NOT NULL REFERENCES tracker_connections(id) ON DELETE CASCADE,
     query         TEXT NOT NULL,
     project       TEXT NOT NULL DEFAULT '',
     last_sync     TIMESTAMPTZ,
     last_error    TEXT NOT NULL DEFAULT '',
     created_by    BIGINT REFERENCES users(id) ON DELETE SET NULL
   );

   ALTER TABLE user_templates DROP CONSTRAINT user_templates_check;
   ALTER TABLE user_templates ADD COLUMN org BOOLEAN NOT NULL DEFAULT false;
   ALTER TABLE user_templates ADD CONSTRAINT user_templates_scope_check CHECK (num_nonnulls(owner_id, team_id) + org::int = 1);`);

// Migration 11: Benachrichtigung, wenn jemand ein Board teilt
MIGRATIONS.push(`ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
   ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('mention', 'reply', 'task', 'team_invite', 'review', 'review_result', 'board_shared'));`);

// Migration 12: Gaststufe „Beiträge“. Eigentum an Notizen steht bewusst nicht im Element und verschwindet mit dem Gastzugang.
MIGRATIONS.push(`ALTER TABLE guest_links DROP CONSTRAINT guest_links_role_check;
   ALTER TABLE guest_links ADD CONSTRAINT guest_links_role_check CHECK (role IN ('viewer', 'commenter', 'contributor'));
   CREATE TABLE element_owners (
     board_id   TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     element_id TEXT NOT NULL,
     user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     PRIMARY KEY (board_id, element_id)
   );
   CREATE INDEX element_owners_user_idx ON element_owners (user_id);`);

// Migration 13: Runden einer Prüfung bleiben beim erneuten Vorlegen erhalten, Benachrichtigung nennt das Ergebnis
MIGRATIONS.push(`ALTER TABLE reviews ADD COLUMN round INT NOT NULL DEFAULT 1;
   CREATE TABLE review_rounds (
     id        BIGSERIAL PRIMARY KEY,
     review_id BIGINT NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
     round     INT NOT NULL,
     note      TEXT NOT NULL DEFAULT '',
     closed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
     closed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     UNIQUE (review_id, round)
   );
   CREATE TABLE review_round_people (
     round_id   BIGINT NOT NULL REFERENCES review_rounds(id) ON DELETE CASCADE,
     user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     decision   TEXT CHECK (decision IN ('approved', 'rejected')),
     comment    TEXT NOT NULL DEFAULT '',
     decided_at TIMESTAMPTZ,
     PRIMARY KEY (round_id, user_id)
   );
   ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
   ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('mention', 'reply', 'task', 'team_invite', 'review', 'review_result', 'review_approved', 'review_rejected', 'board_shared'));`);

// Migration 14: Geheimnisse des Servers. Der erste Start legt sie an (lib/boards.js).
MIGRATIONS.push(`CREATE TABLE server_secrets (
     name  TEXT PRIMARY KEY,
     value TEXT NOT NULL
   );`);

// Migration 15: Gelöschte anonyme Beiträge bleiben auch über Neustarts anonym
MIGRATIONS.push(`CREATE TABLE anon_deleted (
     board_id   TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     element_id TEXT NOT NULL,
     deleted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (board_id, element_id)
   );`);

// Migration 16: Persönliche Auswahl der Formenpakete, leer = alle verfügbaren
MIGRATIONS.push(`ALTER TABLE users ADD COLUMN shape_packs_off JSONB NOT NULL DEFAULT '[]';`);

// Migration 17: Eigene Formenpakete der Administration. Die Zeichnungen sind schon bereinigt (lib/svg-clean.js).
MIGRATIONS.push(`CREATE TABLE shape_packs (
     id         TEXT PRIMARY KEY,
     name       TEXT NOT NULL,
     source     TEXT NOT NULL DEFAULT '',
     groups     JSONB NOT NULL DEFAULT '[]',
     version    INT NOT NULL DEFAULT 1,
     created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE TABLE shape_pack_icons (
     pack_id TEXT NOT NULL REFERENCES shape_packs(id) ON DELETE CASCADE,
     n       INT NOT NULL,
     name    TEXT NOT NULL,
     grp     INT NOT NULL DEFAULT 0,
     tags    TEXT NOT NULL DEFAULT '',
     drawing JSONB NOT NULL,
     bytes   INT NOT NULL DEFAULT 0,
     PRIMARY KEY (pack_id, n)
   );`);

// Migration 18: Zugriffsanfragen (offene Anfragen; entschiedene werden gelöscht) und Benachrichtigungen zu Anfragen und Besitzwechsel
MIGRATIONS.push(`CREATE TABLE access_requests (
     id         BIGSERIAL PRIMARY KEY,
     board_id   TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     role       TEXT NOT NULL CHECK (role IN ('viewer', 'commenter', 'editor')),
     message    TEXT NOT NULL DEFAULT '',
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     UNIQUE (board_id, user_id)
   );
   ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
   ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('mention', 'reply', 'task', 'team_invite', 'review', 'review_result', 'review_approved', 'review_rejected', 'board_shared',
     'board_owner', 'access_request', 'access_granted', 'access_denied'));`);

// Migration 19: Board-Chat mit Reaktionen und Lesestand, dazu die Benachrichtigungen aus dem Chat.
// Mit dem Konto entfällt die Zuordnung, Text und Name bleiben (wie bei Kommentaren). Der Index auf reply_to hält das Löschen großer Chats schnell.
MIGRATIONS.push(`CREATE TABLE board_chat (
     id         BIGSERIAL PRIMARY KEY,
     board_id   TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     user_id    BIGINT REFERENCES users(id) ON DELETE SET NULL,
     author     TEXT NOT NULL DEFAULT '',
     color      TEXT,
     text       TEXT NOT NULL DEFAULT '',
     mentions   JSONB NOT NULL DEFAULT '[]',
     reply_to   BIGINT REFERENCES board_chat(id) ON DELETE SET NULL,
     send_key   TEXT,
     rev        INT NOT NULL DEFAULT 1,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     edited_at  TIMESTAMPTZ,
     deleted_at TIMESTAMPTZ
   );
   CREATE INDEX board_chat_board_idx ON board_chat (board_id, id);
   CREATE INDEX board_chat_user_idx ON board_chat (user_id);
   CREATE INDEX board_chat_reply_idx ON board_chat (reply_to) WHERE reply_to IS NOT NULL;
   CREATE UNIQUE INDEX board_chat_send_idx ON board_chat (board_id, user_id, send_key) WHERE send_key IS NOT NULL;
   CREATE TABLE board_chat_reactions (
     message_id BIGINT NOT NULL REFERENCES board_chat(id) ON DELETE CASCADE,
     emoji      TEXT NOT NULL,
     user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     name       TEXT NOT NULL DEFAULT '',
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (message_id, emoji, user_id)
   );
   CREATE INDEX board_chat_reactions_user_idx ON board_chat_reactions (user_id);
   CREATE TABLE board_chat_reads (
     board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     user_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     last_id  BIGINT NOT NULL,
     PRIMARY KEY (board_id, user_id)
   );
   CREATE INDEX board_chat_reads_user_idx ON board_chat_reads (user_id);
   ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
   ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('mention', 'reply', 'task', 'team_invite', 'review', 'review_result', 'review_approved', 'review_rejected', 'board_shared',
     'board_owner', 'access_request', 'access_granted', 'access_denied', 'chat_mention', 'chat_reply'));
   CREATE INDEX notifications_chat_idx ON notifications (board_id, element_id) WHERE kind IN ('chat_mention', 'chat_reply');`);

// Migration 20: Persönliche Zugriffstokens für die öffentliche API. Nur der Hash; der Anfang (prefix) macht ein Token in Listen erkennbar.
MIGRATIONS.push(`CREATE TABLE api_tokens (
     id           BIGSERIAL PRIMARY KEY,
     user_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     name         TEXT NOT NULL,
     token_hash   TEXT NOT NULL UNIQUE,
     prefix       TEXT NOT NULL,
     scope        TEXT NOT NULL CHECK (scope IN ('read', 'write')),
     expires_at   TIMESTAMPTZ NOT NULL,
     created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
     last_used_at TIMESTAMPTZ
   );
   CREATE INDEX api_tokens_user ON api_tokens (user_id);`);

// Migration 21: Favoriten je Person, Schlagwörter am Board und archivierte Boards (schreibgeschützt, solange archived_at gesetzt ist)
MIGRATIONS.push(`CREATE TABLE board_favorites (
     user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     board_id   TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (user_id, board_id)
   );
   CREATE INDEX board_favorites_board_idx ON board_favorites (board_id);
   ALTER TABLE boards
     ADD COLUMN tags        TEXT[] NOT NULL DEFAULT '{}',
     ADD COLUMN archived_at TIMESTAMPTZ;`);

// Migration 22: Kennwort für Link-Freigabe und Gastlinks (nur der Hash), wer es eingegeben hat, Teilnehmendenverwaltung durch
// Bearbeitende und Einschränkung von Kopieren und Exportieren. Die Standardwerte lassen bestehende Boards, wie sie sind.
MIGRATIONS.push(`ALTER TABLE boards
     ADD COLUMN link_password   TEXT,
     ADD COLUMN editors_manage  BOOLEAN NOT NULL DEFAULT false,
     ADD COLUMN copy_policy     TEXT NOT NULL DEFAULT 'all' CHECK (copy_policy IN ('all', 'editors', 'owner'));
   ALTER TABLE guest_links ADD COLUMN password_hash TEXT;
   CREATE TABLE link_unlocks (
     board_id   TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (board_id, user_id)
   );
   CREATE INDEX link_unlocks_user ON link_unlocks (user_id);`);

// Migration 23: Bilder in Kommentaren und Kommentar-Threads folgen (leere Element-Kennung = alle Threads des Boards)
MIGRATIONS.push(`CREATE TABLE comment_images (
     board_id   TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     id         TEXT NOT NULL,
     mime       TEXT NOT NULL,
     size       INT NOT NULL,
     w          INT NOT NULL,
     h          INT NOT NULL,
     data       BYTEA NOT NULL,
     created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     sent        BOOLEAN NOT NULL DEFAULT false,
     loose_since TIMESTAMPTZ,
     PRIMARY KEY (board_id, id)
   );
   CREATE INDEX elements_comments_idx ON elements (board_id) WHERE data->>'type' = 'comment';
   CREATE INDEX comment_images_user ON comment_images (created_by);
   CREATE TABLE comment_follows (
     board_id   TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     element_id TEXT NOT NULL DEFAULT '',
     follow     BOOLEAN NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (board_id, user_id, element_id)
   );
   CREATE INDEX comment_follows_element ON comment_follows (board_id, element_id);
   CREATE INDEX comment_follows_user ON comment_follows (user_id);
   ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
   ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('mention', 'reply', 'task', 'team_invite', 'review', 'review_result', 'review_approved', 'review_rejected', 'board_shared',
     'board_owner', 'access_request', 'access_granted', 'access_denied', 'chat_mention', 'chat_reply', 'comment'));`);

// Migration 24: Suche in Board-Inhalten und gelöschte Elemente zum Wiederherstellen.
// Ein Trigger füllt bei jedem Speichern search (durchsuchbarer Text, klein geschrieben, ohne Bilddaten) und covers (verbirgt dieser Frame
// seinen Inhalt?). Vorhandene Zeilen trägt search.backfill() im laufenden Betrieb nach: Eine berechnete Spalte schriebe die ganze Tabelle
// samt aller Bilder neu. Der Trigger darf an keinem Inhalt scheitern, sonst ließe sich nichts speichern (jsonpath übergeht unpassende Formen).
MIGRATIONS.push(`ALTER TABLE elements ADD COLUMN search TEXT, ADD COLUMN covers BOOLEAN;
   CREATE FUNCTION elements_fill_search() RETURNS trigger LANGUAGE plpgsql AS $$
   DECLARE
     d JSONB := CASE WHEN jsonb_typeof(NEW.data) = 'object' THEN NEW.data - 'src' ELSE '{}' END;
   BEGIN
     NEW.covers := COALESCE(d->>'type' = 'frame' AND d->>'concealed' = 'true', false);
     NEW.search := lower(left(concat_ws(' ', d->>'title', d->>'text', d->>'description', d->>'label', d->>'assignee', d->>'status', d->>'name', d->>'alt',
       (SELECT string_agg(t #>> '{}', ' ') FROM jsonb_path_query(d, '$.thread[*].text') t),
       (SELECT string_agg(z #>> '{}', ' ') FROM jsonb_path_query(d, '$.cells[*][*]') z)), 200000));
     RETURN NEW;
   END $$;
   CREATE TRIGGER elements_search BEFORE INSERT OR UPDATE OF data, search ON elements FOR EACH ROW EXECUTE FUNCTION elements_fill_search();
   CREATE INDEX elements_covers_idx ON elements (board_id) WHERE covers IS NOT FALSE;
   CREATE TABLE deleted_elements (
     board_id   TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     id         TEXT NOT NULL,
     type       TEXT NOT NULL,
     data       JSONB NOT NULL,
     owner_id   BIGINT REFERENCES users(id) ON DELETE SET NULL,
     concealed  BOOLEAN NOT NULL DEFAULT false,
     attached   BOOLEAN NOT NULL DEFAULT false,
     deleted_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
     deleted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (board_id, id)
   );
   CREATE INDEX deleted_elements_at ON deleted_elements (deleted_at);
   CREATE INDEX deleted_elements_owner ON deleted_elements (owner_id);
   CREATE INDEX deleted_elements_by ON deleted_elements (deleted_by);`);

// Migration 25: Board-Änderungen abonnieren und mehrere Zuständige je Karte.
// checked_at: bis hierhin gemeldet; pending_since: seit wann Neues auf die Meldung wartet; mailed_at/mailed_upto: letzte E-Mail und bis zu welcher Änderung sie reichte. Der Suchtext kennt jetzt
// auch weitere Zuständige; ältere Karten haben keine, nachzutragen ist nichts.
MIGRATIONS.push(`CREATE TABLE board_follows (
     board_id    TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
     checked_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
     pending_since TIMESTAMPTZ,
     mailed_at   TIMESTAMPTZ,
     mailed_upto TIMESTAMPTZ,
     PRIMARY KEY (board_id, user_id)
   );
   CREATE INDEX board_follows_user ON board_follows (user_id);
   ALTER TABLE users ADD COLUMN change_mail TEXT NOT NULL DEFAULT 'day' CHECK (change_mail IN ('hour', 'day', 'off'));
   ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
   ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('mention', 'reply', 'task', 'team_invite', 'review', 'review_result', 'review_approved', 'review_rejected', 'board_shared',
     'board_owner', 'access_request', 'access_granted', 'access_denied', 'chat_mention', 'chat_reply', 'comment', 'board_changes'));
   CREATE OR REPLACE FUNCTION elements_fill_search() RETURNS trigger LANGUAGE plpgsql AS $$
   DECLARE
     d JSONB := CASE WHEN jsonb_typeof(NEW.data) = 'object' THEN NEW.data - 'src' ELSE '{}' END;
   BEGIN
     NEW.covers := COALESCE(d->>'type' = 'frame' AND d->>'concealed' = 'true', false);
     NEW.search := lower(left(concat_ws(' ', d->>'title', d->>'text', d->>'description', d->>'label', d->>'assignee', d->>'status', d->>'name', d->>'alt',
       (SELECT string_agg(p #>> '{}', ' ') FROM jsonb_path_query(d, '$.coAssignees[*].name') p),
       (SELECT string_agg(t #>> '{}', ' ') FROM jsonb_path_query(d, '$.thread[*].text') t),
       (SELECT string_agg(z #>> '{}', ' ') FROM jsonb_path_query(d, '$.cells[*][*]') z)), 200000));
     RETURN NEW;
   END $$;`);

// Migration 26: Welche Tickets auf ein Board kommen, bestimmt nur noch die Administration. Was andere früher verbunden haben, ruht bis zur Freigabe.
MIGRATIONS.push(`ALTER TABLE board_trackers ADD COLUMN approved BOOLEAN NOT NULL DEFAULT false;
   UPDATE board_trackers t SET approved = true FROM users u WHERE u.id = t.created_by AND u.role = 'admin';`);

// Migration 27: Mitbesitzer, letzte Nutzung einer Link-Freigabe, Sprechernotizen
// Bestehende Freigaben gelten mit dem Update als gerade genutzt. orphan_since: Der Frame dazu ist seit diesem Zeitpunkt gelöscht.
// restricted: Er wurde in einem verborgenen Bereich gelöscht, die Notiz bleibt der Moderation vorbehalten.
MIGRATIONS.push(`ALTER TABLE board_members DROP CONSTRAINT board_members_role_check;
   ALTER TABLE board_members ADD CONSTRAINT board_members_role_check CHECK (role IN ('owner', 'editor', 'commenter', 'viewer'));
   ALTER TABLE boards ADD COLUMN link_used_at TIMESTAMPTZ NOT NULL DEFAULT now();
   CREATE TABLE slide_notes (
     board_id     TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     element_id   TEXT NOT NULL,
     text         TEXT NOT NULL,
     rev          INT NOT NULL DEFAULT 1,
     orphan_since TIMESTAMPTZ,
     restricted   BOOLEAN NOT NULL DEFAULT false,
     PRIMARY KEY (board_id, element_id)
   );`);

// Migration 28: Werte eigener Kartenfelder gehören zum durchsuchbaren Text. Bestehende Karten haben noch keine, nachzutragen ist nichts.
MIGRATIONS.push(`CREATE OR REPLACE FUNCTION elements_fill_search() RETURNS trigger LANGUAGE plpgsql AS $$
   DECLARE
     d JSONB := CASE WHEN jsonb_typeof(NEW.data) = 'object' THEN NEW.data - 'src' ELSE '{}' END;
   BEGIN
     NEW.covers := COALESCE(d->>'type' = 'frame' AND d->>'concealed' = 'true', false);
     NEW.search := lower(left(concat_ws(' ', d->>'title', d->>'text', d->>'description', d->>'label', d->>'assignee', d->>'status', d->>'name', d->>'alt',
       (SELECT string_agg(p #>> '{}', ' ') FROM jsonb_path_query(d, '$.coAssignees[*].name') p),
       (SELECT string_agg(f.value, ' ') FROM jsonb_each_text(CASE WHEN d->>'type' = 'card' THEN d ELSE '{}' END) f WHERE f.key ~ '^cf_[a-z0-9]{4,12}$'),
       (SELECT string_agg(t #>> '{}', ' ') FROM jsonb_path_query(d, '$.thread[*].text') t),
       (SELECT string_agg(z #>> '{}', ' ') FROM jsonb_path_query(d, '$.cells[*][*]') z)), 200000));
     RETURN NEW;
   END $$;`);

// Migration 29: Einbettungen zum Ansehen (Kennung nur als Hash) und Konferenz zum Board (Adresse oder „room:<zufällig>“)
MIGRATIONS.push(`CREATE TABLE board_embeds (
     id         BIGSERIAL PRIMARY KEY,
     board_id   TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     token_hash TEXT NOT NULL UNIQUE,
     frame_id   TEXT,
     label      TEXT,
     created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     expires_at TIMESTAMPTZ,
     revoked_at TIMESTAMPTZ,
     used_at    TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE INDEX board_embeds_board_idx ON board_embeds (board_id);
   ALTER TABLE boards ADD COLUMN conference TEXT;`);

// Migration 30: Teams per E-Mail-Domain und Einladungslink, Zeitpunkt der letzten Tätigkeit je Sitzung
// Bestehende Sitzungen gelten mit dem Update als gerade benutzt. team_left: ausgetreten oder entfernt, damit niemand automatisch zurückkehrt.
MIGRATIONS.push(`ALTER TABLE sessions ADD COLUMN active_at TIMESTAMPTZ NOT NULL DEFAULT now();
   CREATE TABLE team_domains (
     team_id    BIGINT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
     domain     TEXT NOT NULL,
     created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (team_id, domain)
   );
   CREATE INDEX team_domains_domain_idx ON team_domains (domain);
   CREATE TABLE team_left (
     team_id BIGINT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
     user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     removed BOOLEAN NOT NULL,
     left_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (team_id, user_id)
   );
   CREATE TABLE team_links (
     id         BIGSERIAL PRIMARY KEY,
     team_id    BIGINT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
     token_hash TEXT NOT NULL UNIQUE,
     created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     expires_at TIMESTAMPTZ NOT NULL,
     max_uses   INT NOT NULL,
     uses       INT NOT NULL DEFAULT 0,
     revoked_at TIMESTAMPTZ
   );
   CREATE INDEX team_links_team_idx ON team_links (team_id);`);

// Migration 31: Beschreibung, Symbol und Status eines Boards, Ansicht der Übersicht je Person, Angaben zu Vorlagen, Vorlagenlinks
// Ein Vorlagenlink gilt nur, solange die Person, die ihn erstellt hat, Besitzer oder Mitbesitzer des Boards ist. Die Trigger widerrufen ihn mit
// dem Verlust dieses Rechts endgültig, auf welchem Weg auch immer es endet: Käme das Recht zurück, lebte der Link sonst mit auf.
MIGRATIONS.push(`ALTER TABLE boards ADD COLUMN description TEXT NOT NULL DEFAULT '', ADD COLUMN icon TEXT NOT NULL DEFAULT '',
     ADD COLUMN status TEXT CHECK (status IN ('draft', 'review', 'approved', 'done', 'outdated'));
   ALTER TABLE users ADD COLUMN dash_prefs JSONB NOT NULL DEFAULT '{}';
   ALTER TABLE user_templates ADD COLUMN lang TEXT NOT NULL DEFAULT '', ADD COLUMN tags TEXT[] NOT NULL DEFAULT '{}', ADD COLUMN featured BOOLEAN NOT NULL DEFAULT false;
   CREATE TABLE template_links (
     id         BIGSERIAL PRIMARY KEY,
     board_id   TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     token_hash TEXT NOT NULL UNIQUE,
     created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     expires_at TIMESTAMPTZ NOT NULL,
     max_uses   INT NOT NULL,
     uses       INT NOT NULL DEFAULT 0,
     revoked_at TIMESTAMPTZ
   );
   CREATE INDEX template_links_board_idx ON template_links (board_id);
   CREATE INDEX template_links_creator_idx ON template_links (created_by);
   CREATE FUNCTION template_link_owner(board TEXT, person BIGINT) RETURNS boolean LANGUAGE sql STABLE AS $$
     SELECT EXISTS (SELECT 1 FROM users x JOIN boards b ON b.id = board WHERE x.id = person AND x.status = 'active' AND (x.role = 'admin' OR b.owner_id = x.id
       OR EXISTS (SELECT 1 FROM board_members m WHERE m.board_id = b.id AND m.user_id = x.id AND m.role = 'owner')))
   $$;
   CREATE FUNCTION template_links_prune() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
     IF TG_TABLE_NAME = 'users' THEN
       UPDATE template_links SET revoked_at = now() WHERE created_by = OLD.id AND revoked_at IS NULL AND NOT template_link_owner(board_id, created_by);
     ELSIF TG_TABLE_NAME = 'boards' THEN
       UPDATE template_links SET revoked_at = now() WHERE board_id = OLD.id AND revoked_at IS NULL AND NOT template_link_owner(board_id, created_by);
     ELSE
       UPDATE template_links SET revoked_at = now() WHERE board_id = OLD.board_id AND created_by = OLD.user_id AND revoked_at IS NULL AND NOT template_link_owner(board_id, created_by);
     END IF;
     RETURN NULL;
   END $$;
   CREATE TRIGGER template_links_users AFTER UPDATE OF role, status ON users FOR EACH ROW EXECUTE FUNCTION template_links_prune();
   CREATE TRIGGER template_links_boards AFTER UPDATE OF owner_id ON boards FOR EACH ROW EXECUTE FUNCTION template_links_prune();
   CREATE TRIGGER template_links_members AFTER UPDATE OF role OR DELETE ON board_members FOR EACH ROW EXECUTE FUNCTION template_links_prune();`);

// Migration 32: Kommentare anheften und als ungelesen kennzeichnen (je Person), Profilbild und Kurzbeschreibung, Prüfungen mit Auflagen, Sperre und Mahnung
// Profilbilder liegen in einer eigenen Tabelle: Die Zeile eines Kontos wird bei jeder Anfrage gelesen.
MIGRATIONS.push(`CREATE TABLE comment_marks (
     board_id   TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     element_id TEXT NOT NULL,
     pinned     BOOLEAN NOT NULL DEFAULT false,
     unread     BOOLEAN NOT NULL DEFAULT false,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (board_id, user_id, element_id)
   );
   CREATE INDEX comment_marks_user_idx ON comment_marks (user_id);
   ALTER TABLE users ADD COLUMN bio TEXT NOT NULL DEFAULT '';
   CREATE TABLE user_avatars (
     user_id    BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
     rev        TEXT NOT NULL,
     mime       TEXT NOT NULL CHECK (mime IN ('image/png', 'image/jpeg')),
     data       BYTEA NOT NULL,
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   ALTER TABLE reviews ADD COLUMN locked BOOLEAN NOT NULL DEFAULT false, ADD COLUMN reminded_at TIMESTAMPTZ;
   UPDATE reviews SET reminded_at = now() WHERE due <> '' AND due < to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD');
   ALTER TABLE review_people DROP CONSTRAINT review_people_decision_check;
   ALTER TABLE review_people ADD CONSTRAINT review_people_decision_check CHECK (decision IN ('approved', 'changes', 'rejected'));
   ALTER TABLE review_round_people DROP CONSTRAINT review_round_people_decision_check;
   ALTER TABLE review_round_people ADD CONSTRAINT review_round_people_decision_check CHECK (decision IN ('approved', 'changes', 'rejected'));
   ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
   ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('mention', 'reply', 'task', 'team_invite', 'review', 'review_result', 'review_approved', 'review_rejected', 'board_shared',
     'board_owner', 'access_request', 'access_granted', 'access_denied', 'chat_mention', 'chat_reply', 'comment', 'board_changes', 'mention_all', 'mention_text', 'review_changes', 'review_due'));`);

// Migration 33: Eigene Formen von Personen und Teams (Zeichnungen bereinigt wie bei Migration 17), Voreinstellungen der Werkzeuge
MIGRATIONS.push(`CREATE TABLE own_shape_packs (
     id         TEXT PRIMARY KEY,
     user_id    BIGINT REFERENCES users(id) ON DELETE CASCADE,
     team_id    BIGINT REFERENCES teams(id) ON DELETE CASCADE,
     name       TEXT NOT NULL,
     source     TEXT NOT NULL DEFAULT '',
     version    INT NOT NULL DEFAULT 1,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     CONSTRAINT own_shape_packs_owner CHECK ((user_id IS NULL) <> (team_id IS NULL))
   );
   CREATE INDEX own_shape_packs_user_idx ON own_shape_packs (user_id);
   CREATE INDEX own_shape_packs_team_idx ON own_shape_packs (team_id);
   CREATE TABLE own_shapes (
     pack_id TEXT NOT NULL REFERENCES own_shape_packs(id) ON DELETE CASCADE,
     n       INT NOT NULL,
     name    TEXT NOT NULL,
     drawing JSONB NOT NULL,
     bytes   INT NOT NULL,
     added_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
     PRIMARY KEY (pack_id, n)
   );
   CREATE INDEX own_shapes_added_by_idx ON own_shapes (added_by);
   CREATE TABLE tool_presets (
     id         BIGSERIAL PRIMARY KEY,
     user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     tool       TEXT NOT NULL,
     name       TEXT NOT NULL,
     settings   JSONB NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE INDEX tool_presets_user_idx ON tool_presets (user_id);`);

// Migration 34: Vertraulichkeitsstufen, externe Teammitglieder, Statusmeldungen je Board, Anwesenheit im Aktivitätsfeed
// Die Grenzen einer Stufe setzen Trigger durch, auf welchem Weg auch immer sich ein Board ändert oder ein Link entsteht: Eine Route, die sie
// vergisst, kann sie nicht umgehen. Ein höherer Platz (position) heißt vertraulicher. Ein verbotener Link gilt sofort als widerrufen.
MIGRATIONS.push(`CREATE TABLE board_classes (
     id         BIGSERIAL PRIMARY KEY,
     name       TEXT NOT NULL,
     color      TEXT NOT NULL,
     position   INT NOT NULL,
     is_default BOOLEAN NOT NULL DEFAULT false,
     no_links   BOOLEAN NOT NULL DEFAULT false,
     no_guests  BOOLEAN NOT NULL DEFAULT false,
     no_copy    BOOLEAN NOT NULL DEFAULT false,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE UNIQUE INDEX board_classes_default_idx ON board_classes (is_default) WHERE is_default;
   ALTER TABLE boards ADD COLUMN class_id BIGINT REFERENCES board_classes(id) ON DELETE SET NULL;
   CREATE INDEX boards_class_idx ON boards (class_id);
   CREATE FUNCTION board_class_limits() RETURNS trigger LANGUAGE plpgsql AS $$
   DECLARE k board_classes%ROWTYPE;
   BEGIN
     IF TG_OP = 'INSERT' AND NEW.class_id IS NULL THEN
       -- Wechselt der Standard gerade, liefert die Abfrage nach dem Warten nichts: dann mit dem neuen noch einmal
       LOOP
         SELECT id INTO NEW.class_id FROM board_classes WHERE is_default FOR SHARE;
         EXIT WHEN FOUND OR NOT EXISTS (SELECT 1 FROM board_classes WHERE is_default);
       END LOOP;
     END IF;
     IF NEW.class_id IS NOT NULL THEN
       SELECT * INTO k FROM board_classes WHERE id = NEW.class_id FOR SHARE;
       IF NOT FOUND THEN RAISE EXCEPTION 'board class is gone' USING ERRCODE = 'serialization_failure'; END IF;
       IF k.no_links THEN NEW.link_access := 'private'; END IF;
       IF k.no_copy THEN NEW.copy_policy := 'owner'; END IF;
     END IF;
     RETURN NEW;
   END $$;
   CREATE TRIGGER boards_class_limits BEFORE INSERT OR UPDATE OF class_id, link_access, copy_policy ON boards FOR EACH ROW EXECUTE FUNCTION board_class_limits();
   CREATE FUNCTION board_class_forbids(p_board TEXT, p_kind TEXT) RETURNS boolean LANGUAGE sql STABLE AS $$
     SELECT EXISTS (SELECT 1 FROM boards b JOIN board_classes k ON k.id = b.class_id WHERE b.id = p_board
       AND CASE p_kind WHEN 'guest_links' THEN k.no_guests WHEN 'board_embeds' THEN k.no_links OR k.no_guests WHEN 'template_links' THEN k.no_links OR k.no_copy ELSE false END)
   $$;
   CREATE FUNCTION board_class_links() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
     PERFORM 1 FROM boards WHERE id = NEW.board_id FOR SHARE;
     PERFORM 1 FROM board_classes k WHERE k.id = (SELECT class_id FROM boards WHERE id = NEW.board_id) FOR SHARE;
     IF NEW.revoked_at IS NULL AND board_class_forbids(NEW.board_id, TG_TABLE_NAME) THEN NEW.revoked_at := now(); END IF;
     RETURN NEW;
   END $$;
   CREATE TRIGGER guest_links_class BEFORE INSERT ON guest_links FOR EACH ROW EXECUTE FUNCTION board_class_links();
   CREATE TRIGGER board_embeds_class BEFORE INSERT ON board_embeds FOR EACH ROW EXECUTE FUNCTION board_class_links();
   CREATE TRIGGER template_links_class BEFORE INSERT ON template_links FOR EACH ROW EXECUTE FUNCTION board_class_links();

   ALTER TABLE team_members DROP CONSTRAINT team_members_role_check;
   ALTER TABLE team_members ADD CONSTRAINT team_members_role_check CHECK (role IN ('admin', 'member', 'external'));
   ALTER TABLE team_invitations DROP CONSTRAINT team_invitations_role_check;
   ALTER TABLE team_invitations ADD CONSTRAINT team_invitations_role_check CHECK (role IN ('admin', 'member', 'external'));

   CREATE TABLE board_news (
     id         BIGSERIAL PRIMARY KEY,
     board_id   TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     user_id    BIGINT REFERENCES users(id) ON DELETE SET NULL,
     text       TEXT NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE INDEX board_news_board_idx ON board_news (board_id, created_at DESC);
   CREATE INDEX board_news_user_idx ON board_news (user_id);
   -- Aktivitätsfeed: die neuesten über alle Boards, von hinten gelesen bis genug zur Person gehören
   CREATE INDEX board_news_created_idx ON board_news (created_at DESC, id DESC);
   CREATE INDEX boards_created_idx ON boards (created_at DESC);
   ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
   ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('mention', 'reply', 'task', 'team_invite', 'review', 'review_result', 'review_approved', 'review_rejected', 'board_shared',
     'board_owner', 'access_request', 'access_granted', 'access_denied', 'chat_mention', 'chat_reply', 'comment', 'board_changes', 'mention_all', 'mention_text', 'review_changes', 'review_due', 'board_news'));
   ALTER TABLE users ADD COLUMN feed_presence BOOLEAN NOT NULL DEFAULT true;`);

// Migration 35: Ton und Video, Sprachnachrichten, Vorlagen für ganze Bereiche, Rückseiten in der Suche
// Dateien liegen künftig unverpackt: Nur so liest die Datenbank für einen Teilbereich einer Aufnahme nicht jedes Mal alles davor mit. Bestehende
// Zeilen bleiben, wie sie sind, und lassen sich ebenso lesen. Sprachnachrichten teilen sich mit den Bildern in Kommentaren Tabelle, Kontingent und
// Aufräumen; duration_ms kennzeichnet sie. Der Suchtext vorhandener Wendekarten wird nachgetragen, ohne große Zeilen (Bilder) zu entpacken.
MIGRATIONS.push(`ALTER TABLE board_files ALTER COLUMN data SET STORAGE EXTERNAL;
   ALTER TABLE comment_images ADD COLUMN duration_ms INT;
   CREATE TABLE area_templates (
     id          BIGSERIAL PRIMARY KEY,
     name        TEXT NOT NULL,
     description TEXT NOT NULL DEFAULT '',
     icon        TEXT NOT NULL DEFAULT '',
     owner_id    BIGINT REFERENCES users(id) ON DELETE CASCADE,
     team_id     BIGINT REFERENCES teams(id) ON DELETE CASCADE,
     boards      JSONB NOT NULL,
     board_names TEXT[] NOT NULL DEFAULT '{}',
     board_count INT NOT NULL DEFAULT 0,
     size        BIGINT NOT NULL DEFAULT 0,
     created_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
     created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
     CHECK (num_nonnulls(owner_id, team_id) = 1)
   );
   CREATE INDEX area_templates_owner_idx ON area_templates (owner_id);
   CREATE INDEX area_templates_team_idx ON area_templates (team_id);
   CREATE INDEX area_templates_creator_idx ON area_templates (created_by);
   CREATE OR REPLACE FUNCTION elements_fill_search() RETURNS trigger LANGUAGE plpgsql AS $$
   DECLARE
     d JSONB := CASE WHEN jsonb_typeof(NEW.data) = 'object' THEN NEW.data - 'src' ELSE '{}' END;
   BEGIN
     NEW.covers := COALESCE(d->>'type' = 'frame' AND d->>'concealed' = 'true', false);
     NEW.search := lower(left(concat_ws(' ', d->>'title', d->>'text', CASE WHEN d->>'type' = 'sticky' THEN d->>'back' END, d->>'description', d->>'label', d->>'assignee', d->>'status', d->>'name', d->>'alt',
       (SELECT string_agg(p #>> '{}', ' ') FROM jsonb_path_query(d, '$.coAssignees[*].name') p),
       (SELECT string_agg(f.value, ' ') FROM jsonb_each_text(CASE WHEN d->>'type' = 'card' THEN d ELSE '{}' END) f WHERE f.key ~ '^cf_[a-z0-9]{4,12}$'),
       (SELECT string_agg(t #>> '{}', ' ') FROM jsonb_path_query(d, '$.thread[*].text') t),
       (SELECT string_agg(z #>> '{}', ' ') FROM jsonb_path_query(d, '$.cells[*][*]') z)), 200000));
     RETURN NEW;
   END $$;
   UPDATE elements SET search = '' WHERE pg_column_size(data) < 65536 AND data ? 'back';`);

// Migration 36: Board auf einem Display zeigen und Notizfeld zum Board
// display_codes: Kopplungscode, wenige Minuten gültig. Code und Geheimnis des Geräts stehen nur als Hash darin.
// board_displays: gekoppelte Displays, immer befristet. Die Grenzen der Vertraulichkeitsstufe setzt derselbe Trigger durch wie bei Einbettungen;
// archiviert oder gelöscht beendet alle Displays des Boards endgültig, gleich auf welchem Weg es geschieht. end_reason nennt den Anlass (leer:
// Vertraulichkeitsstufe), logged, ob das Ende schon im Sicherheitsprotokoll steht.
// board_notes nennt bewusst niemanden: Das Feld gehört allen, die das Board bearbeiten, und bleibt auch im Inkognito-Modus benutzbar.
// saves: zufällige Kennungen der letzten Speicherungen, ohne Bezug zu einer Person. An ihnen erkennt ein Browser nach einer verlorenen Antwort, ob
// seine Änderung angekommen ist.
MIGRATIONS.push(`CREATE TABLE display_codes (
     code_hash   TEXT PRIMARY KEY,
     device_hash TEXT NOT NULL UNIQUE,
     expires_at  TIMESTAMPTZ NOT NULL
   );
   CREATE INDEX display_codes_expires_idx ON display_codes (expires_at);
   CREATE TABLE board_displays (
     id         BIGSERIAL PRIMARY KEY,
     board_id   TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     token_hash TEXT NOT NULL UNIQUE,
     label      TEXT,
     created_by BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     expires_at TIMESTAMPTZ NOT NULL,
     revoked_at TIMESTAMPTZ,
     end_reason TEXT,
     logged     BOOLEAN NOT NULL DEFAULT false
   );
   CREATE INDEX board_displays_board_idx ON board_displays (board_id);
   CREATE INDEX board_displays_creator_idx ON board_displays (created_by);
   CREATE OR REPLACE FUNCTION board_class_forbids(p_board TEXT, p_kind TEXT) RETURNS boolean LANGUAGE sql STABLE AS $$
     SELECT EXISTS (SELECT 1 FROM boards b JOIN board_classes k ON k.id = b.class_id WHERE b.id = p_board
       AND CASE p_kind WHEN 'guest_links' THEN k.no_guests WHEN 'board_embeds' THEN k.no_links OR k.no_guests WHEN 'board_displays' THEN k.no_links OR k.no_guests
         WHEN 'template_links' THEN k.no_links OR k.no_copy ELSE false END)
   $$;
   CREATE TRIGGER board_displays_class BEFORE INSERT ON board_displays FOR EACH ROW EXECUTE FUNCTION board_class_links();
   CREATE FUNCTION board_displays_end() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
     UPDATE board_displays SET revoked_at = now(), end_reason = CASE WHEN NEW.deleted_at IS NOT NULL THEN 'deleted' ELSE 'archived' END WHERE board_id = NEW.id AND revoked_at IS NULL;
     RETURN NULL;
   END $$;
   CREATE TRIGGER boards_end_displays AFTER UPDATE OF archived_at, deleted_at ON boards FOR EACH ROW
     WHEN (NEW.archived_at IS NOT NULL OR NEW.deleted_at IS NOT NULL) EXECUTE FUNCTION board_displays_end();
   CREATE TABLE board_notes (
     board_id   TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
     text       TEXT NOT NULL DEFAULT '',
     runs       JSONB NOT NULL DEFAULT '[]',
     rev        INT NOT NULL DEFAULT 1,
     saves      TEXT[] NOT NULL DEFAULT '{}',
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
   );`);

// Migration 37: Dateien aus Nextcloud und WebDAV
// cloud_servers: von der Administration eingetragen. Die Adresse ändert sich nie: Zugangsdaten gelten nur für den Server, für den sie eingegeben wurden.
// cloud_accounts: Zugangsdaten je Person, verschlüsselt mit einem Schlüssel außerhalb der Datenbank (lib/secret-box.js). Sie gehen mit dem Konto und
// mit dem Server.
MIGRATIONS.push(`CREATE TABLE cloud_servers (
     id         BIGSERIAL PRIMARY KEY,
     kind       TEXT NOT NULL CHECK (kind IN ('nextcloud', 'webdav')),
     name       TEXT NOT NULL,
     base_url   TEXT NOT NULL UNIQUE,
     internal   BOOLEAN NOT NULL DEFAULT false,
     created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE TABLE cloud_accounts (
     user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     server_id  BIGINT NOT NULL REFERENCES cloud_servers(id) ON DELETE CASCADE,
     secret     TEXT NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (user_id, server_id)
   );
   CREATE INDEX cloud_servers_creator_idx ON cloud_servers (created_by);
   CREATE INDEX cloud_accounts_server_idx ON cloud_accounts (server_id);`);

// Migration 38: Zugangsdaten verschlüsselt ablegen (lib/credentials.js) und Aufbewahrungspflicht (lib/legal-hold.js)
// sealed: Der Wert daneben ist verschlüsselt. Bestehende Zeilen verschlüsselt der Start, sobald es einen Schlüssel gibt.
//
// legal_holds: je Anlass und Ziel eine Zeile, Ziel ist ein Board oder eine Person. Sie bleibt nach dem Aufheben als Nachweis stehen.
// legal_hold_boards: welche Boards erfasst sind. Bei Personen alle, die ihnen gehören oder auf denen sie Mitglied sind, fortlaufend ergänzt; ein Board
//   bleibt erfasst, auch wenn die Person es abgibt oder verlässt. captured_at: Der Stand zu Beginn ist festgehalten (Arten start… in legal_archive).
// legal_archive: was auf einem erfassten Board gelöscht wird, geht als Kopie hierher, bevor es verschwindet. Für alle auf dem Board ändert sich nichts.
//   Von Notizen, die überschrieben werden, bleibt die bisherige Fassung, wenn eine Speicherung sie leert oder auf weniger als die Hälfte kürzt, sonst
//   höchstens alle zehn Minuten eine: Beim Tippen speichert der Browser laufend.
// board_held: gilt gerade. board_kept: auch noch sieben Tage nach dem Aufheben, damit ein Versehen nicht sofort etwas löscht.
// Fehlerkennungen: VB001 Board, VB002 Konto, VB003 Aufbewahrung selbst. Die CHECK-Bedingung fängt eine Person ab, die gelöscht wird, während jemand sie
// gerade unter Aufbewahrung stellt: ON DELETE SET NULL verletzte sie.
MIGRATIONS.push(`ALTER TABLE tracker_connections ADD COLUMN sealed BOOLEAN NOT NULL DEFAULT false;
   ALTER TABLE webhooks ADD COLUMN sealed BOOLEAN NOT NULL DEFAULT false;

   CREATE TABLE legal_holds (
     id          BIGSERIAL PRIMARY KEY,
     label       TEXT NOT NULL,
     target      TEXT NOT NULL CHECK (target IN ('board', 'user')),
     user_id     BIGINT REFERENCES users(id) ON DELETE SET NULL,
     target_name TEXT NOT NULL DEFAULT '',
     created_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
     started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
     ended_by    BIGINT REFERENCES users(id) ON DELETE SET NULL,
     ended_at    TIMESTAMPTZ,
     CONSTRAINT legal_holds_person_check CHECK (target <> 'user' OR user_id IS NOT NULL OR ended_at IS NOT NULL)
   );
   CREATE INDEX legal_holds_user_idx ON legal_holds (user_id);
   CREATE INDEX legal_holds_creator_idx ON legal_holds (created_by);
   CREATE INDEX legal_holds_ender_idx ON legal_holds (ended_by);
   CREATE TABLE legal_hold_boards (
     hold_id  BIGINT NOT NULL REFERENCES legal_holds(id) ON DELETE CASCADE,
     board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     captured_at TIMESTAMPTZ,
     PRIMARY KEY (board_id, hold_id)
   );
   CREATE INDEX legal_hold_boards_hold_idx ON legal_hold_boards (hold_id);
   CREATE INDEX legal_hold_boards_pending_idx ON legal_hold_boards (added_at) WHERE captured_at IS NULL;
   CREATE TABLE legal_archive (
     id         BIGSERIAL PRIMARY KEY,
     board_id   TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     kind       TEXT NOT NULL,
     ref        TEXT NOT NULL,
     digest     TEXT NOT NULL,
     meta       JSONB NOT NULL,
     content    BYTEA,
     removed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     UNIQUE (board_id, kind, ref, digest)
   );
   ALTER TABLE legal_archive ALTER COLUMN content SET STORAGE EXTERNAL;

   CREATE FUNCTION board_held(p_board TEXT) RETURNS boolean LANGUAGE sql STABLE AS $$
     SELECT EXISTS (SELECT 1 FROM legal_hold_boards hb JOIN legal_holds h ON h.id = hb.hold_id WHERE hb.board_id = p_board AND h.ended_at IS NULL)
   $$;
   CREATE FUNCTION board_kept(p_board TEXT) RETURNS boolean LANGUAGE sql STABLE AS $$
     SELECT EXISTS (SELECT 1 FROM legal_hold_boards hb JOIN legal_holds h ON h.id = hb.hold_id
       WHERE hb.board_id = p_board AND (h.ended_at IS NULL OR h.ended_at > now() - interval '7 days'))
   $$;

   CREATE FUNCTION legal_hold_guard() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
     IF TG_TABLE_NAME = 'boards' THEN
       IF board_held(OLD.id) THEN RAISE EXCEPTION 'board is under legal hold' USING ERRCODE = 'VB001'; END IF;
     ELSIF TG_TABLE_NAME = 'users' THEN
       IF EXISTS (SELECT 1 FROM legal_holds WHERE user_id = OLD.id AND ended_at IS NULL) THEN RAISE EXCEPTION 'account is under legal hold' USING ERRCODE = 'VB002'; END IF;
     ELSIF TG_TABLE_NAME = 'legal_holds' THEN
       IF OLD.ended_at IS NULL THEN RAISE EXCEPTION 'legal hold is active' USING ERRCODE = 'VB003'; END IF;
     ELSIF TG_TABLE_NAME = 'legal_hold_boards' THEN
       IF EXISTS (SELECT 1 FROM legal_holds WHERE id = OLD.hold_id AND ended_at IS NULL) THEN RAISE EXCEPTION 'legal hold is active' USING ERRCODE = 'VB003'; END IF;
     ELSIF board_held(OLD.board_id) THEN
       RAISE EXCEPTION 'legal hold is active' USING ERRCODE = 'VB003';
     END IF;
     RETURN OLD;
   END $$;
   CREATE TRIGGER boards_legal_hold BEFORE DELETE ON boards FOR EACH ROW EXECUTE FUNCTION legal_hold_guard();
   CREATE TRIGGER users_legal_hold BEFORE DELETE ON users FOR EACH ROW EXECUTE FUNCTION legal_hold_guard();
   CREATE TRIGGER legal_holds_guard BEFORE DELETE ON legal_holds FOR EACH ROW EXECUTE FUNCTION legal_hold_guard();
   CREATE TRIGGER legal_hold_boards_guard BEFORE DELETE ON legal_hold_boards FOR EACH ROW EXECUTE FUNCTION legal_hold_guard();
   CREATE TRIGGER legal_archive_guard BEFORE DELETE ON legal_archive FOR EACH ROW EXECUTE FUNCTION legal_hold_guard();

   CREATE FUNCTION legal_hold_extend() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
     IF TG_TABLE_NAME = 'boards' THEN
       INSERT INTO legal_hold_boards (hold_id, board_id) SELECT id, NEW.id FROM legal_holds WHERE user_id = NEW.owner_id AND ended_at IS NULL ON CONFLICT DO NOTHING;
     ELSE
       INSERT INTO legal_hold_boards (hold_id, board_id) SELECT id, NEW.board_id FROM legal_holds WHERE user_id = NEW.user_id AND ended_at IS NULL ON CONFLICT DO NOTHING;
     END IF;
     RETURN NULL;
   END $$;
   CREATE TRIGGER boards_legal_extend AFTER INSERT OR UPDATE OF owner_id ON boards FOR EACH ROW EXECUTE FUNCTION legal_hold_extend();
   CREATE TRIGGER board_members_legal_extend AFTER INSERT ON board_members FOR EACH ROW EXECUTE FUNCTION legal_hold_extend();

   CREATE FUNCTION legal_thread_lost(p_old JSONB, p_new JSONB) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
     SELECT EXISTS (
       SELECT v - 'reactions' FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_old) = 'array' THEN p_old ELSE '[]' END) o(v) WHERE jsonb_typeof(v) = 'object'
       EXCEPT SELECT v - 'reactions' FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_new) = 'array' THEN p_new ELSE '[]' END) n(v) WHERE jsonb_typeof(v) = 'object')
   $$;
   CREATE FUNCTION legal_note_due(p_board TEXT, p_kind TEXT, p_ref TEXT, p_old TEXT, p_new TEXT) RETURNS boolean LANGUAGE sql STABLE AS $$
     SELECT length(p_new) * 2 < length(p_old)
       OR NOT EXISTS (SELECT 1 FROM legal_archive WHERE board_id = p_board AND kind = p_kind AND ref = p_ref AND removed_at > now() - interval '10 minutes')
   $$;
   CREATE FUNCTION legal_archive_keep() RETURNS trigger LANGUAGE plpgsql AS $$
   DECLARE
     k TEXT;
     r TEXT;
     m JSONB;
     c BYTEA;
   BEGIN
     IF board_held(OLD.board_id) THEN
       IF TG_TABLE_NAME = 'elements' THEN
         k := 'element'; r := OLD.id; m := OLD.data;
         -- Geändert: nur, wenn in einem Kommentar ein Beitrag fehlt oder sein Inhalt ein anderer ist. Reaktionen zählen nicht.
         IF TG_OP = 'UPDATE' THEN
           IF NOT legal_thread_lost(OLD.data->'thread', NEW.data->'thread') THEN k := NULL; END IF;
         END IF;
       ELSIF TG_TABLE_NAME = 'deleted_elements' THEN
         k := 'element'; r := OLD.id; m := OLD.data;
       ELSIF TG_TABLE_NAME = 'board_versions' THEN
         k := 'version'; r := OLD.id::text;
         m := jsonb_build_object('kind', OLD.kind, 'label', OLD.label, 'name', OLD.name, 'createdAt', OLD.created_at, 'elements', OLD.data);
       ELSIF TG_TABLE_NAME = 'board_files' THEN
         k := 'file'; r := OLD.id; c := OLD.data;
         m := jsonb_build_object('name', OLD.name, 'mime', OLD.mime, 'size', OLD.size, 'sha256', OLD.sha256, 'createdAt', OLD.created_at);
       ELSIF TG_TABLE_NAME = 'comment_images' THEN
         IF OLD.sent THEN -- nie Gesendetes sah nur, wer es hochlud
           k := 'attachment'; r := OLD.id; c := OLD.data;
           m := jsonb_build_object('mime', OLD.mime, 'size', OLD.size, 'durationMs', OLD.duration_ms, 'createdAt', OLD.created_at);
         END IF;
       ELSIF TG_TABLE_NAME = 'board_recordings' THEN
         k := 'recording'; r := OLD.id::text; c := OLD.audio;
         m := jsonb_build_object('title', OLD.title, 'author', OLD.author_name, 'durationMs', OLD.duration_ms, 'audioType', OLD.audio_type, 'createdAt', OLD.created_at, 'track', OLD.track);
       ELSIF TG_TABLE_NAME = 'slide_notes' THEN
         k := 'slideNote'; r := OLD.element_id; m := jsonb_build_object('text', OLD.text);
         IF TG_OP = 'UPDATE' THEN
           IF NOT legal_note_due(OLD.board_id, k, r, OLD.text, NEW.text) THEN k := NULL; END IF;
         END IF;
       ELSIF TG_TABLE_NAME = 'board_notes' THEN
         k := 'boardNotes'; r := 'notes'; m := jsonb_build_object('text', OLD.text, 'runs', OLD.runs);
         IF TG_OP = 'UPDATE' THEN
           IF NOT legal_note_due(OLD.board_id, k, r, OLD.text, NEW.text) THEN k := NULL; END IF;
         END IF;
       ELSIF TG_TABLE_NAME = 'board_chat' THEN
         IF OLD.deleted_at IS NULL THEN
           k := 'chat'; r := OLD.id::text;
           m := jsonb_build_object('author', OLD.author, 'text', OLD.text, 'replyTo', OLD.reply_to, 'createdAt', OLD.created_at, 'editedAt', OLD.edited_at);
         END IF;
       ELSIF TG_TABLE_NAME = 'board_news' THEN
         k := 'news'; r := OLD.id::text;
         m := jsonb_build_object('text', OLD.text, 'author', (SELECT COALESCE(display_name, username) FROM users WHERE id = OLD.user_id), 'createdAt', OLD.created_at);
       ELSIF TG_TABLE_NAME = 'reviews' THEN
         k := 'review'; r := OLD.id::text; m := legal_review(OLD.id);
       END IF;
       IF k IS NOT NULL THEN
         INSERT INTO legal_archive (board_id, kind, ref, digest, meta, content) VALUES (OLD.board_id, k, r, encode(sha256(convert_to(m::text, 'UTF8')), 'hex'), m, c) ON CONFLICT DO NOTHING;
       END IF;
     END IF;
     IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
     RETURN NEW;
   END $$;
   CREATE FUNCTION legal_review(p_review BIGINT) RETURNS jsonb LANGUAGE sql STABLE AS $$
     SELECT jsonb_build_object('elementId', r.element_id, 'round', r.round, 'note', r.note, 'createdAt', r.created_at,
       'people', (SELECT COALESCE(jsonb_agg(jsonb_build_object('name', COALESCE(u.display_name, u.username), 'decision', p.decision, 'comment', p.comment, 'decidedAt', p.decided_at) ORDER BY u.id), '[]')
                    FROM review_people p JOIN users u ON u.id = p.user_id WHERE p.review_id = r.id),
       'earlier', (SELECT COALESCE(jsonb_agg(jsonb_build_object('round', x.round, 'note', x.note, 'closedAt', x.closed_at,
                     'people', (SELECT COALESCE(jsonb_agg(jsonb_build_object('name', COALESCE(u.display_name, u.username), 'decision', p.decision, 'comment', p.comment, 'decidedAt', p.decided_at) ORDER BY u.id), '[]')
                                  FROM review_round_people p JOIN users u ON u.id = p.user_id WHERE p.round_id = x.id)) ORDER BY x.round), '[]') FROM review_rounds x WHERE x.review_id = r.id))
       FROM reviews r WHERE r.id = p_review
   $$;
   CREATE TRIGGER elements_legal_delete BEFORE DELETE ON elements FOR EACH ROW EXECUTE FUNCTION legal_archive_keep();
   CREATE TRIGGER elements_legal_thread BEFORE UPDATE OF data ON elements FOR EACH ROW
     WHEN (OLD.data->>'type' = 'comment' AND OLD.data->'thread' IS DISTINCT FROM NEW.data->'thread') EXECUTE FUNCTION legal_archive_keep();
   CREATE TRIGGER deleted_elements_legal BEFORE DELETE ON deleted_elements FOR EACH ROW EXECUTE FUNCTION legal_archive_keep();
   CREATE TRIGGER deleted_elements_legal_change BEFORE UPDATE OF data ON deleted_elements FOR EACH ROW WHEN (OLD.data IS DISTINCT FROM NEW.data) EXECUTE FUNCTION legal_archive_keep();
   CREATE TRIGGER board_versions_legal BEFORE DELETE ON board_versions FOR EACH ROW EXECUTE FUNCTION legal_archive_keep();
   CREATE TRIGGER board_files_legal BEFORE DELETE ON board_files FOR EACH ROW EXECUTE FUNCTION legal_archive_keep();
   CREATE TRIGGER comment_images_legal BEFORE DELETE ON comment_images FOR EACH ROW EXECUTE FUNCTION legal_archive_keep();
   CREATE TRIGGER board_recordings_legal BEFORE DELETE ON board_recordings FOR EACH ROW EXECUTE FUNCTION legal_archive_keep();
   CREATE TRIGGER slide_notes_legal BEFORE DELETE ON slide_notes FOR EACH ROW EXECUTE FUNCTION legal_archive_keep();
   CREATE TRIGGER slide_notes_legal_change BEFORE UPDATE OF text ON slide_notes FOR EACH ROW
     WHEN (OLD.text <> '' AND OLD.text IS DISTINCT FROM NEW.text) EXECUTE FUNCTION legal_archive_keep();
   CREATE TRIGGER board_notes_legal BEFORE DELETE ON board_notes FOR EACH ROW EXECUTE FUNCTION legal_archive_keep();
   CREATE TRIGGER board_notes_legal_change BEFORE UPDATE OF text ON board_notes FOR EACH ROW
     WHEN (OLD.text <> '' AND OLD.text IS DISTINCT FROM NEW.text) EXECUTE FUNCTION legal_archive_keep();
   CREATE TRIGGER board_chat_legal BEFORE DELETE ON board_chat FOR EACH ROW EXECUTE FUNCTION legal_archive_keep();
   CREATE TRIGGER board_chat_legal_change BEFORE UPDATE OF text ON board_chat FOR EACH ROW WHEN (OLD.text IS DISTINCT FROM NEW.text) EXECUTE FUNCTION legal_archive_keep();
   CREATE TRIGGER board_news_legal BEFORE DELETE ON board_news FOR EACH ROW EXECUTE FUNCTION legal_archive_keep();
   CREATE TRIGGER reviews_legal BEFORE DELETE ON reviews FOR EACH ROW EXECUTE FUNCTION legal_archive_keep();`);

// Migration 39: Dokumente auf dem Board (Elementart „doc“, Inhalt unter body, siehe lib/doc-body.js)
// Die Suche findet auch ihren Text. Unter Aufbewahrung bleibt eine frühere Fassung nach derselben Regel wie bei Notizen (legal_note_due); gelöschte
// Dokumente und der Stand zu Beginn sind schon über die Trigger und Kopien für Elemente erfasst.
MIGRATIONS.push(`CREATE OR REPLACE FUNCTION elements_fill_search() RETURNS trigger LANGUAGE plpgsql AS $$
   DECLARE
     d JSONB := CASE WHEN jsonb_typeof(NEW.data) = 'object' THEN NEW.data - 'src' ELSE '{}' END;
   BEGIN
     NEW.covers := COALESCE(d->>'type' = 'frame' AND d->>'concealed' = 'true', false);
     NEW.search := lower(left(concat_ws(' ', d->>'title', d->>'text', CASE WHEN d->>'type' = 'doc' THEN d#>>'{body,text}' END, CASE WHEN d->>'type' = 'sticky' THEN d->>'back' END, d->>'description', d->>'label', d->>'assignee', d->>'status', d->>'name', d->>'alt',
       (SELECT string_agg(p #>> '{}', ' ') FROM jsonb_path_query(d, '$.coAssignees[*].name') p),
       (SELECT string_agg(f.value, ' ') FROM jsonb_each_text(CASE WHEN d->>'type' = 'card' THEN d ELSE '{}' END) f WHERE f.key ~ '^cf_[a-z0-9]{4,12}$'),
       (SELECT string_agg(t #>> '{}', ' ') FROM jsonb_path_query(d, '$.thread[*].text') t),
       (SELECT string_agg(z #>> '{}', ' ') FROM jsonb_path_query(d, '$.cells[*][*]') z)), 200000));
     RETURN NEW;
   END $$;
   CREATE FUNCTION legal_doc_keep() RETURNS trigger LANGUAGE plpgsql AS $$
   DECLARE
     m JSONB := OLD.data;
   BEGIN
     IF board_held(OLD.board_id) AND legal_note_due(OLD.board_id, 'element', OLD.id, OLD.data#>>'{body,text}', COALESCE(NEW.data#>>'{body,text}', '')) THEN
       INSERT INTO legal_archive (board_id, kind, ref, digest, meta) VALUES (OLD.board_id, 'element', OLD.id, encode(sha256(convert_to(m::text, 'UTF8')), 'hex'), m) ON CONFLICT DO NOTHING;
     END IF;
     RETURN NEW;
   END $$;
   CREATE TRIGGER elements_legal_doc BEFORE UPDATE OF data ON elements FOR EACH ROW
     WHEN (OLD.data->>'type' = 'doc' AND OLD.data#>>'{body,text}' <> '' AND OLD.data#>>'{body,text}' IS DISTINCT FROM NEW.data#>>'{body,text}') EXECUTE FUNCTION legal_doc_keep();`);

// 40: Arbeitsbereiche (4.52.0). Mehrere Boards mit Übersichtsseite, Abschnitten und eigenen Mitgliedern (Personen und Teams).
// Wer dazugehört, steht nur in workspace_grants (eine Zeile je Weg) und workspace_people (eine je Person), welche Rolle daraus an einem Board folgt, nur in workspace_access: Jede Abfrage, die Rechte
// braucht, liest diese Sichten. Externe Teammitglieder kommen über ihr Team nicht hinein. „Verwalten“ ergibt am Board höchstens „Bearbeiten“.
MIGRATIONS.push(`CREATE TABLE workspaces (
     id          BIGSERIAL PRIMARY KEY,
     name        TEXT NOT NULL,
     description TEXT NOT NULL DEFAULT '',
     created_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
     created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE INDEX workspaces_creator_idx ON workspaces (created_by);
   CREATE TABLE workspace_sections (
     id           BIGSERIAL PRIMARY KEY,
     workspace_id BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
     name         TEXT NOT NULL,
     position     INT NOT NULL DEFAULT 0
   );
   CREATE INDEX workspace_sections_workspace_idx ON workspace_sections (workspace_id);
   CREATE TABLE workspace_boards (
     board_id     TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
     workspace_id BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
     section_id   BIGINT REFERENCES workspace_sections(id) ON DELETE SET NULL,
     position     INT NOT NULL DEFAULT 0,
     added_by     BIGINT REFERENCES users(id) ON DELETE SET NULL,
     added_at     TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE INDEX workspace_boards_workspace_idx ON workspace_boards (workspace_id);
   CREATE INDEX workspace_boards_section_idx ON workspace_boards (section_id);
   CREATE INDEX workspace_boards_added_idx ON workspace_boards (added_by);
   CREATE TABLE workspace_members (
     id           BIGSERIAL PRIMARY KEY,
     workspace_id BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
     user_id      BIGINT REFERENCES users(id) ON DELETE CASCADE,
     team_id      BIGINT REFERENCES teams(id) ON DELETE CASCADE,
     role         TEXT NOT NULL CHECK (role IN ('viewer', 'commenter', 'editor', 'manager')),
     added_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
     CHECK ((user_id IS NULL) <> (team_id IS NULL)),
     UNIQUE (workspace_id, user_id),
     UNIQUE (workspace_id, team_id)
   );
   CREATE INDEX workspace_members_user_idx ON workspace_members (user_id);
   CREATE INDEX workspace_members_team_idx ON workspace_members (team_id);
   CREATE VIEW workspace_grants AS
     SELECT workspace_id, user_id, role FROM workspace_members WHERE user_id IS NOT NULL
     UNION ALL
     SELECT m.workspace_id, t.user_id, m.role FROM workspace_members m JOIN team_members t ON t.team_id = m.team_id WHERE t.role <> 'external';
   CREATE VIEW workspace_people AS
     SELECT workspace_id, user_id, max(CASE role WHEN 'manager' THEN 4 WHEN 'editor' THEN 3 WHEN 'commenter' THEN 2 ELSE 1 END) AS level
       FROM workspace_grants GROUP BY workspace_id, user_id;
   CREATE VIEW workspace_access AS
     SELECT wb.board_id, p.user_id, (ARRAY['viewer', 'commenter', 'editor', 'editor'])[p.level] AS role
       FROM workspace_boards wb JOIN workspace_people p ON p.workspace_id = wb.workspace_id;
   ALTER TABLE notifications ADD COLUMN workspace_id BIGINT REFERENCES workspaces(id) ON DELETE CASCADE;
   ALTER TABLE notifications ADD COLUMN details JSONB;
   CREATE INDEX notifications_workspace_idx ON notifications (workspace_id) WHERE workspace_id IS NOT NULL;
   ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
   ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('mention', 'reply', 'task', 'team_invite', 'review', 'review_result', 'review_approved', 'review_rejected', 'board_shared',
     'board_owner', 'access_request', 'access_granted', 'access_denied', 'chat_mention', 'chat_reply', 'comment', 'board_changes', 'mention_all', 'mention_text', 'review_changes', 'review_due', 'board_news', 'workspace_access'));`);

// 41: Synchronisierte Kopien (4.53.0). Welcher Ausschnitt welches Boards zu einer Kennung gehört. Am Element der Kopie steht nur die Kennung, hier nur
// der Verweis und nie ein Inhalt: Aufbewahrungspflichten betreffen allein die Elemente des Originals, darum gibt es hier keinen Trigger dafür.
MIGRATIONS.push(`CREATE TABLE synced_areas (
     id          TEXT PRIMARY KEY,
     board_id    TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     element_ids TEXT[] NOT NULL,
     fingerprint TEXT NOT NULL,
     created_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
     created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
     UNIQUE (board_id, fingerprint)
   );
   CREATE INDEX synced_areas_creator_idx ON synced_areas (created_by);`);

// 42: KI-Funktionen (4.54.0). „Keine KI“ als Grenze einer Vertraulichkeitsstufe und ein Schalter je Board. Bestehende Stufen, die schon Links, Gäste
// oder das Kopieren verbieten, verbieten auch KI: Beides gäbe Inhalte nach außen. Geprüft wird bei jeder Anfrage (lib/ai.js), Trigger braucht es nicht.
MIGRATIONS.push(`ALTER TABLE boards ADD COLUMN ai_off BOOLEAN NOT NULL DEFAULT false;
   ALTER TABLE board_classes ADD COLUMN no_ai BOOLEAN NOT NULL DEFAULT false;
   UPDATE board_classes SET no_ai = true WHERE no_links OR no_guests OR no_copy;`);

// 43: Rundgänge mit Kamerabild und Kürzen (4.55.0). Das Kamerabild liegt samt Ton in der Spalte audio, unverdichtet, damit sich Stücke daraus lesen lassen.
// Kürzen ersetzt Zeitspur und Datei: Unter Aufbewahrungspflicht bleibt die Fassung davor wie beim Löschen zurück (legal_archive_keep aus Migration 38).
// can_cut: Der Server konnte die Datei neu verpacken, nur dann kann er sie auch schneiden. client_key: Kennung des Browsers, verhindert doppelte Aufnahmen.
MIGRATIONS.push(`ALTER TABLE board_recordings ADD COLUMN cut_at TIMESTAMPTZ;
   ALTER TABLE board_recordings ADD COLUMN can_cut BOOLEAN NOT NULL DEFAULT true;
   ALTER TABLE board_recordings ADD COLUMN client_key TEXT;
   CREATE UNIQUE INDEX board_recordings_key_idx ON board_recordings (board_id, created_by, client_key) WHERE client_key IS NOT NULL;
   ALTER TABLE board_recordings ALTER COLUMN audio SET STORAGE EXTERNAL;
   CREATE TRIGGER board_recordings_legal_change BEFORE UPDATE OF track, audio, duration_ms ON board_recordings FOR EACH ROW
     WHEN (OLD.duration_ms IS DISTINCT FROM NEW.duration_ms OR OLD.track IS DISTINCT FROM NEW.track OR octet_length(OLD.audio) IS DISTINCT FROM octet_length(NEW.audio)) EXECUTE FUNCTION legal_archive_keep();`);

// 44: Wer ein Konto gesperrt hat, entscheidet, wer es wieder freigeben darf: SCIM hebt nur eigene Sperren auf. Für schon gesperrte Konten gilt das jüngste
// Ereignis im Sicherheitsprotokoll; nennt es nichts, zählt die Sperre als eine der Administration. admin_user_updated ohne Statuswechsel zählt nicht.
// reviews.restricted: Das geprüfte Element wurde verborgen gelöscht, von der Prüfung wissen nur noch Moderierende.
// notifications: Meldungen zu Kommentaren, die es nicht mehr gibt, trügen deren Text weiter (neue entfallen mit dem Löschen, siehe deleted-elements.js).
// board_trackers.aside: Ticket einer in eine andere Art umgewandelten Karte (Kennung → Verbindung), für den Rückweg. buried: Tickets, deren Karte verborgen
// gelöscht wurde; der Abgleich legt sie nicht neu an.
MIGRATIONS.push(`ALTER TABLE users ADD COLUMN disabled_by TEXT CHECK (disabled_by IN ('admin', 'scim'));
   UPDATE users u SET disabled_by = COALESCE((
     SELECT CASE WHEN a.event = 'admin_user_updated' THEN 'admin' ELSE 'scim' END FROM audit_log a
      WHERE a.user_id = u.id AND (a.event IN ('scim_user_disabled', 'scim_user_created')
         OR (a.event = 'admin_user_updated' AND jsonb_typeof(a.details->'changes') = 'array' AND a.details->'changes' ? 'status'))
      ORDER BY a.at DESC, a.id DESC LIMIT 1), 'admin') WHERE u.status = 'disabled';
   ALTER TABLE reviews ADD COLUMN restricted BOOLEAN NOT NULL DEFAULT false;
   UPDATE reviews r SET restricted = true
     WHERE NOT EXISTS (SELECT 1 FROM elements e WHERE e.board_id = r.board_id AND e.id = r.element_id)
       AND EXISTS (SELECT 1 FROM deleted_elements d WHERE d.board_id = r.board_id AND d.id = r.element_id
                      AND (d.concealed OR (d.type = 'frame' AND d.data ? 'concealed' AND d.data->'concealed' <> 'false'::jsonb)));
   DELETE FROM notifications n WHERE n.kind IN ('mention', 'reply', 'comment', 'task', 'mention_all') AND n.board_id IS NOT NULL AND n.element_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM elements e WHERE e.board_id = n.board_id AND e.id = n.element_id);
   ALTER TABLE board_trackers ADD COLUMN aside JSONB NOT NULL DEFAULT '{}';
   ALTER TABLE board_trackers ADD COLUMN buried TEXT[] NOT NULL DEFAULT '{}';`);

// Migration 45
// board_files.loose_since: seit wann nichts mehr auf die Datei verweist (lib/files.js), wie bei comment_images. Für bestehende Dateien beginnt die Frist
// mit dem nächsten Aufräumen neu.
// unfinished_copies: Boards eines Ordners, der gerade dupliziert wird (lib/folder-copy.js). Endet der Server dabei, legt der nächste Start sie in den Papierkorb.
// api_replays: Wiederholungen beim Anlegen über die API (lib/api-replays.js), je Token, ohne Inhalte.
// cloud_revokes: App-Kennwörter, die bei einer Nextcloud noch zu widerrufen sind (lib/cloud-files.js), immer verschlüsselt. Ohne Bezug auf Server und
// Konto: Beide können schon gelöscht sein, und gerade dann ist zu widerrufen.
// board_trackers.conflicts: Konflikte automatischer Abgleiche seit dem letzten von Hand (lib/trackers.js), nur die Zahl.
// legal_hold_extend: wie in Migration 38, nur erfasst die Aufbewahrung einer Person keine Boards, die sie beim Löschen eines Kontos übernimmt. Das sagt die
// Transaktion mit vibeboard.handover. Zeilen in legal_hold_boards bleiben dabei unberührt: Was erfasst ist, bleibt es.
MIGRATIONS.push(`ALTER TABLE board_files ADD COLUMN loose_since TIMESTAMPTZ;
   ALTER TABLE board_trackers ADD COLUMN conflicts INTEGER NOT NULL DEFAULT 0;
   CREATE INDEX board_files_loose_idx ON board_files (loose_since) WHERE loose_since IS NOT NULL;
   CREATE TABLE unfinished_copies (
     board_id   TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE TABLE api_replays (
     token_id   BIGINT NOT NULL REFERENCES api_tokens(id) ON DELETE CASCADE,
     key_hash   TEXT NOT NULL,
     print      TEXT NOT NULL,
     ref        TEXT NOT NULL,
     done       BOOLEAN NOT NULL DEFAULT false,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (token_id, key_hash)
   );
   CREATE INDEX api_replays_age_idx ON api_replays (created_at);
   CREATE TABLE cloud_revokes (
     id         BIGSERIAL PRIMARY KEY,
     base_url   TEXT NOT NULL,
     internal   BOOLEAN NOT NULL DEFAULT false,
     secret     TEXT NOT NULL,
     due_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE INDEX cloud_revokes_due_idx ON cloud_revokes (due_at);
   CREATE OR REPLACE FUNCTION legal_hold_extend() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
     IF TG_TABLE_NAME = 'boards' THEN
       IF TG_OP = 'UPDATE' AND current_setting('vibeboard.handover', true) = 'on' THEN RETURN NULL; END IF;
       INSERT INTO legal_hold_boards (hold_id, board_id) SELECT id, NEW.id FROM legal_holds WHERE user_id = NEW.owner_id AND ended_at IS NULL ON CONFLICT DO NOTHING;
     ELSE
       INSERT INTO legal_hold_boards (hold_id, board_id) SELECT id, NEW.board_id FROM legal_holds WHERE user_id = NEW.user_id AND ended_at IS NULL ON CONFLICT DO NOTHING;
     END IF;
     RETURN NULL;
   END $$;`);

// Überlast (4.55.3). Jeder Fremdschlüssel erhält einen Index: Ohne ihn las das Löschen eines Kontos, Teams oder Boards jede abhängige Tabelle ganz.
// Neue Fremdschlüssel brauchen gleich einen, test:upgrade meldet fehlende. Vorlagen führen die Zahl ihrer Elemente, Versionen die Kennungen ihrer
// Dateien, beides pflegen Trigger. Für bestehende Versionen trägt sie der laufende Server nach (files.listVersionFiles): Alle auszupacken hielte den
// Start bei großem Bestand lange auf. NULL heißt bis dahin „noch nicht bekannt“.
MIGRATIONS.push(`CREATE INDEX board_visits_user_id_fk_idx ON board_visits (user_id);
   CREATE INDEX audit_log_actor_id_fk_idx ON audit_log (actor_id);
   CREATE INDEX board_versions_created_by_fk_idx ON board_versions (created_by);
   CREATE INDEX notifications_board_id_fk_idx ON notifications (board_id);
   CREATE INDEX notifications_actor_id_fk_idx ON notifications (actor_id);
   CREATE INDEX notifications_team_id_fk_idx ON notifications (team_id);
   CREATE INDEX board_activity_user_id_fk_idx ON board_activity (user_id);
   CREATE INDEX guest_links_created_by_fk_idx ON guest_links (created_by);
   CREATE INDEX teams_created_by_fk_idx ON teams (created_by);
   CREATE INDEX board_recordings_created_by_fk_idx ON board_recordings (created_by);
   CREATE INDEX team_invitations_invited_by_fk_idx ON team_invitations (invited_by);
   CREATE INDEX user_templates_created_by_fk_idx ON user_templates (created_by);
   CREATE INDEX board_files_created_by_fk_idx ON board_files (created_by);
   CREATE INDEX webhooks_created_by_fk_idx ON webhooks (created_by);
   CREATE INDEX pending_invites_invited_by_fk_idx ON pending_invites (invited_by);
   CREATE INDEX reviews_created_by_fk_idx ON reviews (created_by);
   CREATE INDEX review_people_user_id_fk_idx ON review_people (user_id);
   CREATE INDEX tracker_connections_created_by_fk_idx ON tracker_connections (created_by);
   CREATE INDEX board_trackers_connection_id_fk_idx ON board_trackers (connection_id);
   CREATE INDEX board_trackers_created_by_fk_idx ON board_trackers (created_by);
   CREATE INDEX review_rounds_closed_by_fk_idx ON review_rounds (closed_by);
   CREATE INDEX review_round_people_user_id_fk_idx ON review_round_people (user_id);
   CREATE INDEX shape_packs_created_by_fk_idx ON shape_packs (created_by);
   CREATE INDEX access_requests_user_id_fk_idx ON access_requests (user_id);
   CREATE INDEX board_embeds_created_by_fk_idx ON board_embeds (created_by);
   CREATE INDEX team_domains_created_by_fk_idx ON team_domains (created_by);
   CREATE INDEX team_left_user_id_fk_idx ON team_left (user_id);
   CREATE INDEX team_links_created_by_fk_idx ON team_links (created_by);
   CREATE INDEX users_guest_link_id_fk_idx ON users (guest_link_id);
   CREATE INDEX boards_deleted_by_fk_idx ON boards (deleted_by);

   ALTER TABLE user_templates ADD COLUMN element_count INT NOT NULL DEFAULT 0;
   UPDATE user_templates SET element_count = jsonb_array_length(data) WHERE jsonb_typeof(data) = 'array';
   CREATE FUNCTION template_count() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
     NEW.element_count := CASE WHEN jsonb_typeof(NEW.data) = 'array' THEN jsonb_array_length(NEW.data) ELSE 0 END;
     RETURN NEW;
   END $$;
   CREATE TRIGGER user_templates_count BEFORE INSERT OR UPDATE OF data ON user_templates FOR EACH ROW EXECUTE FUNCTION template_count();

   ALTER TABLE board_versions ADD COLUMN file_ids TEXT[];
   CREATE FUNCTION version_file_ids(data JSONB) RETURNS TEXT[] LANGUAGE sql IMMUTABLE AS $$
     SELECT COALESCE(array_agg(DISTINCT f #>> '{}'), '{}') FROM jsonb_path_query(data, '$[*].fileId') f WHERE jsonb_typeof(f) = 'string'
   $$;
   CREATE FUNCTION version_files() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
     NEW.file_ids := version_file_ids(NEW.data);
     RETURN NEW;
   END $$;
   CREATE TRIGGER board_versions_files BEFORE INSERT OR UPDATE OF data ON board_versions FOR EACH ROW EXECUTE FUNCTION version_files();
   CREATE INDEX board_versions_files_idx ON board_versions USING gin (file_ids);
   CREATE INDEX board_versions_unlisted_idx ON board_versions (id) WHERE file_ids IS NULL;`);

// Migration 47: Nächste Nummer in Formenpaketen. Boards merken sich nur Paket und Nummer, eine freigewordene darf darum nie ein anderes Symbol bekommen.
MIGRATIONS.push(`ALTER TABLE shape_packs ADD COLUMN next_n INT NOT NULL DEFAULT 0;
   UPDATE shape_packs p SET next_n = i.last + 1 FROM (SELECT pack_id, max(n) AS last FROM shape_pack_icons GROUP BY pack_id) i WHERE i.pack_id = p.id;`);

// Migration 48: Design der Oberfläche im Profil. NULL: noch nie gewählt, dann gilt „wie das System“.
MIGRATIONS.push(`ALTER TABLE users ADD COLUMN color_scheme TEXT CHECK (color_scheme IN ('auto', 'light', 'dark'));`);

// Migration 49: Prüfungen überstehen das Löschen eines Kontos. Getroffene Entscheidungen und frühere Runden bleiben, der Name steht dann in user_name (bis
// dahin leer, es gilt der des Kontos). Nur was noch aussteht, geht mit dem Konto: Darauf wartete sonst jemand vergeblich.
// Unter Aufbewahrung bleibt auch eine Entscheidung zurück, die eine spätere ersetzt, und ein ersetzter Hinweis. „Erneut vorlegen“ leert Entscheidungen
// nur (decision NULL) und hält sie vorher als Runde fest, dann ist nichts zu sichern. legal_review: wie in Migration 38, dazu die Namen gelöschter Konten.
MIGRATIONS.push(`ALTER TABLE review_people DROP CONSTRAINT review_people_pkey;
   ALTER TABLE review_people ADD COLUMN id BIGSERIAL PRIMARY KEY, ADD COLUMN user_name TEXT, ALTER COLUMN user_id DROP NOT NULL,
     ADD CONSTRAINT review_people_once UNIQUE (review_id, user_id),
     DROP CONSTRAINT review_people_user_id_fkey,
     ADD CONSTRAINT review_people_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL;
   ALTER TABLE review_round_people DROP CONSTRAINT review_round_people_pkey;
   ALTER TABLE review_round_people ADD COLUMN id BIGSERIAL PRIMARY KEY, ADD COLUMN user_name TEXT, ALTER COLUMN user_id DROP NOT NULL,
     ADD CONSTRAINT review_round_people_once UNIQUE (round_id, user_id),
     DROP CONSTRAINT review_round_people_user_id_fkey,
     ADD CONSTRAINT review_round_people_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL;

   CREATE FUNCTION reviews_leave() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
     DELETE FROM review_people WHERE user_id = OLD.id AND decision IS NULL;
     UPDATE review_people SET user_name = COALESCE(OLD.display_name, OLD.username) WHERE user_id = OLD.id;
     UPDATE review_round_people SET user_name = COALESCE(OLD.display_name, OLD.username) WHERE user_id = OLD.id;
     RETURN OLD;
   END $$;
   CREATE TRIGGER users_reviews_leave BEFORE DELETE ON users FOR EACH ROW EXECUTE FUNCTION reviews_leave();

   CREATE OR REPLACE FUNCTION legal_review(p_review BIGINT) RETURNS jsonb LANGUAGE sql STABLE AS $$
     SELECT jsonb_build_object('elementId', r.element_id, 'round', r.round, 'note', r.note, 'createdAt', r.created_at,
       'people', (SELECT COALESCE(jsonb_agg(jsonb_build_object('name', COALESCE(u.display_name, u.username, p.user_name), 'decision', p.decision, 'comment', p.comment, 'decidedAt', p.decided_at) ORDER BY u.id, p.id), '[]')
                    FROM review_people p LEFT JOIN users u ON u.id = p.user_id WHERE p.review_id = r.id),
       'earlier', (SELECT COALESCE(jsonb_agg(jsonb_build_object('round', x.round, 'note', x.note, 'closedAt', x.closed_at,
                     'people', (SELECT COALESCE(jsonb_agg(jsonb_build_object('name', COALESCE(u.display_name, u.username, p.user_name), 'decision', p.decision, 'comment', p.comment, 'decidedAt', p.decided_at) ORDER BY u.id, p.id), '[]')
                                  FROM review_round_people p LEFT JOIN users u ON u.id = p.user_id WHERE p.round_id = x.id)) ORDER BY x.round), '[]') FROM review_rounds x WHERE x.review_id = r.id))
       FROM reviews r WHERE r.id = p_review
   $$;
   CREATE FUNCTION legal_decision_keep() RETURNS trigger LANGUAGE plpgsql AS $$
   DECLARE
     k TEXT := (SELECT r.board_id FROM reviews r WHERE r.id = OLD.review_id);
     m JSONB;
   BEGIN
     IF board_held(k) THEN
       m := legal_review(OLD.review_id);
       INSERT INTO legal_archive (board_id, kind, ref, digest, meta) VALUES (k, 'review', OLD.review_id::text, encode(sha256(convert_to(m::text, 'UTF8')), 'hex'), m) ON CONFLICT DO NOTHING;
     END IF;
     RETURN NEW;
   END $$;
   CREATE TRIGGER review_people_legal_change BEFORE UPDATE OF decision, comment ON review_people FOR EACH ROW
     WHEN (OLD.decision IS NOT NULL AND NEW.decision IS NOT NULL AND (OLD.decision <> NEW.decision OR OLD.comment <> NEW.comment)) EXECUTE FUNCTION legal_decision_keep();
   CREATE TRIGGER reviews_legal_change BEFORE UPDATE OF note ON reviews FOR EACH ROW
     WHEN (OLD.note <> '' AND OLD.note <> NEW.note AND OLD.round = NEW.round) EXECUTE FUNCTION legal_archive_keep();`);

// Migration 50: Gastlinks und Einbettungen gelten wie Vorlagenlinks nur, solange die Person, die sie erstellt hat, Besitzer oder Mitbesitzer ist
// (template_link_owner, geprüft bei jedem Gebrauch). Verliert sie dieses Recht oder ihr Konto, sind sie widerrufen. Ist das Konto nur gesperrt, ruhen sie.
// Wer ein Board abgibt, gibt sie mit ab: Sie laufen auf den neuen Besitzer weiter, außer das Konto war da schon gesperrt. Bestehende Links ohne berechtigte
// Person enden, soweit das Sicherheitsprotokoll keine Übergabe des Boards belegt.
const OPEN_LINKS = ['guest_links', 'board_embeds'], eachOpen = (sql) => OPEN_LINKS.map((t) => sql.replace('LINKS', t)).join('\n       ');
MIGRATIONS.push(`CREATE FUNCTION open_link_right(board TEXT, person BIGINT) RETURNS boolean LANGUAGE sql STABLE AS $$
     SELECT EXISTS (SELECT 1 FROM users x JOIN boards b ON b.id = board WHERE x.id = person AND (x.role = 'admin' OR b.owner_id = x.id
       OR EXISTS (SELECT 1 FROM board_members m WHERE m.board_id = b.id AND m.user_id = x.id AND m.role = 'owner')))
   $$;
   CREATE FUNCTION open_links_prune() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
     IF TG_TABLE_NAME = 'users' THEN
       ${eachOpen("UPDATE LINKS SET revoked_at = now() WHERE created_by = OLD.id AND revoked_at IS NULL AND (TG_OP = 'DELETE' OR NOT open_link_right(board_id, created_by));")}
     ELSIF TG_TABLE_NAME = 'boards' THEN
       IF EXISTS (SELECT 1 FROM users WHERE id = OLD.owner_id AND status = 'active') THEN
       ${eachOpen('UPDATE LINKS SET created_by = NEW.owner_id WHERE board_id = OLD.id AND created_by = OLD.owner_id;')}
       ELSE
       ${eachOpen('UPDATE LINKS SET revoked_at = now() WHERE board_id = OLD.id AND created_by = OLD.owner_id AND revoked_at IS NULL;')}
       END IF;
     ELSE
       ${eachOpen('UPDATE LINKS SET revoked_at = now() WHERE board_id = OLD.board_id AND created_by = OLD.user_id AND revoked_at IS NULL AND NOT open_link_right(board_id, created_by);')}
     END IF;
     IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
     RETURN NEW;
   END $$;
   ${eachOpen(`UPDATE LINKS l SET created_by = b.owner_id FROM boards b WHERE b.id = l.board_id AND l.revoked_at IS NULL AND l.created_by IS NOT NULL AND NOT open_link_right(l.board_id, l.created_by)
     AND EXISTS (SELECT 1 FROM audit_log a WHERE a.event IN ('board_owner_transferred', 'admin_board_owner') AND a.details->>'board' = l.board_id AND a.details->>'from' = l.created_by::text AND a.at >= l.created_at);`)}
   ${eachOpen('UPDATE LINKS SET revoked_at = now() WHERE revoked_at IS NULL AND NOT open_link_right(board_id, created_by);')}
   CREATE TRIGGER open_links_users AFTER UPDATE OF role ON users FOR EACH ROW WHEN (OLD.role <> 'guest' AND OLD.role <> NEW.role) EXECUTE FUNCTION open_links_prune();
   CREATE TRIGGER open_links_users_gone BEFORE DELETE ON users FOR EACH ROW WHEN (OLD.role <> 'guest') EXECUTE FUNCTION open_links_prune();
   CREATE TRIGGER open_links_boards AFTER UPDATE OF owner_id ON boards FOR EACH ROW WHEN (OLD.owner_id IS DISTINCT FROM NEW.owner_id AND NEW.owner_id IS NOT NULL) EXECUTE FUNCTION open_links_prune();
   CREATE TRIGGER open_links_members AFTER UPDATE OF role OR DELETE ON board_members FOR EACH ROW EXECUTE FUNCTION open_links_prune();`);

// Migration 51: Fingerabdruck der Zeichnung, damit der Import dieselbe Zeichnung wiederfindet. Die Kennungen darin sind je Symbol andere (cu-<Paket>-<Zufall>-<Nr>)
// und zählen nicht mit. Derselbe Ausdruck steht in lib/routes/shape-packs.js (PRINT).
MIGRATIONS.push(String.raw`ALTER TABLE shape_pack_icons ADD COLUMN print BIGINT GENERATED ALWAYS AS (hashtextextended(regexp_replace(drawing::text, 'cu-[a-z0-9-]+-([a-z0-9]+)', 'p-\1', 'g'), 0)) STORED;
   CREATE INDEX shape_pack_icons_print_idx ON shape_pack_icons (print);`);

// Migration 52: Ankündigungen der Administration. for_all steht eigens da: Verschwindet das letzte Team, gilt eine Ankündigung für niemanden mehr, nicht für alle
MIGRATIONS.push(`CREATE TABLE announcements (
     id         BIGSERIAL PRIMARY KEY,
     text       TEXT NOT NULL,
     level      TEXT NOT NULL CHECK (level IN ('info', 'warn', 'urgent')),
     link_url   TEXT NOT NULL DEFAULT '',
     link_label TEXT NOT NULL DEFAULT '',
     starts_at  TIMESTAMPTZ NOT NULL,
     ends_at    TIMESTAMPTZ NOT NULL,
     for_all    BOOLEAN NOT NULL,
     draft      BOOLEAN NOT NULL DEFAULT false,
     created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE INDEX announcements_ends_idx ON announcements (ends_at) WHERE NOT draft;
   CREATE INDEX announcements_author_idx ON announcements (created_by);
   CREATE TABLE announcement_teams (
     announcement_id BIGINT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
     team_id         BIGINT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
     PRIMARY KEY (announcement_id, team_id)
   );
   CREATE INDEX announcement_teams_team_idx ON announcement_teams (team_id);
   CREATE TABLE announcement_seen (
     announcement_id BIGINT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
     user_id         BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     PRIMARY KEY (announcement_id, user_id)
   );
   CREATE INDEX announcement_seen_user_idx ON announcement_seen (user_id);`);

// 53: Hinweis bei Zuständigkeit und Erinnerung vor Fälligkeit (4.68.0). due_days: wie viele Tage vorher, NULL: keine Erinnerung. due_told: woran schon erinnert
// wurde. item ist die Kennung des Elements, bei Tabellen mit einer Prüfsumme der Zeile; Inhalte stehen dort nicht.
MIGRATIONS.push(`ALTER TABLE users ADD COLUMN notify_tasks BOOLEAN NOT NULL DEFAULT true;
   ALTER TABLE users ADD COLUMN due_days SMALLINT DEFAULT 1 CHECK (due_days IN (0, 1, 3, 7));
   CREATE TABLE due_told (
     user_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     item     TEXT NOT NULL,
     due      TEXT NOT NULL,
     PRIMARY KEY (user_id, board_id, item, due)
   );
   CREATE INDEX due_told_board_idx ON due_told (board_id);
   CREATE INDEX due_told_due_idx ON due_told (due);
   ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
   ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('mention', 'reply', 'task', 'team_invite', 'review', 'review_result', 'review_approved', 'review_rejected', 'board_shared', 'board_owner', 'access_request', 'access_granted', 'access_denied', 'chat_mention', 'chat_reply', 'comment', 'board_changes', 'mention_all', 'mention_text', 'review_changes', 'review_due', 'board_news', 'workspace_access',
     'assigned', 'due_soon'));`);

// Migration 54: Aufräumen unbenutzter Boards (4.69.0). used_at: wann zuletzt jemand das Board öffnete, ohne Bezug auf eine Person. Für bestehende Boards zählt
// die Zeit ab dieser Migration, frühere Besuche sind nur lückenhaft bekannt. board_cleanup: angekündigte Boards. runs zählt die Tage, an denen der
// tägliche Lauf seither stattfand (last_day: der letzte), told die benachrichtigten Personen, reached jene, deren E-Mail der Mailserver annahm oder die ihre Liste öffneten.
// moved_to und moved_at: wohin und wann es verschoben wurde. told beginnt dann von vorn, und die Zeile bleibt, bis alle Besitzer davon erfahren haben.
MIGRATIONS.push(`ALTER TABLE boards ADD COLUMN used_at TIMESTAMPTZ NOT NULL DEFAULT now();
   CREATE TABLE board_cleanup (
     board_id   TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
     noticed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     runs       INT NOT NULL DEFAULT 0,
     last_day   TEXT NOT NULL,
     told       BIGINT[] NOT NULL DEFAULT '{}',
     reached    BIGINT[] NOT NULL DEFAULT '{}',
     moved_to   TEXT CHECK (moved_to IN ('archive', 'trash')),
     moved_at   TIMESTAMPTZ,
     CHECK ((moved_to IS NULL) = (moved_at IS NULL))
   );
   CREATE INDEX elements_synced_idx ON elements ((data->>'syncRef')) WHERE data->>'type' = 'synced';
   ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
   ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('mention', 'reply', 'task', 'team_invite', 'review', 'review_result', 'review_approved', 'review_rejected', 'board_shared', 'board_owner', 'access_request', 'access_granted', 'access_denied', 'chat_mention', 'chat_reply', 'comment', 'board_changes', 'mention_all', 'mention_text', 'review_changes', 'review_due', 'board_news', 'workspace_access',
     'assigned', 'due_soon', 'board_unused', 'board_tidied'));`);

// Migration 55: Dateien an Karten (4.71.0). element_file_ids nennt alle Dateien, auf die Elemente verweisen: Kachel (fileId) und Anhänge einer Karte (af_…), für
// ein Element ebenso wie für eine Liste. Gleiche Regel wie fileIdsOf in lib/sanitize.js. Vorhandene Versionen haben noch keine Anhänge, ihre file_ids stimmen.
MIGRATIONS.push(`CREATE FUNCTION element_file_ids(data JSONB) RETURNS SETOF TEXT LANGUAGE sql IMMUTABLE AS $$
     SELECT f #>> '{}' FROM jsonb_path_query(data, '$[*].fileId') f WHERE jsonb_typeof(f) = 'string'
     UNION ALL
     SELECT substr(k #>> '{}', 4) FROM jsonb_path_query(data, '$[*] ? (@.type == "card").keyvalue() ? (@.key starts with "af_" && @.value.type() == "object").key') k
   $$;
   CREATE OR REPLACE FUNCTION version_file_ids(data JSONB) RETURNS TEXT[] LANGUAGE sql IMMUTABLE AS $$
     SELECT COALESCE(array_agg(DISTINCT f), '{}') FROM element_file_ids(data) f
   $$;`);

// Migration 56: Dateien, die je an einem anonymen Beitrag hingen (4.71.1, noteAnonFiles in lib/boards.js). Von gelöschten anonymen Beiträgen ist nur die Kennung
// bekannt, nicht ihre Dateien: Auf Boards mit solchen gilt es für alle Dateien. Was das Wiederherstellen einer Version ersetzt hat, steht in der Sicherung davor.
MIGRATIONS.push(`ALTER TABLE board_files ADD COLUMN anon BOOLEAN NOT NULL DEFAULT false;
   UPDATE board_files f SET anon = true WHERE f.board_id IN (SELECT board_id FROM anon_deleted)
      OR (f.board_id, f.id) IN (SELECT e.board_id, i FROM elements e, element_file_ids(e.data) i
            WHERE e.board_id IN (SELECT board_id FROM board_files) AND e.data->>'type' IN ('file', 'card') AND e.data->>'anon' = 'true' AND e.data->>'priv' IS NULL)
      OR (f.board_id, f.id) IN (SELECT v.board_id, i FROM board_versions v, jsonb_array_elements(v.data) e, element_file_ids(e) i
            WHERE v.kind = 'restore' AND cardinality(v.file_ids) IS DISTINCT FROM 0 AND v.data @> '[{"anon": true}]' AND e->>'anon' = 'true' AND e->>'priv' IS NULL);`);

// Migration 57: Diese Beiträge sind anonym und so gespeichert, ihr Verlauf und ihre Meldungen tragen aber noch Namen, weil das Entfernen misslang. Es wird
// nachgeholt, bis dahin zeigt sie niemand (4.71.6, unnameLater in lib/activity.js). Beginnt leer: Was es schon gibt, bleibt, wie es ist.
MIGRATIONS.push(`CREATE TABLE anon_pending (
     board_id   TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
     element_id TEXT NOT NULL,
     PRIMARY KEY (board_id, element_id)
   );`);

// Migration 58: Bis zu welcher Änderung frühere Ladungen eines Boards gespeichert waren, [[Kennung der Ladung, Nummer]] (4.71.7, holdsStand in lib/boards.js). So
// führt der Server nach einem Neustart nicht noch einmal aus, was schon gespeichert ist. Leer heißt: nichts davon bekannt.
MIGRATIONS.push(`ALTER TABLE boards ADD COLUMN saves JSONB NOT NULL DEFAULT '[]';`);

const SCHEMA_VERSION = MIGRATIONS.length;
const MIGRATION_LOCK = 72617001; // fester Schlüssel für pg_advisory_lock

async function appliedMigrations(c) {
  await c.query('CREATE TABLE IF NOT EXISTS schema_migrations (version INT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  return new Set((await c.query('SELECT version FROM schema_migrations')).rows.map((r) => r.version));
}

// Wendet ausstehende Migrationen an – jede in einer eigenen Transaktion, in fester Reihenfolge.
// upTo: nur bis zu dieser Schemaversion (für den Upgrade-Test).
async function migrateWith(p, { upTo = SCHEMA_VERSION, log: report = (m) => log.info(m) } = {}) {
  const { client, release } = await borrow(p);
  try {
    const done = await appliedMigrations(client);
    const applied = [];
    for (let v = 1; v <= upTo; v++) {
      if (done.has(v)) continue;
      await client.query('BEGIN');
      try {
        await client.query(UNLIMITED);
        await client.query(MIGRATIONS[v - 1]);
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [v]);
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw new Error(`Datenbank-Migration ${v} fehlgeschlagen und zurückgerollt: ${e.message}`);
      }
      applied.push(v);
      report(`Datenbank-Migration ${v} angewendet`);
    }
    return applied;
  } finally {
    release();
  }
}

async function migrate() {
  return migrateWith(pool);
}

// Exklusive Sperre während des Upgrades (mehrere gleichzeitig startende Instanzen)
async function withMigrationLock(fn) {
  const { client, release } = await borrow();
  try {
    await client.query('SET statement_timeout = 0'); // Eine andere Instanz kann lange umstellen
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK]);
    return await fn();
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK]).catch(() => {});
    release(true); // ohne Zeitgrenze: nicht weiterverwenden
  }
}

async function schemaState() {
  const { client, release } = await borrow();
  try {
    const done = await appliedMigrations(client);
    const max = done.size ? Math.max(...done) : 0;
    const pending = [];
    for (let v = 1; v <= SCHEMA_VERSION; v++) if (!done.has(v)) pending.push(v);
    return { current: max, target: SCHEMA_VERSION, pending, empty: !done.size };
  } finally {
    release();
  }
}

async function waitForDb(retries = 30) {
  for (let i = 1; ; i++) {
    try {
      await query('SELECT 1');
      return await require('./collate').detect(query);
    } catch (e) {
      if (i >= retries) throw e;
      log.warn('Warte auf Datenbank …', { reason: e.code || e.message });
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

// Bis zum Ende der Transaktion c nacheinander: Wer unter einer Obergrenze etwas anlegt, zählt danach und sieht, was der Vorige geschrieben hat.
// Eine eigene Sperre statt der auf einer Zeile, damit das Schreiben großer Inhalte das Speichern des Boards nicht aufhält.
const inTurn = (c, key) => c.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`turn:${key}`]);

module.exports = { pool, query, one, tx, patient, lockUsers, inTurn, again, isConflict, isBadValue, migrate, migrateWith, withMigrationLock, MIGRATION_LOCK, schemaState, waitForDb, DATABASE_URL, MIGRATIONS, SCHEMA_VERSION };
