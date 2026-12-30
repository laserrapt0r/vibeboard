'use strict';
/*
 * Upgrade-Test für Datenbank-Migrationen.
 *
 * Baut in einer Test-Datenbank zwei Schemata auf:
 *   – „frisch“:   alle Migrationen auf einmal (Neuinstallation)
 *   – „upgrade“:  Migration für Migration, nach jedem Schritt mit Beispieldaten (wie ein echtes Update)
 * und prüft, dass beide dieselbe Struktur haben und die Daten aus früheren Versionen erhalten bleiben.
 *
 * Aufruf:  DATABASE_URL=postgres://…/testdb node scripts/test-upgrade.js
 * ACHTUNG: nur gegen eine Test-Datenbank ausführen (legt Schemata vb_test_* an und löscht sie wieder).
 */
const { Pool } = require('pg');

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Bitte DATABASE_URL auf eine Test-Datenbank setzen.');
  process.exit(2);
}
process.env.DATABASE_URL = url;
const { migrateWith, SCHEMA_VERSION } = require('../lib/db');

const FRESH = 'vb_test_fresh', UPGRADE = 'vb_test_upgrade';
const poolFor = (schema) => new Pool({ connectionString: url, options: `-c search_path=${schema}` });

// Beispieldaten, die nach der jeweiligen Schemaversion eingefügt werden
const SEEDS = {
  1: async (c) => {
    await c.query(`INSERT INTO users (id, username, email, password_hash, role) VALUES (1, 'alt', 'alt@example.org', 'scrypt$16384$8$1$x$y', 'admin')`);
    await c.query(`INSERT INTO boards (id, name, owner_id, session) VALUES ('b1', 'Altes Board', 1, '{"timer":null}')`);
    await c.query(`INSERT INTO elements (board_id, id, data) VALUES ('b1', 'e1', '{"id":"e1","type":"sticky","text":"Hallo"}')`);
    await c.query(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ('t1', 1, now() + interval '1 day')`);
    await c.query(`INSERT INTO settings (key, value) VALUES ('general', '{"siteName":"Test"}')`);
  },
  2: async (c) => {
    await c.query(`INSERT INTO audit_log (event, user_id, ip) VALUES ('login', 1, '127.0.0.1')`);
    await c.query(`UPDATE users SET totp_enabled = false, pending_email = NULL WHERE id = 1`);
  },
  3: async (c) => {
    await c.query(`INSERT INTO app_versions (version, previous, schema) VALUES ('3.1.0', '3.0.0', 3)`);
  },
  4: async (c) => {
    await c.query(`INSERT INTO board_versions (board_id, kind, name, element_count, created_by, data)
                   SELECT 'b1', 'manual', 'Altes Board', 1, 1, jsonb_agg(data) FROM elements WHERE board_id = 'b1'`);
  },
  5: async (c) => {
    await c.query(`INSERT INTO teams (id, name, created_by) VALUES (1, 'Team A', 1)`);
    await c.query(`INSERT INTO team_members (team_id, user_id, role) VALUES (1, 1, 'admin')`);
    await c.query(`UPDATE boards SET team_id = 1, team_role = 'commenter', link_access = 'comment' WHERE id = 'b1'`);
    await c.query(`INSERT INTO folders (id, name, team_id) VALUES (1, 'Workshops', 1)`);
    await c.query(`INSERT INTO folder_boards (folder_id, board_id) VALUES (1, 'b1')`);
    await c.query(`INSERT INTO notifications (user_id, board_id, kind, actor_name, element_id, excerpt) VALUES (1, 'b1', 'mention', 'alt', 'e1', 'Hallo')`);
    await c.query(`INSERT INTO board_activity (board_id, user_id, user_name, kind, element_id, element_type, label) VALUES ('b1', 1, 'alt', 'changed', 'e1', 'sticky', 'Hallo')`);
    await c.query(`INSERT INTO guest_links (board_id, token_hash, role, created_by, expires_at) VALUES ('b1', 'h1', 'viewer', 1, now() + interval '1 day')`);
    await c.query(`INSERT INTO board_recordings (board_id, created_by, author_name, title, duration_ms, track) VALUES ('b1', 1, 'alt', 'Rundgang', 1000, '[]')`);
  },
  6: async (c) => {
    await c.query(`INSERT INTO team_invitations (team_id, user_id, role, invited_by) VALUES (1, 1, 'member', 1)`);
    await c.query(`INSERT INTO notifications (user_id, kind, actor_name, team_id, excerpt) VALUES (1, 'team_invite', 'alt', 1, 'Team A')`);
  },
  7: async (c) => {
    await c.query(`INSERT INTO boards (id, name, owner_id, prev_retro_id) VALUES ('b2', 'Retro 2', 1, 'b1')`);
    await c.query(`UPDATE boards SET deleted_at = now(), deleted_by = 1 WHERE id = 'b2'`);
    await c.query(`INSERT INTO user_templates (name, owner_id, data) VALUES ('Meine Vorlage', 1, '[]')`);
    await c.query(`INSERT INTO user_templates (name, team_id, data) VALUES ('Team-Vorlage', 1, '[]')`);
    await c.query(`INSERT INTO board_files (board_id, id, name, mime, size, sha256, data) VALUES ('b1', 'f1', 'a.pdf', 'application/pdf', 4, 'x', '\\x25504446')`);
    await c.query(`INSERT INTO board_polls (board_id, kind, results, participants) VALUES ('b1', 'mood', '{"counts":{"4":2}}', 2)`);
    await c.query(`INSERT INTO webhooks (user_id, url, format, events) VALUES (1, 'https://example.org/h', 'slack', '{mention}')`);
    await c.query(`INSERT INTO webhooks (team_id, url) VALUES (1, 'https://example.org/t')`);
  },
  8: async (c) => {
    await c.query(`INSERT INTO pending_invites (email, board_id, role, invited_by, token_hash, expires_at) VALUES ('neu@example.org', 'b1', 'editor', 1, 'h1', now() + interval '30 days')`);
    await c.query(`INSERT INTO pending_invites (email, team_id, role, invited_by, token_hash, expires_at) VALUES ('neu@example.org', 1, 'member', 1, 'h2', now() + interval '30 days')`);
    await c.query(`UPDATE users SET locale = 'en' WHERE id = 1`);
  },
  10: async (c) => {
    await c.query(`INSERT INTO reviews (board_id, element_id, created_by) VALUES ('b1', 'e1', 1)`);
    await c.query(`INSERT INTO review_people (review_id, user_id) VALUES (1, 1)`);
    await c.query(`INSERT INTO tracker_connections (kind, name, base_url, secret) VALUES ('jira', 'Jira', 'https://jira.example.org', 'x')`);
    await c.query(`INSERT INTO board_trackers (board_id, connection_id, query) VALUES ('b1', 1, 'project = VB')`);
    await c.query(`INSERT INTO user_templates (name, data, org) VALUES ('Zentral', '[]', true)`);
  },
  9: async (c) => {
    await c.query(`INSERT INTO user_identities (provider, external_id, user_id) VALUES ('ldap', 'abc123', 1)`);
    await c.query(`UPDATE users SET recent_templates = '["kanban", "u1"]', external_link_ok = true WHERE id = 1`);
  },
  11: async (c) => {
    await c.query(`INSERT INTO notifications (user_id, board_id, kind, actor_id, actor_name, excerpt) VALUES (1, 'b1', 'board_shared', 1, 'alt', 'Altes Board')`);
  },
  12: async (c) => {
    await c.query(`INSERT INTO guest_links (board_id, token_hash, role, expires_at) VALUES ('b1', 'beitrag', 'contributor', now() + interval '1 day')`);
    await c.query(`INSERT INTO element_owners (board_id, element_id, user_id) VALUES ('b1', 'e1', 1)`);
  },
  13: async (c) => {
    await c.query(`INSERT INTO review_rounds (review_id, round, note, closed_by) VALUES (1, 1, 'Erste Runde', 1)`);
    await c.query(`INSERT INTO review_round_people (round_id, user_id, decision, comment, decided_at) VALUES (1, 1, 'rejected', 'Bitte ändern', now())`);
    await c.query(`UPDATE reviews SET round = 2 WHERE id = 1`);
    await c.query(`INSERT INTO notifications (user_id, board_id, kind, actor_id, actor_name, excerpt) VALUES (1, 'b1', 'review_rejected', 1, 'alt', 'Frame')`);
  },
  14: async (c) => {
    await c.query(`INSERT INTO server_secrets (name, value) VALUES ('element_ids', 'beispiel')`);
  },
  15: async (c) => {
    await c.query(`INSERT INTO anon_deleted (board_id, element_id) VALUES ('b1', 'e1')`);
  },
  16: async (c) => {
    await c.query(`UPDATE users SET shape_packs_off = '["vsm", "dfd"]' WHERE id = 1`);
  },
  17: async (c) => {
    await c.query(`INSERT INTO shape_packs (id, name, source, groups, created_by) VALUES ('abc123', 'Testpaket', 'eigene Zeichnung', '["Gruppe"]', 1)`);
    await c.query(`INSERT INTO shape_pack_icons (pack_id, n, name, drawing, bytes) VALUES ('abc123', 0, 'Kreis', '{"vb":[0,0,10,10],"nodes":[["circle",{"cx":"5","cy":"5","r":"4"}]]}', 60)`);
  },
  18: async (c) => {
    await c.query(`INSERT INTO access_requests (board_id, user_id, role, message) VALUES ('b1', 1, 'editor', 'Bitte um Bearbeitungsrecht')`);
    await c.query(`INSERT INTO notifications (user_id, board_id, kind, actor_id, actor_name, excerpt) VALUES (1, 'b1', 'access_request', 1, 'alt', 'Bitte um Bearbeitungsrecht')`);
    await c.query(`INSERT INTO notifications (user_id, board_id, kind, actor_id, actor_name, excerpt) VALUES (1, 'b1', 'board_owner', 1, 'alt', 'Altes Board')`);
  },
  19: async (c) => {
    await c.query(`INSERT INTO board_chat (id, board_id, user_id, author, text, send_key) VALUES (1, 'b1', 1, 'alt', 'Hallo zusammen', 'k1')`);
    await c.query(`INSERT INTO board_chat (id, board_id, user_id, author, text, mentions, reply_to) VALUES (2, 'b1', 1, 'alt', '@alt Hallo', '[{"id":"1","name":"alt"}]', 1)`);
    await c.query(`INSERT INTO board_chat_reactions (message_id, emoji, user_id, name) VALUES (1, '👍', 1, 'alt')`);
    await c.query(`INSERT INTO board_chat_reads (board_id, user_id, last_id) VALUES ('b1', 1, 2)`);
    await c.query(`INSERT INTO notifications (user_id, board_id, kind, actor_id, actor_name, element_id, excerpt) VALUES (1, 'b1', 'chat_mention', 1, 'alt', '2', '@alt Hallo')`);
  },
  20: async (c) => {
    await c.query(`INSERT INTO api_tokens (user_id, name, token_hash, prefix, scope, expires_at) VALUES (1, 'Skript', 'beispielhash', 'vbp_abc123', 'read', now() + interval '30 days')`);
  },
  21: async (c) => {
    await c.query(`INSERT INTO board_favorites (user_id, board_id) VALUES (1, 'b1')`);
    await c.query(`UPDATE boards SET tags = '{Vertraulich,In Arbeit}', archived_at = now() WHERE id = 'b1'`);
  },
  22: async (c) => {
    await c.query(`UPDATE boards SET link_password = 'beispielhash', editors_manage = true, copy_policy = 'editors' WHERE id = 'b1'`);
    await c.query(`UPDATE guest_links SET password_hash = 'beispielhash' WHERE board_id = 'b1'`);
    await c.query(`INSERT INTO link_unlocks (board_id, user_id) VALUES ('b1', 1)`);
  },
  23: async (c) => {
    await c.query(`INSERT INTO comment_images (board_id, id, mime, size, w, h, data, created_by) VALUES ('b1', 'bild0001', 'image/png', 4, 10, 10, '\\x89504e47', 1)`);
    await c.query(`INSERT INTO comment_follows (board_id, user_id, element_id, follow) VALUES ('b1', 1, '', true), ('b1', 1, 'k1', false)`);
    await c.query(`INSERT INTO notifications (user_id, board_id, kind, actor_id, actor_name, element_id, excerpt) VALUES (1, 'b1', 'comment', 1, 'alt', 'k1', 'Hallo')`);
  },
  24: async (c) => {
    await c.query(`INSERT INTO deleted_elements (board_id, id, type, data, deleted_by) VALUES ('b1', 'weg1', 'sticky', '{"id":"weg1","type":"sticky","text":"Gelöscht"}', 1)`);
    // Vorhandene Elemente warten auf das Nachtragen, neue füllen sich selbst; unerwartete Formen stören nicht
    const open = (await c.query(`SELECT count(*)::int AS n FROM elements WHERE covers IS NULL`)).rows[0].n;
    if (!open) throw new Error('Suchspalte: vorhandene Elemente gelten schon als nachgetragen');
    await require('../lib/search').backfill(c, 0);
    await c.query(`INSERT INTO elements (board_id, id, data) VALUES
      ('b1', 's1', '{"id":"s1","type":"table","cells":[["Äpfel \\"rot\\"",3],"x",null]}'), ('b1', 's2', '{"id":"s2","type":"comment","text":{"a":1},"thread":[{"text":"HALLO Welt"},7]}'), ('b1', 's3', '[1]')`);
    const found = (await c.query(`SELECT string_agg(id, ',' ORDER BY id) AS ids FROM elements WHERE search LIKE '%äpfel "rot"%' OR search LIKE '%hallo%'`)).rows[0].ids;
    await c.query(`DELETE FROM elements WHERE id IN ('s1', 's2', 's3')`);
    if (found !== 'e1,s1,s2') throw new Error('Suchspalte: gefunden ' + found);
  },
  25: async (c) => {
    await c.query(`INSERT INTO board_follows (board_id, user_id) VALUES ('b1', 1)`);
    await c.query(`INSERT INTO notifications (user_id, board_id, kind, actor_name) VALUES (1, 'b1', 'board_changes', 'alt, neu')`);
    await c.query(`INSERT INTO elements (board_id, id, data) VALUES ('b1', 'z1', '{"id":"z1","type":"card","title":"Karte","assignee":"Erste","coAssignees":[{"name":"Zweite Person"},7]}'), ('b1', 'z2', '{"id":"z2","coAssignees":"x"}')`);
    const found = (await c.query(`SELECT string_agg(id, ',') AS ids FROM elements WHERE search LIKE '%erste%zweite person%'`)).rows[0].ids;
    await c.query(`DELETE FROM elements WHERE id IN ('z1', 'z2')`);
    if (found !== 'z1') throw new Error('Weitere Zuständige fehlen im Suchtext: ' + found);
  },
  26: async (c) => {
    // Die Verknüpfung aus Schema 10 hat niemanden als Urheber: Sie wartet auf die Freigabe
    const t = (await c.query(`SELECT approved, query FROM board_trackers WHERE board_id = 'b1'`)).rows[0];
    if (t?.approved !== false || t.query !== 'project = VB') throw new Error('Ticket-Verknüpfung: ' + JSON.stringify(t));
  },
  27: async (c) => {
    const b = (await c.query(`SELECT link_used_at > now() - interval '1 hour' AS fresh FROM boards WHERE id = 'b1'`)).rows[0];
    if (!b?.fresh) throw new Error('Bestehende Freigaben gelten nicht als gerade genutzt');
    await c.query(`INSERT INTO board_members (board_id, user_id, role) VALUES ('b1', 1, 'owner') ON CONFLICT (board_id, user_id) DO UPDATE SET role = 'owner'`);
    await c.query(`INSERT INTO slide_notes (board_id, element_id, text) VALUES ('b1', 'e1', 'Notiz')`);
  },
  28: async (c) => {
    await c.query(`INSERT INTO elements (board_id, id, data) VALUES ('b1', 'z1', '{"id":"z1","type":"card","title":"Karte","cf_abcd":"Kunde Nord"}'), ('b1', 'z2', '{"id":"z2","type":"sticky","text":"x","cf_abcd":"Kunde Nord"}')`);
    const found = (await c.query(`SELECT string_agg(id, ',') AS ids FROM elements WHERE search LIKE '%kunde nord%'`)).rows[0].ids;
    await c.query(`DELETE FROM elements WHERE id IN ('z1', 'z2')`);
    if (found !== 'z1') throw new Error('Werte der Kartenfelder im Suchtext: ' + found);
  },
  29: async (c) => {
    await c.query(`INSERT INTO board_embeds (board_id, token_hash, frame_id, label, created_by) VALUES ('b1', 'hash-einbettung', 'f1', 'Intranet', 1)`);
    await c.query(`UPDATE boards SET conference = 'https://konferenz.example.org/raum' WHERE id = 'b1'`);
  },
  30: async (c) => {
    const t = (await c.query('SELECT id FROM teams LIMIT 1')).rows[0]?.id || (await c.query(`INSERT INTO teams (name, created_by) VALUES ('Upgrade', 1) RETURNING id`)).rows[0].id;
    await c.query(`INSERT INTO team_domains (team_id, domain, created_by) VALUES ($1, 'firma.example', 1)`, [t]);
    await c.query('INSERT INTO team_left (team_id, user_id, removed) VALUES ($1, 1, false)', [t]);
    await c.query(`INSERT INTO team_links (team_id, token_hash, created_by, expires_at, max_uses) VALUES ($1, 'hash-teamlink', 1, now() + interval '7 days', 5)`, [t]);
  },
  31: async (c) => {
    await c.query(`UPDATE boards SET description = 'Worum es geht', icon = '🚀', status = 'review' WHERE id = 'b1'`);
    await c.query(`UPDATE users SET dash_prefs = '{"layout":"list","sort":"name"}' WHERE id = 1`);
    await c.query(`INSERT INTO user_templates (name, org, data, created_by, lang, tags, featured) VALUES ('Zentral', true, '[]', 1, 'de', ARRAY['Planung'], true)`);
    await c.query(`INSERT INTO template_links (board_id, token_hash, created_by, expires_at, max_uses) VALUES ('b1', 'hash-vorlagenlink', 1, now() + interval '7 days', 5)`);
  },
  32: async (c) => {
    await c.query(`UPDATE users SET bio = 'Leitet das Projekt' WHERE id = 1`);
    await c.query(`INSERT INTO user_avatars (user_id, rev, mime, data) VALUES (1, 'stand1', 'image/png', '\\x89504e47')`);
    await c.query(`INSERT INTO comment_marks (board_id, user_id, element_id, pinned, unread) VALUES ('b1', 1, 'kommentar1', true, true)`);
    const r = (await c.query(`INSERT INTO reviews (board_id, element_id, due, created_by, locked, reminded_at) VALUES ('b1', 'gesperrt', '2026-01-31', 1, true, now()) RETURNING id`)).rows[0].id;
    await c.query(`INSERT INTO review_people (review_id, user_id, decision, comment, decided_at) VALUES ($1, 1, 'changes', 'Bitte Titel kürzen', now())`, [r]);
    const o = (await c.query(`INSERT INTO review_rounds (review_id, round, closed_by) VALUES ($1, 1, 1) RETURNING id`, [r])).rows[0].id;
    await c.query(`INSERT INTO review_round_people (round_id, user_id, decision) VALUES ($1, 1, 'changes')`, [o]);
    for (const kind of ['mention_all', 'mention_text', 'review_changes', 'review_due']) await c.query(`INSERT INTO notifications (user_id, board_id, kind, element_id) VALUES (1, 'b1', $1, 'e1')`, [kind]);
  },
  33: async (c) => {
    await c.query(`INSERT INTO own_shape_packs (id, user_id, name, source) VALUES ('aaaaaaaaaaaa', 1, 'Meine Formen', 'selbst gezeichnet')`);
    await c.query(`INSERT INTO own_shape_packs (id, team_id, name) VALUES ('bbbbbbbbbbbb', (SELECT min(id) FROM teams), 'Formen des Teams')`);
    await c.query(`INSERT INTO own_shapes (pack_id, n, name, drawing, bytes, added_by) VALUES ('aaaaaaaaaaaa', 0, 'Kreis', '{"vb":[0,0,10,10],"nodes":[["circle",{"cx":"5","cy":"5","r":"4"}]]}', 60, 1)`);
    await c.query(`INSERT INTO tool_presets (user_id, tool, name, settings) VALUES (1, 'pen', 'Rot, dick', '{"color":"#e03131","width":8}')`);
  },
  34: async (c) => {
    const strict = (await c.query(`INSERT INTO board_classes (name, color, position, no_links, no_guests, no_copy) VALUES ('Vertraulich', '#e03131', 1, true, true, true) RETURNING id`)).rows[0].id;
    const normal = (await c.query(`INSERT INTO board_classes (name, color, position, is_default) VALUES ('Intern', '#2f9e44', 0, true) RETURNING id`)).rows[0].id;
    const is = (ok, what) => {
      if (!ok) throw new Error(`Vertraulichkeitsstufe: ${what}`);
    };
    // Bestehende Boards bleiben ohne Stufe, neue erhalten den Standard; die Grenzen einer Stufe gelten auf jedem Weg
    is((await c.query(`SELECT class_id FROM boards WHERE id = 'b1'`)).rows[0].class_id === null, 'bestehendes Board wurde eingestuft');
    const neu = (await c.query(`INSERT INTO boards (id, name, owner_id) VALUES ('b-stufe', 'Eingestuft', 1) RETURNING class_id`)).rows[0];
    is(String(neu.class_id) === String(normal), 'Standard fehlt am neuen Board');
    const set = (await c.query(`UPDATE boards SET class_id = $1, link_access = 'edit', copy_policy = 'all' WHERE id = 'b-stufe' RETURNING link_access, copy_policy`, [strict])).rows[0];
    is(set.link_access === 'private' && set.copy_policy === 'owner', 'Grenzen gelten nicht');
    const link = (await c.query(`INSERT INTO guest_links (board_id, token_hash, role, created_by, expires_at) VALUES ('b-stufe', 'h-stufe', 'viewer', 1, now() + interval '1 day') RETURNING revoked_at`)).rows[0];
    is(link.revoked_at, 'Gastlink trotz Verbot gültig');
    const team = 9034; // feste Kennung: Seed 5 vergibt die 1, ohne die Zählung weiterzustellen
    await c.query(`INSERT INTO teams (id, name) VALUES ($1, 'Mit Externen')`, [team]);
    await c.query(`INSERT INTO team_members (team_id, user_id, role) VALUES ($1, 1, 'external')`, [team]);
    await c.query(`INSERT INTO team_invitations (team_id, user_id, role) VALUES ($1, 1, 'external')`, [team]);
    await c.query(`INSERT INTO board_news (board_id, user_id, text) VALUES ('b1', 1, 'Der Entwurf steht')`);
    await c.query(`INSERT INTO notifications (user_id, board_id, kind, element_id) VALUES (1, 'b1', 'board_news', '1')`);
    // Wendekarte von vor Migration 35: Ihre Rückseite stand noch nicht im Suchtext
    await c.query(`INSERT INTO elements (board_id, id, data) VALUES ('b-stufe', 'wende', '{"id":"wende","type":"sticky","text":"Vorn","back":"Auflösung"}')`);
  },
  35: async (c) => {
    const card = (await c.query(`SELECT search FROM elements WHERE board_id = 'b-stufe' AND id = 'wende'`)).rows[0];
    if (!card.search.includes('vorn') || !card.search.includes('auflösung')) throw new Error('Rückseite fehlt im Suchtext: ' + card.search);
    await c.query(`DELETE FROM elements WHERE board_id = 'b-stufe'`);
    await c.query(`INSERT INTO board_files (board_id, id, name, mime, size, sha256, data, created_by) VALUES ('b1', 'film0001', 'Film.mp4', 'video/mp4', 4, 'x', '\\x00000020', 1)`);
    await c.query(`INSERT INTO comment_images (board_id, id, mime, size, w, h, data, created_by, duration_ms) VALUES ('b1', 'stimme01', 'audio/ogg', 4, 0, 0, '\\x4f676753', 1, 4000)`);
    await c.query(`INSERT INTO area_templates (name, owner_id, boards, board_names, board_count, size, created_by) VALUES ('Projektstart', 1, '[{"name":"Eins","elements":[]}]', '{Eins}', 1, 30, 1)`);
  },
  36: async (c) => {
    const is = (ok, what) => {
      if (!ok) throw new Error(`Displays: ${what}`);
    };
    const add = async (board, hash) => (await c.query(`INSERT INTO board_displays (board_id, token_hash, label, created_by, expires_at) VALUES ($1, $2, 'Raum 1', 1, now() + interval '8 hours') RETURNING revoked_at`, [board, hash])).rows[0].revoked_at;
    is(!(await add('b1', 'd-offen')), 'auf einem Board ohne Stufe gleich beendet');
    is(await add('b-stufe', 'd-stufe'), 'trotz Verbot der Stufe gültig');
    // Archivieren beendet die Displays, das Zurückholen belebt sie nicht wieder
    await c.query(`INSERT INTO boards (id, name, owner_id) VALUES ('b-archiv', 'Fertig', 1)`);
    await c.query(`UPDATE boards SET class_id = NULL WHERE id = 'b-archiv'`);
    is(!(await add('b-archiv', 'd-archiv')), 'neues Board verbietet Displays');
    await c.query(`UPDATE boards SET archived_at = now() WHERE id = 'b-archiv'`);
    await c.query(`UPDATE boards SET archived_at = NULL WHERE id = 'b-archiv'`);
    const { revoked_at: ended, end_reason: why, logged } = (await c.query(`SELECT * FROM board_displays WHERE token_hash = 'd-archiv'`)).rows[0];
    is(ended && why === 'archived' && !logged, 'überlebt das Archivieren oder nennt den Anlass nicht');
    await c.query(`INSERT INTO display_codes (code_hash, device_hash, expires_at) VALUES ('c1', 'g1', now() + interval '5 minutes')`);
    await c.query(`INSERT INTO board_notes (board_id, text, runs) VALUES ('b1', 'Ziele des Quartals', '[{"s":0,"e":5,"b":true}]')`);
  },
  37: async (c) => {
    // Zugangsdaten gehen mit dem Konto und mit dem Server
    const count = async () => Number((await c.query('SELECT count(*) AS n FROM cloud_accounts')).rows[0].n);
    await c.query(`INSERT INTO cloud_servers (id, kind, name, base_url, created_by) VALUES (1, 'nextcloud', 'Nextcloud', 'https://cloud.example.org', 1), (2, 'webdav', 'Archiv', 'https://dav.example.org/x', 1)`);
    await c.query(`INSERT INTO users (id, username, email, password_hash, role) VALUES (900, 'geht', 'geht@example.org', 'scrypt$16384$8$1$x$y', 'user')`);
    await c.query(`INSERT INTO cloud_accounts (user_id, server_id, secret) VALUES (1, 1, 'v1.x'), (1, 2, 'v1.y'), (900, 1, 'v1.z')`);
    await c.query('DELETE FROM users WHERE id = 900');
    if (await count() !== 2) throw new Error('Cloud: Zugangsdaten überleben das Konto');
    await c.query('DELETE FROM cloud_servers WHERE id = 2');
    if (await count() !== 1) throw new Error('Cloud: Zugangsdaten überleben den Server');
  },
  38: async (c) => {
    const is = (ok, what) => {
      if (!ok) throw new Error(`Aufbewahrung: ${what}`);
    };
    const one = async (sql, args) => (await c.query(sql, args)).rows[0];
    const code = (sql, args) => c.query(sql, args).then(() => null, (e) => e.code);
    // Vor der Migration gespeicherte Zugangsdaten gelten als Klartext
    is((await c.query('SELECT 1 FROM webhooks WHERE sealed UNION ALL SELECT 1 FROM tracker_connections WHERE sealed')).rows.length === 0, 'alte Zugangsdaten gelten als verschlüsselt');
    await c.query(`INSERT INTO users (id, username, email, password_hash, role) VALUES (938, 'gehalten', 'gehalten@example.org', 'scrypt$16384$8$1$x$y', 'user')`);
    await c.query(`INSERT INTO boards (id, name, owner_id) VALUES ('b-frei', 'Ohne Aufbewahrung', 1), ('b-alt', 'Gehört der Person', 938)`);
    const hold = (await one(`INSERT INTO legal_holds (label, target, user_id, target_name, created_by) VALUES ('Az. 1', 'user', 938, 'gehalten', 1) RETURNING id`)).id;
    await c.query('INSERT INTO legal_hold_boards (hold_id, board_id) VALUES ($1, $2)', [hold, 'b-alt']);
    // Neue Boards und Mitgliedschaften kommen von selbst dazu
    await c.query(`INSERT INTO boards (id, name, owner_id) VALUES ('b-neu', 'Neu', 938), ('b-mit', 'Mitglied', 1)`);
    await c.query(`INSERT INTO board_members (board_id, user_id, role) VALUES ('b-mit', 938, 'editor')`);
    await c.query(`DELETE FROM board_members WHERE board_id = 'b-mit'`);
    is((await one('SELECT count(*)::int AS n FROM legal_hold_boards WHERE hold_id = $1', [hold])).n === 3, 'Boards der Person nicht vollständig erfasst');
    // Nichts davon lässt sich löschen, auch nicht auf Umwegen
    is(await code(`DELETE FROM boards WHERE id = 'b-neu'`) === 'VB001' && await code(`DELETE FROM boards WHERE id = 'b-mit'`) === 'VB001', 'Board gelöscht');
    is(await code('DELETE FROM users WHERE id = 938') === 'VB002', 'Konto gelöscht');
    is(await code('DELETE FROM legal_holds') === 'VB003' && await code('DELETE FROM legal_hold_boards') === 'VB003', 'laufende Aufbewahrung gelöscht');
    is(await code('UPDATE legal_holds SET user_id = NULL') === '23514', 'Person einer laufenden Aufbewahrung entfernt');
    is(await code(`DELETE FROM boards WHERE id = 'b-frei'`) === null, 'anderes Board nicht löschbar');
    // Kopien von Gelöschtem: jede Art genau einmal, auf anderen Boards nichts
    const thread = (list) => JSON.stringify({ id: 'k1', type: 'comment', thread: list });
    await c.query(`INSERT INTO elements (board_id, id, data) VALUES ('b-neu', 'e1', '{"id":"e1","type":"sticky","text":"weg"}'), ('b-neu', 'k1', $1)`, [thread([{ id: 'm1', text: 'eins' }, { id: 'm2', text: 'zwei' }])]);
    await c.query(`UPDATE elements SET data = $1 WHERE board_id = 'b-neu' AND id = 'k1'`, [thread([{ id: 'm1', text: 'eins', reactions: [1] }, { id: 'm2', text: 'zwei' }, { id: 'm3', text: 'drei' }])]);
    is(!(await c.query('SELECT 1 FROM legal_archive')).rows.length, 'Antwort oder Reaktion als Löschung gewertet');
    await c.query(`UPDATE elements SET data = $1 WHERE board_id = 'b-neu' AND id = 'k1'`, [thread([{ id: 'm1', text: 'eins' }])]);
    await c.query(`DELETE FROM elements WHERE board_id = 'b-neu' AND id = 'e1'`);
    for (let i = 0; i < 2; i++) {
      await c.query(`INSERT INTO deleted_elements (board_id, id, type, data) VALUES ('b-neu', 'e1', 'sticky', '{"id":"e1","type":"sticky","text":"weg"}')`);
      await c.query('DELETE FROM deleted_elements');
    }
    await c.query(`INSERT INTO board_versions (board_id, name, data) VALUES ('b-neu', 'Neu', '[{"id":"e1"}]')`);
    await c.query(`INSERT INTO board_files (board_id, id, name, mime, size, sha256, data) VALUES ('b-neu', 'datei001', 'Plan.pdf', 'application/pdf', 3, 'x', '\\x010203')`);
    await c.query(`INSERT INTO comment_images (board_id, id, mime, size, w, h, data, sent) VALUES ('b-neu', 'bild0001', 'image/png', 1, 1, 1, '\\x01', true), ('b-neu', 'bild0002', 'image/png', 1, 1, 1, '\\x01', false)`);
    await c.query(`INSERT INTO board_recordings (board_id, author_name, title, duration_ms, track, audio, audio_type) VALUES ('b-neu', 'A', 'Rundgang', 1000, '[]', '\\x4f', 'audio/ogg')`);
    await c.query(`INSERT INTO slide_notes (board_id, element_id, text) VALUES ('b-neu', 'f1', 'Notiz')`);
    await c.query(`INSERT INTO board_news (board_id, user_id, text) VALUES ('b-neu', 938, 'Neuigkeit')`);
    await c.query(`INSERT INTO reviews (id, board_id, element_id) VALUES (938, 'b-neu', 'e1')`);
    await c.query(`INSERT INTO review_people (review_id, user_id, decision, comment) VALUES (938, 938, 'approved', 'passt')`);
    await c.query(`INSERT INTO board_chat (id, board_id, user_id, author, text) VALUES (938, 'b-neu', 938, 'A', 'geheim')`);
    await c.query(`UPDATE board_chat SET text = '', author = '', user_id = NULL, deleted_at = now() WHERE board_id = 'b-neu'`);
    for (const t of ['board_versions', 'board_files', 'comment_images', 'board_recordings', 'slide_notes', 'board_news', 'reviews', 'board_chat']) await c.query(`DELETE FROM ${t} WHERE board_id = 'b-neu'`);
    const kept = (await c.query(`SELECT kind, count(*)::int AS n FROM legal_archive WHERE board_id = 'b-neu' GROUP BY kind ORDER BY kind`)).rows.map((r) => `${r.kind}${r.n}`).join();
    // Notizen: beim Tippen höchstens alle zehn Minuten eine frühere Fassung, geleert oder stark gekürzt immer
    await c.query(`INSERT INTO board_notes (board_id, text) VALUES ('b-neu', 'Erster Entwurf')`);
    await c.query(`INSERT INTO slide_notes (board_id, element_id, text) VALUES ('b-neu', 'f2', 'Sprechtext eins')`);
    const noted = async (kind) => (await c.query('SELECT meta->>\'text\' AS t FROM legal_archive WHERE kind = $1 AND ref <> $2 ORDER BY id', [kind, 'f1'])).rows.map((r) => r.t).join('|');
    for (const t of ['Zweiter Entwurf', 'Zweiter Entwurf, länger', 'kurz', '']) await c.query(`UPDATE board_notes SET text = $1 WHERE board_id = 'b-neu'`, [t]);
    is(await noted('boardNotes') === 'Erster Entwurf|Zweiter Entwurf, länger|kurz', `Notizen zum Board: ${await noted('boardNotes')}`);
    for (const t of ['Sprechtext zwei', 'Sprechtext drei', '', 'neu']) await c.query(`UPDATE slide_notes SET text = $1 WHERE board_id = 'b-neu' AND element_id = 'f2'`, [t]);
    is(await noted('slideNote') === 'Sprechtext eins|Sprechtext drei', `Sprechernotizen: ${await noted('slideNote')}`);
    is(!(await c.query(`SELECT 1 FROM legal_archive WHERE length(digest) <> 64 OR board_id <> 'b-neu'`)).rows.length, 'Prüfsumme oder Board falsch');
    is(kept === 'attachment1,chat1,element2,file1,news1,recording1,review1,slideNote1,version1', `zurückgehalten: ${kept}`);
    const has = async (kind, text) => JSON.stringify((await one('SELECT meta FROM legal_archive WHERE kind = $1 ORDER BY id LIMIT 1', [kind])).meta).includes(text);
    is(await has('chat', 'geheim') && await has('review', 'passt') && await has('news', 'gehalten') && await has('element', 'zwei'), 'Inhalt des Zurückgehaltenen fehlt');
    is((await one(`SELECT octet_length(content) AS n FROM legal_archive WHERE kind = 'file'`)).n === 3, 'Inhalt der Datei fehlt');
    is(await code('DELETE FROM legal_archive') === 'VB003', 'Zurückgehaltenes gelöscht');
    // Aufgehoben: noch eine Frist, dann geht alles wieder
    await c.query('UPDATE legal_holds SET ended_at = now()');
    is((await one(`SELECT board_held('b-neu') AS h, board_kept('b-neu') AS k`)).k === true && !(await one(`SELECT board_held('b-neu') AS h`)).h, 'Frist nach dem Aufheben fehlt');
    await c.query(`UPDATE legal_holds SET ended_at = now() - interval '8 days'`);
    is(!(await one(`SELECT board_kept('b-neu') AS k`)).k, 'Frist endet nicht');
    await c.query(`DELETE FROM boards WHERE id IN ('b-neu', 'b-mit', 'b-alt')`);
    is(!(await c.query('SELECT 1 FROM legal_archive UNION ALL SELECT 1 FROM legal_hold_boards')).rows.length, 'Reste nach dem Löschen');
    await c.query('DELETE FROM users WHERE id = 938');
  },
  39: async (c) => {
    const is = (ok, what) => {
      if (!ok) throw new Error(`Dokumente: ${what}`);
    };
    const doc = (text, type = 'doc') => JSON.stringify({ id: 'd1', type, title: 'Leitfaden', body: { text, runs: [], rev: 1, saves: [] } });
    const put = (text) => c.query(`UPDATE elements SET data = $1 WHERE board_id = 'b-dok' AND id = 'd1'`, [doc(text)]);
    await c.query(`INSERT INTO boards (id, name, owner_id) VALUES ('b-dok', 'Dokumente', 1)`);
    await c.query(`INSERT INTO elements (board_id, id, data) VALUES ('b-dok', 'd1', $1), ('b-dok', 'x1', $2)`, [doc('Erste Fassung mit Zauberwort'), doc('Fremdwort', 'pen')]);
    const found = async (w) => (await c.query(`SELECT id FROM elements WHERE board_id = 'b-dok' AND search LIKE $1`, [`%${w}%`])).rows.map((r) => r.id).join();
    is(await found('zauberwort') === 'd1' && await found('leitfaden') === 'd1,x1' && await found('fremdwort') === '', 'Suchtext');
    await put('Zweite Fassung');
    is(!(await c.query(`SELECT 1 FROM legal_archive WHERE board_id = 'b-dok'`)).rows.length, 'ohne Aufbewahrung zurückgehalten');
    const hold = (await c.query(`INSERT INTO legal_holds (label, target, target_name, created_by) VALUES ('Az. 39', 'board', 'Dokumente', 1) RETURNING id`)).rows[0].id;
    await c.query('INSERT INTO legal_hold_boards (hold_id, board_id) VALUES ($1, $2)', [hold, 'b-dok']);
    for (const t of ['Zweite Fassung, länger', 'Zweite Fassung, noch länger', 'kurz', '', 'neu']) await put(t);
    const kept = (await c.query(`SELECT meta#>>'{body,text}' AS t FROM legal_archive WHERE board_id = 'b-dok' AND kind = 'element' ORDER BY id`)).rows.map((r) => r.t).join('|');
    is(kept === 'Zweite Fassung|Zweite Fassung, noch länger|kurz', `zurückgehalten: ${kept}`);
    await c.query(`UPDATE legal_holds SET ended_at = now() - interval '8 days'`);
    await c.query(`DELETE FROM boards WHERE id = 'b-dok'`);
  },
  40: async (c) => {
    const is = (ok, what) => {
      if (!ok) throw new Error(`Arbeitsbereiche: ${what}`);
    };
    const fails = (sql) => c.query(sql).then(() => false, () => true);
    await c.query(`INSERT INTO users (id, username, email, password_hash, role) VALUES (941, 'a41', 'a41@example.org', 'x', 'user'), (942, 'a42', 'a42@example.org', 'x', 'user'), (943, 'a43', 'a43@example.org', 'x', 'user')`);
    await c.query(`INSERT INTO teams (id, name) VALUES (941, 'Bereichsteam')`);
    await c.query(`INSERT INTO team_members (team_id, user_id, role) VALUES (941, 941, 'member'), (941, 942, 'external'), (941, 943, 'admin')`);
    await c.query(`INSERT INTO boards (id, name, owner_id) VALUES ('b-ab', 'Im Bereich', 1)`);
    is(!(await c.query('SELECT 1 FROM workspace_access')).rows.length, 'Rechte ohne Arbeitsbereich');
    await c.query(`INSERT INTO workspaces (id, name) VALUES (941, 'Raum')`);
    await c.query(`INSERT INTO workspace_sections (id, workspace_id, name) VALUES (941, 941, 'Eins')`);
    await c.query(`INSERT INTO workspace_boards (board_id, workspace_id, section_id) VALUES ('b-ab', 941, 941)`);
    await c.query(`INSERT INTO workspace_members (workspace_id, user_id, team_id, role) VALUES (941, 941, NULL, 'viewer'), (941, NULL, 941, 'commenter'), (941, 943, NULL, 'manager')`);
    const roles = async () => (await c.query(`SELECT user_id, role FROM workspace_access WHERE board_id = 'b-ab' ORDER BY user_id`)).rows.map((r) => `${r.user_id}:${r.role}`).join();
    // Höchste Rolle zählt, Externe kommen nicht über das Team hinein, „Verwalten“ ergibt am Board „Bearbeiten“
    is((await roles()) === '941:commenter,943:editor', `Rollen: ${await roles()}`);
    is(await fails(`INSERT INTO workspace_members (workspace_id, user_id, team_id, role) VALUES (941, 942, 941, 'viewer')`), 'Person und Team zugleich');
    is(await fails(`INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (941, 941, 'editor')`), 'Person doppelt');
    is(await fails(`INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (941, 942, 'owner')`), 'Rolle Besitzer');
    is((await c.query('SELECT 1 FROM workspace_grants WHERE workspace_id = 941')).rows.length === 4, 'ein Weg je Zeile');
    const notices = async () => (await c.query('SELECT user_id, kind, details FROM notifications WHERE workspace_id = 941')).rows;
    await c.query(`INSERT INTO notifications (user_id, kind, workspace_id, details) VALUES (1, 'workspace_access', 941, '{"people":[]}')`);
    is((await notices())[0]?.details.people.length === 0, 'Meldung an Besitzer');
    is(await fails(`INSERT INTO notifications (user_id, kind) VALUES (1, 'unbekannt')`), 'unbekannte Art einer Meldung');
    await c.query('DELETE FROM workspace_sections WHERE id = 941');
    is((await c.query(`SELECT section_id FROM workspace_boards WHERE board_id = 'b-ab'`)).rows[0]?.section_id === null, 'Board ohne Abschnitt fehlt');
    await c.query('DELETE FROM teams WHERE id = 941');
    is((await roles()) === '941:viewer,943:editor', `nach dem Löschen des Teams: ${await roles()}`);
    await c.query('DELETE FROM users WHERE id IN (941, 942, 943)');
    is((await roles()) === '', 'Rechte gelöschter Konten');
    await c.query('DELETE FROM workspaces WHERE id = 941');
    is(!(await c.query(`SELECT 1 FROM notifications WHERE kind = 'workspace_access'`)).rows.length, 'Meldung ohne Arbeitsbereich bleibt');
    is((await c.query(`SELECT 1 FROM boards WHERE id = 'b-ab'`)).rows.length === 1, 'Board mit dem Arbeitsbereich gelöscht');
    await c.query(`DELETE FROM boards WHERE id = 'b-ab'`);
  },
  41: async (c) => {
    const is = (ok, what) => {
      if (!ok) throw new Error(`Synchronisierte Kopien: ${what}`);
    };
    const count = async () => (await c.query('SELECT id, created_by FROM synced_areas')).rows;
    await c.query(`INSERT INTO users (id, username, email, password_hash, role) VALUES (951, 'a51', 'a51@example.org', 'x', 'user')`);
    await c.query(`INSERT INTO boards (id, name, owner_id) VALUES ('b-sy', 'Original', 1)`);
    const add = (id) => c.query(`INSERT INTO synced_areas (id, board_id, element_ids, fingerprint, created_by) VALUES ($1, 'b-sy', ARRAY['a', 'b'], 'f', 951) ON CONFLICT (board_id, fingerprint) DO NOTHING`, [id]);
    await add('eins');
    await add('zwei');
    is((await count()).map((r) => r.id).join() === 'eins', 'gleicher Ausschnitt doppelt');
    await c.query('DELETE FROM users WHERE id = 951');
    is((await count())[0]?.created_by === null, 'Verweis geht mit dem Konto verloren');
    await c.query(`DELETE FROM boards WHERE id = 'b-sy'`);
    is(!(await count()).length, 'Verweis überlebt das Board');
  },
  42: async (c) => {
    const is = (ok, what) => {
      if (!ok) throw new Error(`KI-Funktionen: ${what}`);
    };
    // Bestehende Stufen mit Grenzen schließen KI aus, solche ohne Grenzen nicht (Beispiele aus Seed 34); Boards bleiben ohne Sperre
    const rows = (await c.query('SELECT no_links, no_guests, no_copy, no_ai FROM board_classes')).rows;
    is(rows.some((r) => r.no_ai) && rows.some((r) => !r.no_ai) && rows.every((r) => r.no_ai === (r.no_links || r.no_guests || r.no_copy)), 'bestehende Stufen falsch vorbelegt');
    is((await c.query('SELECT ai_off FROM boards')).rows.every((r) => r.ai_off === false), 'bestehendes Board gesperrt');
    is((await c.query(`INSERT INTO board_classes (name, color, position) VALUES ('Ohne Angabe', '#2f9e44', 9) RETURNING no_ai`)).rows[0].no_ai === false, 'Vorgabe für neue Stufen');
  },
  43: async (c) => {
    const is = (ok, what) => {
      if (!ok) throw new Error(`Rundgänge: ${what}`);
    };
    const one = async (sql, args) => (await c.query(sql, args)).rows[0];
    const old = await one(`SELECT cut_at, can_cut, client_key, duration_ms, track FROM board_recordings WHERE board_id = 'b1'`);
    is(old && old.cut_at === null && old.can_cut === true && old.client_key === null && old.duration_ms === 1000 && Array.isArray(old.track), 'bestehende Aufzeichnung verändert');
    // Kürzen ohne Aufbewahrung hinterlässt nichts, mit Aufbewahrung jede Fassung davor
    await c.query(`INSERT INTO boards (id, name, owner_id) VALUES ('b-film', 'Rundgang', 1)`);
    const id = (await one(`INSERT INTO board_recordings (board_id, author_name, title, duration_ms, track, audio, audio_type) VALUES ('b-film', 'A', 'Rundgang', 5000, '[1]', '\\x010203', 'video/webm; codecs="vp8"') RETURNING id`)).id;
    // Kennung: je Person und Board einmal, ohne Kennung beliebig oft
    const add = (user, key) => c.query(`INSERT INTO board_recordings (board_id, created_by, author_name, title, duration_ms, track, client_key) VALUES ('b-film', $1, 'A', 'R', 1000, '[]', $2)
      ON CONFLICT (board_id, created_by, client_key) WHERE client_key IS NOT NULL DO NOTHING`, [user, key]).then((r) => r.rowCount);
    is([await add(1, 'k'), await add(1, 'k'), await add(1, null), await add(1, null)].join() === '1,0,1,1', 'Kennung der Aufnahme');
    await c.query(`DELETE FROM board_recordings WHERE board_id = 'b-film' AND id <> $1`, [id]);
    const cut = (ms, data) => c.query('UPDATE board_recordings SET duration_ms = $2, audio = $3, cut_at = now() WHERE id = $1', [id, ms, Buffer.from(data)]);
    const kept = async () => (await c.query(`SELECT meta->>'durationMs' AS ms, octet_length(content) AS n FROM legal_archive WHERE board_id = 'b-film' ORDER BY id`)).rows.map((r) => `${r.ms}:${r.n}`).join();
    await cut(4000, [1, 2]);
    is(await kept() === '', 'ohne Aufbewahrung zurückgehalten');
    const hold = (await one(`INSERT INTO legal_holds (label, target, created_by) VALUES ('Az. 43', 'board', 1) RETURNING id`)).id;
    await c.query('INSERT INTO legal_hold_boards (hold_id, board_id) VALUES ($1, $2)', [hold, 'b-film']);
    await cut(3000, [1]);
    await c.query('UPDATE board_recordings SET title = $2 WHERE id = $1', [id, 'Anders']);
    await cut(2000, []);
    is(await kept() === '4000:2,3000:1', `frühere Fassungen: ${await kept()}`);
    await c.query(`UPDATE legal_holds SET ended_at = now() - interval '8 days' WHERE id = $1`, [hold]);
    await c.query(`DELETE FROM boards WHERE id = 'b-film'`);
    // Bestand für 44: gesperrte Konten verschiedener Herkunft und Prüfungen zu gelöschten Elementen
    const people = [[961, 'disabled'], [962, 'disabled'], [963, 'disabled'], [964, 'disabled'], [965, 'active']];
    for (const [uid, status] of people) await c.query(`INSERT INTO users (id, username, email, password_hash, role, status) VALUES ($1, $2, $3, 'x', 'user', $4)`, [uid, `sperre${uid}`, `sperre${uid}@example.org`, status]);
    const event = (uid, name, details, ago) => c.query(`INSERT INTO audit_log (event, user_id, details, at) VALUES ($1, $2, $3, now() - make_interval(hours => $4))`, [name, uid, JSON.stringify(details), ago]);
    await event(962, 'admin_user_updated', { changes: ['status'] }, 9);
    await event(962, 'scim_user_disabled', {}, 5);
    await event(962, 'admin_user_updated', { changes: ['displayName'] }, 1); // ohne Statuswechsel
    await event(963, 'scim_user_disabled', {}, 5);
    await event(963, 'admin_user_updated', { changes: ['status'] }, 1);
    await event(964, 'scim_user_created', {}, 5);
    await event(965, 'scim_user_disabled', {}, 5);
    await c.query(`INSERT INTO boards (id, name, owner_id) VALUES ('b-weg', 'Gelöschtes', 1)`);
    await c.query(`INSERT INTO elements (board_id, id, data) VALUES ('b-weg', 'da', '{"id":"da","type":"frame"}')`);
    await c.query(`INSERT INTO deleted_elements (board_id, id, type, data, concealed) VALUES ('b-weg', 'offen', 'frame', '{"id":"offen","type":"frame"}', false),
      ('b-weg', 'drin', 'card', '{"id":"drin","type":"card"}', true), ('b-weg', 'zu', 'frame', '{"id":"zu","type":"frame","concealed":true}', false), ('b-weg', 'da', 'frame', '{"id":"da","type":"frame"}', true)`);
    for (const e of ['da', 'offen', 'drin', 'zu', 'vergessen']) await c.query(`INSERT INTO reviews (board_id, element_id) VALUES ('b-weg', $1)`, [e]);
    // Meldungen: zu Vorhandenem, zu einem gelöschten Kommentar, zum Board selbst
    await c.query(`INSERT INTO elements (board_id, id, data) VALUES ('b-weg', 'kommentar', '{"id":"kommentar","type":"comment"}')`);
    for (const [kind, el] of [['comment', 'kommentar'], ['comment', 'weg1'], ['mention', 'weg2'], ['reply', 'weg3'], ['board_shared', null]]) await c.query(`INSERT INTO notifications (user_id, kind, board_id, element_id) VALUES (1, $1, 'b-weg', $2)`, [kind, el]);
  },
  44: async (c) => {
    const is = (ok, what) => {
      if (!ok) throw new Error(`Sperren und Prüfungen: ${what}`);
    };
    const by = (await c.query('SELECT id, disabled_by FROM users WHERE id BETWEEN 961 AND 965 ORDER BY id')).rows.map((r) => `${r.id}:${r.disabled_by}`).join();
    is(by === '961:admin,962:scim,963:admin,964:scim,965:null', `Herkunft der Sperren: ${by}`);
    const kept = (await c.query(`SELECT element_id FROM reviews WHERE board_id = 'b-weg' AND restricted ORDER BY element_id`)).rows.map((r) => r.element_id).join();
    is(kept === 'drin,zu', `nur für Moderierende: ${kept}`);
    const news = (await c.query(`SELECT kind, element_id FROM notifications WHERE board_id = 'b-weg' ORDER BY kind`)).rows.map((r) => `${r.kind}:${r.element_id}`).join();
    is(news === 'board_shared:null,comment:kommentar', `Meldungen zu Gelöschtem: ${news}`);
    is((await c.query('SELECT aside, buried FROM board_trackers')).rows.every((r) => JSON.stringify(r) === '{"aside":{},"buried":[]}'), 'bestehende Verbindung zum Ticketsystem');
    await c.query('DELETE FROM users WHERE id BETWEEN 961 AND 965');
    await c.query(`DELETE FROM audit_log WHERE event LIKE 'scim_user_%' OR event = 'admin_user_updated'`);
    await c.query(`DELETE FROM boards WHERE id = 'b-weg'`);
    // Bestand für 45: eine Datei, auf die nichts verweist, und ein Zugriffstoken
    await c.query(`INSERT INTO boards (id, name, owner_id) VALUES ('b-lose', 'Mit Datei', 1)`);
    await c.query(`INSERT INTO board_files (board_id, id, name, mime, size, sha256, data, created_at) VALUES ('b-lose', 'alt00001', 'Alt.pdf', 'application/pdf', 3, 'x', '\\x010203', now() - interval '30 days')`);
    await c.query(`INSERT INTO api_tokens (user_id, name, token_hash, prefix, scope, expires_at) VALUES (1, 'Wiederholung', 'hash45', 'vbp_wdh', 'write', now() + interval '30 days')`);
  },
  45: async (c) => {
    const is = (ok, what) => {
      if (!ok) throw new Error(`Dateien, Kopien, Wiederholungen: ${what}`);
    };
    const n = async (table) => (await c.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;
    is((await c.query('SELECT conflicts FROM board_trackers')).rows.every((r) => r.conflicts === 0), 'bestehende Ticketverbindung');
    // Bestehende Dateien bleiben, ihre Frist hat noch nicht begonnen
    const file = (await c.query(`SELECT loose_since, encode(data, 'hex') AS data FROM board_files WHERE board_id = 'b-lose'`)).rows;
    is(file.length === 1 && file[0].loose_since === null && file[0].data === '010203', 'bestehende Datei');
    const token = (await c.query(`SELECT id FROM api_tokens WHERE token_hash = 'hash45'`)).rows[0].id;
    const claim = () => c.query(`INSERT INTO api_replays (token_id, key_hash, print, ref) VALUES ($1, 'k', 'p', 'r') ON CONFLICT DO NOTHING`, [token]);
    is((await claim()).rowCount === 1 && (await claim()).rowCount === 0, 'Schlüssel je Token nur einmal');
    await c.query(`INSERT INTO unfinished_copies (board_id) VALUES ('b-lose')`);
    await c.query(`INSERT INTO cloud_revokes (base_url, secret) VALUES ('https://cloud.example', 'v1.x')`);
    is((await c.query('SELECT internal, due_at <= now() AS due FROM cloud_revokes')).rows.map((r) => `${r.internal}:${r.due}`).join() === 'false:true', 'Widerruf sofort fällig');
    // Mit dem Token und dem Board geht, was dazu vorgemerkt ist
    await c.query('DELETE FROM api_tokens WHERE id = $1', [token]);
    await c.query(`DELETE FROM boards WHERE id = 'b-lose'`);
    is((await n('api_replays')) === 0 && (await n('unfinished_copies')) === 0, 'Vormerkungen überleben Token oder Board');
    await c.query('DELETE FROM cloud_revokes');
    // Aufbewahrung einer Person: Boards, die sie beim Löschen eines Kontos übernimmt, zählen nicht dazu, alle anderen wie bisher
    await c.query(`INSERT INTO users (id, username, email, password_hash, role) VALUES (945, 'uebernimmt', 'uebernimmt@example.org', 'scrypt$16384$8$1$x$y', 'admin')`);
    const hold = (await c.query(`INSERT INTO legal_holds (label, target, user_id, target_name, created_by) VALUES ('Az. 45', 'user', 945, 'uebernimmt', 1) RETURNING id`)).rows[0].id;
    await c.query(`INSERT INTO boards (id, name, owner_id) VALUES ('b45-erbe', 'Fremd', 1), ('b45-gabe', 'Übertragen', 1)`);
    await c.query(`SELECT set_config('vibeboard.handover', 'on', false)`);
    await c.query(`UPDATE boards SET owner_id = 945 WHERE id = 'b45-erbe'`);
    await c.query(`INSERT INTO boards (id, name, owner_id) VALUES ('b45-neu', 'Neu', 945)`);
    await c.query(`SELECT set_config('vibeboard.handover', '', false)`);
    await c.query(`UPDATE boards SET owner_id = 945 WHERE id = 'b45-gabe'`);
    is((await c.query('SELECT board_id FROM legal_hold_boards WHERE hold_id = $1 ORDER BY board_id', [hold])).rows.map((r) => r.board_id).join() === 'b45-gabe,b45-neu', 'Aufbewahrung bei der Übernahme');
    await c.query(`UPDATE legal_holds SET ended_at = now() - interval '8 days' WHERE id = $1`, [hold]);
    await c.query('DELETE FROM legal_holds WHERE id = $1', [hold]);
    await c.query(`DELETE FROM boards WHERE id LIKE 'b45-%'`);
    await c.query('DELETE FROM users WHERE id = 945');
    // Bestand für 46: Vorlage mit zwei Elementen, Version mit einer Datei
    await c.query(`INSERT INTO user_templates (name, owner_id, data) VALUES ('Zwei', 1, '[{"id":"a"},{"id":"b"}]')`);
    await c.query(`INSERT INTO board_versions (board_id, name, data) VALUES ('b1', 'Mit Datei', '[{"id":"x","type":"file","fileId":"datei-alt"},{"id":"y"}]')`);
  },
  46: async (c) => {
    const is = (ok, what) => {
      if (!ok) throw new Error(`Überlast: ${what}`);
    };
    const one = async (sql, args) => (await c.query(sql, args)).rows[0];
    is((await one(`SELECT element_count FROM user_templates WHERE name = 'Zwei'`)).element_count === 2, 'Elementzahl bestehender Vorlagen');
    await c.query(`INSERT INTO user_templates (name, owner_id, data) VALUES ('Drei', 1, '[{"id":"a"},{"id":"b"},{"id":"c"}]')`);
    is((await one(`SELECT element_count FROM user_templates WHERE name = 'Drei'`)).element_count === 3, 'Elementzahl neuer Vorlagen');
    await c.query(`DELETE FROM user_templates WHERE name IN ('Zwei', 'Drei')`);
    // Bestehende Versionen: unbekannt, bis der Server sie nachträgt. Neue sofort.
    is((await one(`SELECT file_ids FROM board_versions WHERE name = 'Mit Datei'`)).file_ids === null, 'bestehende Version gilt nicht als ausgewertet');
    await c.query('UPDATE board_versions SET file_ids = version_file_ids(data) WHERE file_ids IS NULL');
    is((await one(`SELECT file_ids FROM board_versions WHERE name = 'Mit Datei'`)).file_ids.join() === 'datei-alt', 'Dateien einer bestehenden Version');
    is((await one(`INSERT INTO board_versions (board_id, name, data) VALUES ('b1', 'Neu 46', '[{"id":"x","fileId":"n1"},{"id":"y","fileId":"n1"},{"id":"z","fileId":"n2"},{"id":"q","fileId":7}]') RETURNING file_ids`)).file_ids.sort().join() === 'n1,n2', 'Dateien einer neuen Version');
    is((await one(`INSERT INTO board_versions (board_id, name, data) VALUES ('b1', 'Neu 46', '[]') RETURNING file_ids`)).file_ids.length === 0, 'Version ohne Dateien');
    await c.query(`DELETE FROM board_versions WHERE name IN ('Mit Datei', 'Neu 46')`);
    // Bestand für 47: Paket mit Lücke und leeres Paket
    await c.query(`INSERT INTO shape_packs (id, name) VALUES ('p47luecke', 'Mit Lücke'), ('p47leer', 'Leer')`);
    await c.query(`INSERT INTO shape_pack_icons (pack_id, n, name, drawing) VALUES ('p47luecke', 1, 'Eins', '{}'), ('p47luecke', 40, 'Vierzig', '{}')`);
  },
  47: async (c) => {
    const next = Object.fromEntries((await c.query('SELECT id, next_n FROM shape_packs')).rows.map((r) => [r.id, r.next_n]));
    if (next.p47luecke !== 41 || next.p47leer !== 0 || next.abc123 !== 1) throw new Error(`Formenpakete: nächste Nummer ${JSON.stringify(next)}`);
    await c.query(`DELETE FROM shape_packs WHERE id LIKE 'p47%'`);
  },
  48: async (c) => {
    // Bestehende Konten haben nichts gewählt; neue Werte nimmt die Spalte an, andere nicht
    if ((await c.query('SELECT count(*)::int AS n FROM users WHERE color_scheme IS NOT NULL')).rows[0].n) throw new Error('Design: Vorgabe ist nicht leer');
    await c.query(`UPDATE users SET color_scheme = 'dark' WHERE id = 1`);
    // Bestand für 49: eine entschiedene Prüfung mit früherer Runde und eine, die noch auf beide wartet
    await c.query(`INSERT INTO users (id, username, email, password_hash, role) VALUES (949, 'bleibt', 'bleibt@example.org', 'scrypt$16384$8$1$x$y', 'user'), (950, 'geht', 'geht49@example.org', 'scrypt$16384$8$1$x$y', 'user')`);
    await c.query(`INSERT INTO boards (id, name, owner_id) VALUES ('b49', 'Geprüft', 1)`);
    await c.query(`INSERT INTO reviews (id, board_id, element_id, note, round) VALUES (949, 'b49', 'e1', 'Bitte prüfen', 2), (950, 'b49', 'e2', 'Hinweis', 1)`);
    await c.query(`INSERT INTO review_people (review_id, user_id, decision, comment) VALUES (949, 949, 'approved', ''), (949, 950, 'rejected', 'zu lang'), (950, 949, NULL, ''), (950, 950, NULL, '')`);
    await c.query(`INSERT INTO review_rounds (id, review_id, round) VALUES (949, 949, 1)`);
    await c.query(`INSERT INTO review_round_people (round_id, user_id, decision, comment) VALUES (949, 949, NULL, ''), (949, 950, 'changes', 'kürzen')`);
  },
  49: async (c) => {
    const is = (ok, what) => {
      if (!ok) throw new Error(`Prüfungen: ${what}`);
    };
    const people = async (table = 'review_people', key = 'review_id') => (await c.query(`SELECT * FROM ${table} WHERE ${key} IN (949, 950) ORDER BY ${key}, user_id NULLS LAST`)).rows.map((r) => `${r[key]}:${r.user_id}:${r.user_name}:${r.decision}:${r.comment}`).join();
    is(await people() === '949:949:null:approved:,949:950:null:rejected:zu lang,950:949:null:null:,950:950:null:null:', `bestehende Einträge → ${await people()}`);
    is(await c.query('INSERT INTO review_people (review_id, user_id) VALUES (949, 949)').then(() => null, (e) => e.code) === '23505', 'Person doppelt in einer Prüfung');
    // Aufbewahrung: Was eine spätere Entscheidung ersetzt, bleibt zurück, Leeren beim erneuten Vorlegen nicht
    const hold = (await c.query(`INSERT INTO legal_holds (label, target, target_name, created_by) VALUES ('Az. 49', 'board', 'Geprüft', 1) RETURNING id`)).rows[0].id;
    await c.query(`INSERT INTO legal_hold_boards (hold_id, board_id) VALUES ($1, 'b49')`, [hold]);
    const kept = async () => (await c.query(`SELECT meta::text AS m FROM legal_archive WHERE board_id = 'b49' ORDER BY id`)).rows.map((r) => r.m);
    await c.query(`UPDATE review_people SET decision = 'rejected', comment = 'viel zu lang' WHERE review_id = 949 AND user_id = 950`);
    await c.query(`UPDATE review_people SET decision = NULL, comment = '' WHERE review_id = 949 AND user_id = 949`);
    await c.query(`UPDATE review_people SET decision = 'approved' WHERE review_id = 949 AND user_id = 949`);
    await c.query(`UPDATE reviews SET note = 'Neuer Hinweis' WHERE id = 950`);
    await c.query(`UPDATE reviews SET note = 'Runde drei', round = 3 WHERE id = 949`);
    const list = await kept();
    is(list.length === 2 && list[0].includes('"zu lang"') && list[0].includes('kürzen') && list[1].includes('"Hinweis"'), `zurückgehalten → ${list.join(' | ')}`);
    await c.query(`UPDATE legal_holds SET ended_at = now() - interval '8 days' WHERE id = $1`, [hold]);
    // Mit dem Konto geht nur, was noch aussteht
    await c.query('DELETE FROM users WHERE id = 950');
    is(await people() === '949:949:null:approved:,949:null:geht:rejected:viel zu lang,950:949:null:null:', `Konto gelöscht → ${await people()}`);
    is(await people('review_round_people', 'round_id') === '949:949:null:null:,949:null:geht:changes:kürzen', `frühere Runde → ${await people('review_round_people', 'round_id')}`);
    const { r } = (await c.query('SELECT legal_review(949)::text AS r')).rows[0];
    is(r.split('"geht"').length === 3 && r.includes('viel zu lang') && r.includes('kürzen'), `Export → ${r}`);
    await c.query('DELETE FROM legal_holds WHERE id = $1', [hold]);
    await c.query(`DELETE FROM boards WHERE id = 'b49'`);
    await c.query('DELETE FROM users WHERE id = 949');
    // Bestand für 50: Links der Besitzerin, eines früheren Mitbesitzers, einer Person, die das Board übertragen hat, und ohne Person
    await c.query(`INSERT INTO users (id, username, email, password_hash, role) SELECT n, 'l' || n, 'l' || n || '@example.org', 'scrypt$16384$8$1$x$y', 'user' FROM unnest(ARRAY[501, 502, 503]) n`);
    await c.query(`INSERT INTO boards (id, name, owner_id) VALUES ('b50', 'Links', 501)`);
    await c.query(`INSERT INTO board_members (board_id, user_id, role) VALUES ('b50', 502, 'viewer'), ('b50', 503, 'editor')`);
    for (const by of [501, 502, 503, null]) {
      await c.query(`INSERT INTO guest_links (board_id, token_hash, role, created_by, expires_at) VALUES ('b50', 'g50-' || COALESCE($1::text, 'leer'), 'viewer', $1::bigint, now() + interval '1 day')`, [by]);
      await c.query(`INSERT INTO board_embeds (board_id, token_hash, created_by) VALUES ('b50', 'e50-' || COALESCE($1::text, 'leer'), $1::bigint)`, [by]);
    }
    await c.query(`INSERT INTO audit_log (event, user_id, details, at) VALUES ('board_owner_transferred', 501, '{"board": "b50", "from": "503"}', now() + interval '1 second')`);
  },
  50: async (c) => {
    const open = async () => (await c.query(`SELECT string_agg(split_part(token_hash, '-', 1) || created_by, ',' ORDER BY token_hash) AS x FROM (SELECT token_hash, created_by, revoked_at FROM guest_links WHERE board_id = 'b50'
      UNION ALL SELECT token_hash, created_by, revoked_at FROM board_embeds WHERE board_id = 'b50') l WHERE revoked_at IS NULL`)).rows[0].x;
    const is = async (want, what) => {
      const got = await open();
      if (got !== want) throw new Error(`Links im Namen eines Boards, ${what}: ${got}`);
    };
    const link = (by) => c.query(`WITH g AS (INSERT INTO guest_links (board_id, token_hash, role, created_by, expires_at) VALUES ('b50', 'g50-' || clock_timestamp(), 'viewer', $1, now() + interval '1 day'))
      INSERT INTO board_embeds (board_id, token_hash, created_by) VALUES ('b50', 'e50-' || clock_timestamp(), $1)`, [by]);
    const role = (r) => c.query(`UPDATE board_members SET role = $1 WHERE board_id = 'b50' AND user_id = 502`, [r]);
    await is('e50501,e50501,g50501,g50501', 'Bestand');
    await c.query(`UPDATE guest_links SET revoked_at = now() WHERE board_id = 'b50'`);
    await c.query(`UPDATE board_embeds SET revoked_at = now() WHERE board_id = 'b50'`);
    for (const [what, end] of [['herabgestuft', () => role('editor')], ['entfernt', () => c.query(`DELETE FROM board_members WHERE board_id = 'b50' AND user_id = 502`)], ['gelöscht', () => c.query('DELETE FROM users WHERE id = 502')]]) {
      await c.query(`UPDATE users SET status = 'active' WHERE id = 502`);
      await c.query(`INSERT INTO board_members (board_id, user_id, role) VALUES ('b50', 502, 'owner') ON CONFLICT (board_id, user_id) DO UPDATE SET role = 'owner'`);
      await link(502);
      await is('e50502,g50502', `vor „${what}“`);
      await end();
      await is(null, what);
    }
    // Gesperrt: Links ruhen nur. Wird das Board dann übertragen, enden sie.
    await link(501);
    await c.query(`UPDATE users SET status = 'disabled' WHERE id = 501`);
    await is('e50501,g50501', 'gesperrt');
    await c.query(`UPDATE boards SET owner_id = 503 WHERE id = 'b50'`);
    await is(null, 'gesperrt und übertragen');
    await c.query(`UPDATE users SET status = 'active' WHERE id = 501`);
    await c.query(`UPDATE boards SET owner_id = 501 WHERE id = 'b50'`);
    // Wer das Board abgibt, gibt die Links mit ab
    await link(501);
    await c.query(`UPDATE boards SET owner_id = 503 WHERE id = 'b50'`);
    await c.query('DELETE FROM users WHERE id = 501');
    await is('e50503,g50503', 'übertragen');
    await c.query(`DELETE FROM boards WHERE id = 'b50'`);
    await c.query('DELETE FROM users WHERE id = 503');
    await c.query(`DELETE FROM audit_log WHERE details->>'board' = 'b50'`);
  },
  51: async (c) => {
    // Der Fingerabdruck einer Zeichnung gilt ohne ihre Kennungen, auch für den Bestand
    const drawing = (pre, fill) => JSON.stringify({ vb: [0, 0, 1, 1], nodes: [['defs', {}, ['linearGradient', { id: `${pre}-0` }]], ['rect', { width: '1', fill: `url(#${pre}-0)`, stroke: fill }]] });
    await c.query(`INSERT INTO shape_pack_icons (pack_id, n, name, drawing) VALUES ('abc123', 510, 'A', $1), ('abc123', 511, 'B', $2), ('abc123', 512, 'C', $3)`, [drawing('cu-abc123-0a1b2c3d4e', 'red'), drawing('cu-abc123-ffffffffff', 'red'), drawing('cu-abc123-0a1b2c3d4e', 'blue')]);
    const { old, same, all } = (await c.query(`SELECT bool_and(print IS NOT NULL) FILTER (WHERE n < 510) AS old, count(DISTINCT print) FILTER (WHERE n IN (510, 511))::int AS same, count(DISTINCT print) FILTER (WHERE n >= 510)::int AS all FROM shape_pack_icons WHERE pack_id = 'abc123'`)).rows[0];
    if (!old || same !== 1 || all !== 2) throw new Error(`Fingerabdruck der Zeichnungen: ${JSON.stringify({ old, same, all })}`);
    await c.query(`DELETE FROM shape_pack_icons WHERE pack_id = 'abc123' AND n >= 510`);
  },
  52: async (c) => {
    // Mit dem Team oder dem Konto verschwindet nur die Zuordnung: Die Ankündigung bleibt und gilt nicht plötzlich für alle
    await c.query(`INSERT INTO users (id, username, email, password_hash, role) VALUES (952, 'sieht', 'sieht52@example.org', 'scrypt$16384$8$1$x$y', 'user')`);
    await c.query(`INSERT INTO teams (id, name, created_by) VALUES (952, 'Team 52', 952)`);
    await c.query(`INSERT INTO announcements (id, text, level, starts_at, ends_at, for_all, created_by) VALUES (52, 'Wartung', 'warn', now(), now() + interval '1 day', false, 952)`);
    await c.query('INSERT INTO announcement_teams VALUES (52, 952)');
    await c.query('INSERT INTO announcement_seen VALUES (52, 952)');
    await c.query('DELETE FROM teams WHERE id = 952');
    await c.query('DELETE FROM users WHERE id = 952');
    const { rows: [a] } = await c.query(`SELECT for_all, created_by, (SELECT count(*)::int FROM announcement_teams) + (SELECT count(*)::int FROM announcement_seen) AS left FROM announcements WHERE id = 52`);
    if (!a || a.for_all || a.created_by !== null || a.left) throw new Error(`Ankündigungen: ${JSON.stringify(a)}`);
  },
  53: async (c) => {
    const { rows: [u] } = await c.query('SELECT bool_and(notify_tasks) AS tasks, min(due_days)::int AS lo, max(due_days)::int AS hi FROM users');
    if (!u.tasks || u.lo !== 1 || u.hi !== 1) throw new Error(`Vorgaben der Konten: ${JSON.stringify(u)}`);
    for (const kind of ['assigned', 'due_soon', 'workspace_access', 'board_news']) await c.query(`INSERT INTO notifications (user_id, board_id, kind, element_id) VALUES (1, 'b1', $1, 'e1')`, [kind]);
    await c.query(`INSERT INTO users (id, username, email, password_hash, role) VALUES (953, 'faellig', 'faellig53@example.org', 'scrypt$16384$8$1$x$y', 'user')`);
    await c.query(`INSERT INTO due_told VALUES (953, 'b1', 'e1', '2027-01-01')`);
    await c.query('DELETE FROM users WHERE id = 953');
    if ((await c.query('SELECT 1 FROM due_told')).rows.length) throw new Error('Vermerke zu Erinnerungen überleben das Konto');
    // Ein lange unverändertes Board für den nächsten Schritt
    await c.query(`INSERT INTO boards (id, name, owner_id, updated_at) VALUES ('alt54', 'Alt', 1, now() - interval '900 days')`);
  },
  54: async (c) => {
    // Ein Altboard gilt nicht sofort als unbenutzt, sein Änderungsdatum bleibt
    const { rows: [b] } = await c.query(`SELECT used_at > now() - interval '1 hour' AS fresh, updated_at < now() - interval '800 days' AS old FROM boards WHERE id = 'alt54'`);
    if (!b.fresh || !b.old) throw new Error(`Letzte Nutzung bestehender Boards: ${JSON.stringify(b)}`);
    for (const kind of ['board_unused', 'board_tidied', 'due_soon']) await c.query(`INSERT INTO notifications (user_id, kind, details) VALUES (1, $1, '{"boards": ["alt54"]}')`, [kind]);
    await c.query(`INSERT INTO board_cleanup (board_id, last_day, moved_to, moved_at) VALUES ('alt54', '2027-01-01', 'trash', now())`);
    await c.query(`DELETE FROM boards WHERE id = 'alt54'`);
    if ((await c.query('SELECT 1 FROM board_cleanup')).rows.length) throw new Error('Ankündigung zum Aufräumen überlebt das Board');
  },  55: async (c) => {
    // Dateien an Karten zählen wie Kacheln, in einzelnen Elementen und in Versionen
    const ids = async (data) => (await c.query('SELECT element_file_ids($1::jsonb) AS f ORDER BY 1', [JSON.stringify(data)])).rows.map((r) => r.f).join();
    const card = { id: 'k', type: 'card', title: 'K', af_dateiEins1: { name: 'a' }, 'af_datei-zwei_2': { name: 'b' }, cf_abcd: 'x' };
    const got = [await ids(card), await ids({ id: 'd', type: 'file', fileId: 'kachel12' }), await ids({ id: 'n', type: 'sticky', af_fremd123: {}, fileId: 7 }), await ids([card, { id: 'd', type: 'file', fileId: 'kachel12' }, { id: 'x' }]), await ids([])];
    const want = ['datei-zwei_2,dateiEins1', 'kachel12', '', 'datei-zwei_2,dateiEins1,kachel12', ''];
    if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`Dateien an Elementen: ${JSON.stringify(got)}`);
    const { rows: [v] } = await c.query(`INSERT INTO board_versions (board_id, name, data) VALUES ('b1', 'Neu 55', $1) RETURNING file_ids`, [JSON.stringify([card, { id: 'd', type: 'file', fileId: 'dateiEins1' }])]);
    if (v.file_ids.sort().join() !== 'datei-zwei_2,dateiEins1') throw new Error(`Dateien an Karten in einer Version: ${v.file_ids}`);
    await c.query(`DELETE FROM board_versions WHERE name = 'Neu 55'`);
    // Für Migration 56: je Board eine Datei an einem anonymen (…a) und eine an einem Beitrag mit Namen (…n)
    const withFile = (id, file, o = {}) => ({ id, type: 'card', title: id, [`af_${file}`]: { name: 'a' }, ...o });
    const put = async (id, { els = [], version = null, gone = false }) => {
      await c.query(`INSERT INTO boards (id, name, owner_id, session) VALUES ($1, $1, 1, '{}')`, [id]);
      for (const f of ['datei-aa', 'datei-nn']) await c.query(`INSERT INTO board_files (board_id, id, name, mime, size, sha256, data, created_by) VALUES ($1, $2, 'a.pdf', 'application/pdf', 4, 'x', '\\x25504446', 1)`, [id, f]);
      for (const e of els) await c.query('INSERT INTO elements (board_id, id, data) VALUES ($1, $2, $3)', [id, e.id, JSON.stringify(e)]);
      if (version) await c.query(`INSERT INTO board_versions (board_id, name, kind, data) VALUES ($1, 'V', $2, $3)`, [id, version, JSON.stringify([withFile('a', 'datei-aa', { anon: true }), withFile('n', 'datei-nn')])]);
      if (gone) await c.query(`INSERT INTO anon_deleted (board_id, element_id) VALUES ($1, 'weg')`, [id]);
    };
    await put('a56-da', { els: [withFile('a', 'datei-aa', { anon: true }), withFile('n', 'datei-nn')] });
    await put('a56-kachel', { els: [{ id: 'a', type: 'file', fileId: 'datei-aa', anon: true }, withFile('n', 'datei-nn')] });
    await put('a56-privat', { els: [withFile('a', 'datei-aa', { anon: true, priv: '1' })] });
    await put('a56-weg', { els: [withFile('n', 'datei-nn')], gone: true });
    await put('a56-ersetzt', { version: 'restore' });
    await put('a56-ohne', { els: [withFile('a', 'datei-aa'), withFile('n', 'datei-nn')] });
  },
  56: async (c) => {
    const rows = (await c.query(`SELECT board_id || ':' || string_agg(id, '+' ORDER BY id) AS x FROM board_files WHERE board_id LIKE 'a56-%' AND anon GROUP BY board_id ORDER BY board_id`)).rows.map((r) => r.x).join();
    if (rows !== 'a56-da:datei-aa,a56-ersetzt:datei-aa,a56-kachel:datei-aa,a56-weg:datei-aa+datei-nn') throw new Error(`Dateien an anonymen Beiträgen: ${rows}`);
    const data = (await c.query(`SELECT count(*)::int AS n FROM board_files WHERE board_id LIKE 'a56-%' AND encode(data, 'hex') = '25504446' AND created_by = 1`)).rows[0].n;
    if (data !== 12) throw new Error(`Dateien nach Migration 56: ${data}`);
    await c.query(`DELETE FROM boards WHERE id LIKE 'a56-%'`);
    // Für Migration 57: ein Beitrag, der schon länger anonym ist, mit altem Namen im Verlauf
    await c.query(`INSERT INTO boards (id, name, owner_id, session) VALUES ('a57', 'a57', 1, '{}')`);
    await c.query(`INSERT INTO elements (board_id, id, data) VALUES ('a57', 'e', '{"id":"e","type":"sticky","anon":true}')`);
    await c.query(`INSERT INTO board_activity (board_id, user_id, user_name, kind, element_id) VALUES ('a57', 1, 'alt', 'created', 'e')`);
  },
  57: async (c) => {
    // Bestehendes bleibt, wie es ist: nichts vorgemerkt, nichts geändert
    const { rows: [old] } = await c.query(`SELECT user_id, user_name, (SELECT count(*)::int FROM anon_pending) AS n FROM board_activity WHERE board_id = 'a57'`);
    if (old.user_name !== 'alt' || String(old.user_id) !== '1' || old.n) throw new Error(`Verlauf nach Migration 57: ${JSON.stringify(old)}`);
    await c.query(`INSERT INTO anon_pending (board_id, element_id) VALUES ('a57', 'e')`);
    await c.query(`DELETE FROM boards WHERE id = 'a57'`);
    if ((await c.query('SELECT 1 FROM anon_pending')).rows.length) throw new Error('Vorgemerktes überlebt das Board');
    await c.query(`INSERT INTO boards (id, name, owner_id, session) VALUES ('a58', 'a58', 1, '{}')`);
  },
  58: async (c) => {
    // Von früher ist nichts als gespeichert bekannt: Wiederholtes führt der Server aus wie bisher
    const { rows: [old] } = await c.query(`SELECT saves FROM boards WHERE id = 'a58'`);
    if (JSON.stringify(old.saves) !== '[]') throw new Error(`Gespeicherte Stände nach Migration 58: ${JSON.stringify(old)}`);
    await c.query(`DELETE FROM boards WHERE id = 'a58'`);
  },
};

// Fremdschlüssel, deren Spalten kein Index anführt: Beim Löschen der Zeile, auf die sie zeigen, läse die Datenbank sonst die ganze Tabelle.
// Ein Teilindex genügt nur mit der Bedingung „nicht leer“.
const BARE_KEYS = `SELECT c.conrelid::regclass::text || '(' || (SELECT string_agg(a.attname, ', ') FROM pg_attribute a WHERE a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)) || ')' AS name
  FROM pg_constraint c WHERE c.contype = 'f' AND c.connamespace = $1::regnamespace AND NOT EXISTS (
    SELECT 1 FROM pg_index i JOIN pg_class ic ON ic.oid = i.indexrelid JOIN pg_am am ON am.oid = ic.relam
     WHERE i.indrelid = c.conrelid AND am.amname = 'btree' AND (SELECT array_agg(k ORDER BY n) FROM unnest(i.indkey::int2[]) WITH ORDINALITY AS u(k, n) WHERE n <= cardinality(c.conkey)) <@ c.conkey
       AND i.indnkeyatts >= cardinality(c.conkey) AND (i.indpred IS NULL OR pg_get_expr(i.indpred, i.indrelid) ~ '^\\(\\w+ IS NOT NULL\\)$'))
  ORDER BY 1`;

async function structure(c, schema) {
  const cols = (await c.query(
    `SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns
      WHERE table_schema = $1 ORDER BY table_name, column_name`, [schema])).rows
    .map((r) => [r.table_name, r.column_name, r.data_type, r.is_nullable, String(r.column_default || '').replace(new RegExp(schema + '\\.', 'g'), '')].join('|'));
  const idx = (await c.query(`SELECT indexname, regexp_replace(indexdef, $1 || '\\.', '', 'g') AS def FROM pg_indexes WHERE schemaname = $1 ORDER BY indexname`, [schema])).rows
    .map((r) => r.indexname + '|' + r.def);
  const cons = (await c.query(
    `SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE connamespace = $1::regnamespace ORDER BY conname`, [schema])).rows
    .map((r) => r.conname + '|' + r.def.replace(new RegExp(schema + '\\.', 'g'), ''));
  return { cols, idx, cons };
}

function diff(a, b) {
  const sa = new Set(a), sb = new Set(b);
  return { onlyFresh: a.filter((x) => !sb.has(x)), onlyUpgrade: b.filter((x) => !sa.has(x)) };
}

(async () => {
  const admin = new Pool({ connectionString: url });
  let ok = true;
  try {
    for (const s of [FRESH, UPGRADE]) {
      await admin.query(`DROP SCHEMA IF EXISTS ${s} CASCADE`);
      await admin.query(`CREATE SCHEMA ${s}`);
    }
    const fresh = poolFor(FRESH), up = poolFor(UPGRADE);
    const quiet = () => {};

    await migrateWith(fresh, { log: quiet });
    console.log(`✓ Neuinstallation: ${SCHEMA_VERSION} Migrationen angewendet`);

    for (let v = 1; v <= SCHEMA_VERSION; v++) {
      await migrateWith(up, { upTo: v, log: quiet });
      if (SEEDS[v]) await SEEDS[v](up);
      console.log(`✓ Upgrade auf Schema ${v}${SEEDS[v] ? ' (mit Beispieldaten)' : ''}`);
    }
    // Erneuter Lauf darf nichts ändern (idempotent)
    const again = await migrateWith(up, { log: quiet });
    if (again.length) { ok = false; console.error('✗ Erneuter Lauf hat Migrationen angewendet:', again); }
    else console.log('✓ Erneuter Lauf: keine Änderungen');

    const a = await structure(admin, FRESH), b = await structure(admin, UPGRADE);
    for (const k of ['cols', 'idx', 'cons']) {
      const d = diff(a[k], b[k]);
      if (d.onlyFresh.length || d.onlyUpgrade.length) {
        ok = false;
        console.error(`✗ Unterschied (${k}):`, JSON.stringify(d, null, 1));
      }
    }
    const bare = (await admin.query(BARE_KEYS, [FRESH])).rows.map((r) => r.name);
    if (bare.length) { ok = false; console.error('✗ Fremdschlüssel ohne Index:', bare.join(', ')); }
    else console.log('✓ Jeder Fremdschlüssel hat einen Index');
    if (ok) console.log('✓ Struktur nach Upgrade identisch mit Neuinstallation');

    const data = (await up.query(`SELECT (SELECT count(*) FROM users)::int u, (SELECT count(*) FROM elements)::int e,
      (SELECT email_verified_at IS NOT NULL FROM users WHERE id = 1) verified, (SELECT text FROM (SELECT data->>'text' AS text FROM elements WHERE id = 'e1') x) t`)).rows[0];
    if (data.u !== 1 || data.e !== 1 || data.t !== 'Hallo' || !data.verified) { ok = false; console.error('✗ Daten nicht erhalten:', data); }
    else console.log('✓ Daten aus Version 1 erhalten (bestehende Konten gelten als bestätigt)');
    await fresh.end();
    await up.end();
  } catch (e) {
    ok = false;
    console.error('✗ Fehler:', e.message);
  } finally {
    for (const s of [FRESH, UPGRADE]) await admin.query(`DROP SCHEMA IF EXISTS ${s} CASCADE`).catch(() => {});
    await admin.end();
  }
  console.log(ok ? '\nUpgrade-Test bestanden.' : '\nUpgrade-Test FEHLGESCHLAGEN.');
  process.exit(ok ? 0 : 1);
})();
