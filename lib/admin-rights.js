'use strict';
// Vorrechte der Administration. Ist für sie die Zwei-Faktor-Anmeldung vorgeschrieben (security.requireMfaAdmins), gelten sie erst, wenn das Konto den
// zweiten Faktor hat: in der Verwaltung ebenso wie auf fremden Boards, in Teams, Arbeitsbereichen und mit Zugriffstokens. Bis dahin arbeitet die Person
// wie jede andere mit dem, was ihr gehört oder freigegeben ist, und kann den zweiten Faktor einrichten. Einzige Stelle für diese Regel, in zwei Formen:
//  - effective(user) für eine Person im Code. auth (Sitzung), api-tokens und boards.access wenden sie an; wer eine geladene Zeile aus users
//    anders auf „admin“ prüft, muss sie vorher hindurchgeben.
//  - admin('u') für Abfragen, roleNow für Prüfungen in einer Transaktion.
const db = require('./db');
const settings = require('./settings');

const EXTERNAL_HASH = '!external'; // Konto meldet sich nur extern an; passt zu keinem Kennwort
// Keycloak, SAML und Kerberos bringen ihre eigene starke Anmeldung mit; LDAP prüft nur ein Kennwort und zählt daher nicht
const STRONG = ['oidc', 'kerberos', 'saml'];

// user.account_role: die Rolle des Kontos, wenn sie gerade nicht gilt
// method: Anmeldeart der Sitzung
function judge(user, method, security) {
  if (user?.role !== 'admin' || user.admin_ok) return user;
  if (!security.requireMfaAdmins || user.totp_enabled || (user.password_hash === EXTERNAL_HASH && STRONG.includes(method))) return { ...user, admin_ok: true };
  return { ...user, role: 'user', account_role: 'admin' };
}

// Ohne method (Zugriffstoken, Hintergrund) zählt, womit das Konto verbunden ist. Ließe es sich auch über eine schwache Anmeldeart öffnen, gilt es nicht
// als stark: Von dort könnte das Token stammen. Dieselbe Regel steht in admin für Abfragen.
async function effective(user, { method, c = db } = {}) {
  if (user?.role !== 'admin' || user.admin_ok) return user;
  const { security } = await settings.get();
  if (method === undefined && security.requireMfaAdmins && !user.totp_enabled && user.password_hash === EXTERNAL_HASH) {
    const linked = (await c.query('SELECT provider FROM user_identities WHERE user_id = $1', [user.id])).rows.map((r) => r.provider);
    method = linked.find((p) => !STRONG.includes(p)) || linked[0];
  }
  return judge(user, method, security);
}

// Zwei-Faktor-Pflicht für alle lokalen Konten (security.requireMfaAll): Schuldet dieses Konto den zweiten Faktor noch? Dann lassen auth.requireUser und
// die Zugriffstokens es an nichts außer an das Einrichten. all: alle Einstellungen. method: Anmeldeart der Sitzung. Ohne sie (Zugriffstoken) zählt, ob sich das
// Konto hier mit einem Kennwort anmelden darf: Das Token könnte von dort stammen. Dieselbe Regel steht in owes für Abfragen.
function owesMfa(user, all, method) {
  if (!all.security.requireMfaAll || !user || user.role === 'guest' || user.totp_enabled || user.password_hash === EXTERNAL_HASH) return false;
  return method === undefined ? all.auth.localLogin === 'all' || isAdminAccount(user) : method === 'local';
}
const owes = (u) => `(${u}.role <> 'guest' AND NOT ${u}.totp_enabled AND ${u}.password_hash <> '${EXTERNAL_HASH}'
    AND (${u}.role = 'admin' OR COALESCE((SELECT st.value->>'localLogin' FROM settings st WHERE st.key = 'auth'), 'all') = 'all'))`;
// Aktive Konten, für die das gilt
const owing = async () => (await db.query(`SELECT u.id FROM users u WHERE u.status = 'active' AND ${owes('u')}`)).rows.map((r) => String(r.id));

const isAdminAccount = (user) => (user.account_role || user.role) === 'admin';

// SQL: Hat u (Alias für users) die Vorrechte der Administration?
const admin = (u) => `(${u}.role = 'admin' AND (${u}.totp_enabled
    OR NOT COALESCE((SELECT (st.value->>'requireMfaAdmins')::boolean FROM settings st WHERE st.key = 'security'), false)
    OR (${u}.password_hash = '${EXTERNAL_HASH}' AND (SELECT bool_and(ui.provider IN (${STRONG.map((p) => `'${p}'`).join(', ')})) FROM user_identities ui WHERE ui.user_id = ${u}.id) IS TRUE)))`;

// Geltende Rolle eines aktiven Kontos in einer Transaktion, mit Sperre auf seiner Zeile. undefined: kein aktives Konto
async function roleNow(c, uid) {
  const u = (await c.query(`SELECT u.role, ${admin('u')} AS ok FROM users u WHERE u.id = $1 AND u.status = 'active' FOR SHARE OF u`, [uid])).rows[0];
  return u && (u.role === 'admin' && !u.ok ? 'user' : u.role);
}

// Konten, deren Vorrechte gerade ruhen
const resting = async () => (await db.query(`SELECT u.id FROM users u WHERE u.role = 'admin' AND NOT ${admin('u')}`)).rows.map((r) => String(r.id));

module.exports = { EXTERNAL_HASH, judge, effective, isAdminAccount, admin, roleNow, resting, owesMfa, owes, owing };
