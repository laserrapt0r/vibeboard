'use strict';
// Systemeinstellungen (Tabelle settings, ein Schlüssel pro Bereich)
const db = require('./db');
const credentials = require('./credentials');
const EmbedHosts = require('../public/js/embed-hosts.js');
const crypto = require('crypto');
const { HttpError } = require('./http');

const DEFAULTS = {
  general: {
    siteName: 'vibeboard',
    baseUrl: '',             // öffentliche Adresse für Links in E-Mails, leer = aus der Anfrage
    registration: 'open',    // open | approval | closed
    notifyAdmins: true,      // Admins bei neuen Registrierungen benachrichtigen
  },
  security: {
    passwordMinLength: 12,   // NIST SP 800-63B empfiehlt mind. 8, besser 12–15
    hibpCheck: false,        // Kennwörter mit „Have I Been Pwned“ abgleichen (externer Dienst, k-Anonymität)
    blockDisposable: true,   // Wegwerf-E-Mail-Domains sperren
    blockedDomains: '',      // zusätzliche gesperrte Domains
    allowedDomains: '',      // falls gesetzt: nur diese Domains zulassen
    requireMfaAdmins: false, // Administration nur mit Zwei-Faktor-Anmeldung
    requireMfaAll: false,    // zweiter Faktor für alle Konten, die sich hier mit einem Kennwort anmelden
    requireVirusScan: true,  // Uploads ablehnen, wenn kein Virenscanner eingerichtet ist
    idleMinutes: 0,          // Abmeldung nach so vielen Minuten ohne Eingabe (0 = aus, sonst 5–1440)
    idleGuests: false,       // gilt auch für Gäste
    linkWarning: 'off',      // off | ask | always – vor fremden Seiten das Ziel zeigen; bei ask kann jede Person einzelne Seiten ausnehmen
    virusScanFailOpen: false, // Uploads annehmen, wenn der Scanner vorübergehend nicht erreichbar ist
  },
  auth: {
    localLogin: 'all',       // all | admins – wer sich mit einem lokalen Kennwort anmelden darf (Notzugang für Admins bleibt immer)
    provision: 'active',     // active | pending | off – was bei der ersten externen Anmeldung geschieht
    sessionHours: 168,       // Gültigkeit extern angemeldeter Sitzungen
    autoSso: '',             // leer | oidc | kerberos – Anmeldeseite leitet direkt weiter
  },
  oidc: {
    enabled: false,
    label: 'Keycloak',
    issuer: '',              // z. B. https://sso.example.org/realms/firma
    clientId: '',
    clientSecret: '',
    scopes: 'openid email profile',
    requiredRole: '',        // nur Personen mit dieser Rolle oder Gruppe dürfen sich anmelden
    adminRole: '',           // Rolle oder Gruppe für Administrationsrechte
    trustUnverifiedEmail: false,
  },
  ldap: {
    enabled: false,
    url: '',                 // ldaps://dc.example.org:636
    startTls: false,
    rejectUnauthorized: true,
    caCert: '',              // eigene Zertifizierungsstelle (PEM)
    bindDn: '',              // Dienstkonto
    bindPassword: '',
    baseDn: '',              // z. B. DC=example,DC=org
    // Vorbelegt für Active Directory: Personen, keine deaktivierten Konten
    userFilter: '(&(objectCategory=person)(objectClass=user)(!(userAccountControl:1.2.840.113556.1.4.803:=2))(|(sAMAccountName={login})(userPrincipalName={login})(mail={login})))',
    attrId: 'objectGUID',
    attrLogin: 'sAMAccountName',
    attrEmail: 'mail',
    attrName: 'displayName',
    attrGroups: 'memberOf',
    nestedGroups: false,     // verschachtelte Gruppen auflösen (nur Active Directory)
    requiredGroup: '',       // DN der Gruppe, die Zugang erhält
    adminGroup: '',          // DN der Gruppe für Administrationsrechte
  },
  kerberos: {
    enabled: false,
    label: 'Windows-Anmeldung',
    realm: '',               // z. B. EXAMPLE.ORG
    servicePrincipal: '',    // leer = HTTP/<Host der öffentlichen Adresse>
    emailDomain: '',         // ohne LDAP Pflicht: Adresse = Kurzname@Domain
  },
  saml: {
    enabled: false,
    label: 'Firmen-Login',
    entryPoint: '',          // Anmeldeadresse des Identitätsanbieters
    issuer: '',              // eigene Kennung (Entity ID), leer = öffentliche Adresse
    idpCert: '',             // Signaturzertifikat des Identitätsanbieters (PEM)
    attrEmail: 'email',
    attrName: 'displayName',
    attrGroups: 'groups',
    trustEmail: false,       // Adressen dieses Anbieters sind bestätigt: Voraussetzung, um Konten darüber zu verknüpfen oder anzulegen
    requiredGroup: '',
    adminGroup: '',
  },
  scim: {
    enabled: false,
    tokenHash: '',           // nur der Hash des Tokens
  },
  design: {
    accent: '',              // Akzentfarbe der Oberfläche
    palette: '',             // Farben für Formen und Text, leer = Standard
    stickyColors: '',        // Farben für Notizen, leer = Standard
    hideBuiltin: false,      // nur zentrale und eigene Vorlagen anbieten
    shapePacksOff: '',       // abgeschaltete Formenpakete, leer = alle eingebauten verfügbar
  },
  images: {
    search: false,           // Bildsuche bei Pixabay: Der Server fragt den Anbieter – bewusst einschalten
    pixabayKey: '',          // eigener API-Schlüssel der Installation
  },
  ai: {
    enabled: false,          // KI-Funktionen: Der Server schickt ausgewählte Boardinhalte an den eingetragenen Anbieter – bewusst einschalten
    kind: '',                // Schnittstelle: openai (kompatible Chat-Schnittstelle, auch eigene Modelle) | anthropic (Messages API); ohne Vorgabe
    baseUrl: '',             // Adresse des Anbieters
    internal: false,         // Server im internen Netz: private Adressen und http erlaubt, nur für genau diese Adresse
    model: '',
    aiKey: '',
    timeoutSeconds: 60,      // so lange darf eine Antwort dauern
    hourPerson: 20,          // Anfragen je Person und Stunde
    hourTotal: 200,          // Anfragen aller zusammen je Stunde
    parallel: 4,             // gleichzeitige Vorgänge aller zusammen; je Person immer einer
    dayPerson: 200000,       // gesendete und empfangene Zeichen je Person und Tag
    dayTotal: 2000000,       // gesendete und empfangene Zeichen aller zusammen je Tag
  },
  branding: {
    logo: '',                // Data-URL (PNG, JPEG oder WebP), leer = Zeichen von vibeboard
    headerColor: '',         // Kopfzeile der Übersicht, leer = Standard
    banner: '',              // Willkommenstext auf der Übersicht (reiner Text)
    helpUrl: '',             // eigene Hilfeseite, nur http(s)
    helpLabel: '',           // Beschriftung dazu
  },
  legal: {
    imprint: '',             // Impressum (einfaches Markdown)
    privacy: '',             // Datenschutzerklärung (einfaches Markdown)
    imprintUpdatedAt: '',
    privacyUpdatedAt: '',
  },
  collab: {
    mentionEmails: true,     // E-Mail bei Erwähnungen, Antworten und zugewiesenen Kommentaren (je Person abschaltbar)
    guestLinks: false,       // Gastzugang per Link ohne Konto (muss bewusst eingeschaltet werden)
    guestMaxDays: 30,        // längste Gültigkeit eines Gastlinks
    guestContributions: false, // Gaststufe „Beiträge“: eigene Notizen (muss bewusst eingeschaltet werden)
    guestCommentImages: false, // Gäste dürfen Bilder an Kommentare anhängen (muss bewusst eingeschaltet werden)
    guestNoteLimit: 50,      // Notizen, die ein Gast zugleich auf einem Board haben darf
    linkPasswordRequired: false, // neue Link-Freigaben und Gastlinks nur mit Kennwort
    linkMax: 'edit',         // höchste Stufe einer Link-Freigabe: private | view | comment | edit
    classLowering: 'owner',  // owner | admins – wer die Vertraulichkeitsstufe eines Boards senken darf (die Administration immer)
    activityFeed: false,     // Aktivitätsfeed auf der Startseite (muss bewusst eingeschaltet werden)
    feedNames: false,        // laufende Sitzungen im Feed mit Namen statt nur mit Anzahl (muss bewusst eingeschaltet werden)
    linkExpireDays: 0,       // Link-Freigaben enden, wenn sie so lange niemand nutzt (0 = nie)
    shareDefaultRole: 'editor', // vorgeschlagene Rolle beim Einladen: editor | commenter | viewer
    chat: true,              // Board-Chat (Nachrichten bleiben gespeichert, bis sie oder das Board gelöscht werden)
    accessRequests: true,    // Angemeldete ohne Recht dürfen beim Besitzer Zugriff bzw. mehr Rechte anfragen
    teamCreation: 'all',     // all | admins – wer Teams und Arbeitsbereiche anlegen darf
    teamLinks: false,        // Team-Verwaltende dürfen Einladungslinks erstellen (muss bewusst eingeschaltet werden)
    templateLinks: false,    // Besitzer dürfen Vorlagenlinks erstellen, über die Angemeldete eine eigene Kopie anlegen (muss bewusst eingeschaltet werden)
    recordings: true,        // geführte Aufzeichnungen erlauben
    recordingMaxMinutes: 10, // längste Aufzeichnung
    recordingCamera: false,  // Kamerabild in Aufzeichnungen erlauben (Gesichter sind personenbezogen – muss bewusst eingeschaltet werden)
    files: true,             // Dateianhänge (PDF, Office, Text) auf Boards erlauben
    fileMaxMb: 20,           // größte Datei
    media: true,             // Ton- und Videodateien auf Boards erlauben (nur zusammen mit files)
    mediaMaxMb: 25,          // größte Ton- oder Videodatei
    voiceComments: false,    // Sprachnachrichten in Kommentaren (Stimmen sind personenbezogen – muss bewusst eingeschaltet werden)
    voiceMaxSeconds: 120,    // längste Sprachnachricht
    storageMaxMb: 0,         // Dateien, Anhänge von Kommentaren und Aufzeichnungen je Konto zusammen (0 = unbegrenzt)
    trashDays: 30,           // so lange bleiben gelöschte Boards im Papierkorb
    webhooks: false,         // Chat-Anbindung per Webhook (Server ruft fremde Adressen auf – bewusst einschalten)
    webhookPrivate: false,   // Webhooks an interne Adressen (Intranet) zulassen
    linkPreviews: false,     // Vorschaukarten für eingefügte Adressen (Server ruft fremde Adressen auf – bewusst einschalten)
    ownShapes: true,         // Personen und Teams dürfen eigene Formen (SVG) hochladen
    urlImports: false,       // Bilder und Dateien über eine Webadresse einfügen (Server ruft fremde Adressen auf – bewusst einschalten)
    cloudFiles: false,       // Dateien aus eingetragenen Nextcloud- und WebDAV-Servern einfügen (muss bewusst eingeschaltet werden, braucht CREDENTIALS_KEY)
    boardEmbeds: false,      // Boards in andere Seiten einbetten, nur zum Ansehen (muss bewusst eingeschaltet werden)
    boardEmbedSites: '',     // Hostnamen der Seiten, die Boards einbetten dürfen, einer je Zeile (leer = keine)
    boardDisplays: false,    // Besitzer dürfen Boards auf Displays ohne Anmeldung zeigen, nur zum Ansehen (muss bewusst eingeschaltet werden)
    conference: false,       // Konferenz zum Board: hinterlegte Adresse oder Raum (muss bewusst eingeschaltet werden)
    conferenceServer: '',    // eigener Konferenzserver, auf dem Boards Räume erzeugen (leer = nur hinterlegte Adressen)
    embedHosts: '',          // Hostnamen, deren Seiten auf Boards eingebettet werden dürfen, einer je Zeile (leer = keine)
  },
  cleanup: {                 // Aufräumen unbenutzter Boards (lib/board-cleanup.js)
    days: 0,                 // so lange ohne Nutzung gilt ein Board als unbenutzt (0 = aus, sonst 30–3650)
    action: 'archive',       // archive | trash – wohin es nach der Hinweisfrist kommt
    noticeDays: 14,          // so viele Tage vorher erfahren es die Besitzer (7–60)
    scope: 'all',            // all | teams | classes – für welche Boards die Regel gilt
    ids: [],                 // Kennungen der Teams bzw. Vertraulichkeitsstufen; leer gilt sie dann für kein Board
  },
  api: {
    enabled: false,          // öffentliche API (/api/v1) mit persönlichen Zugriffstokens (muss bewusst eingeschaltet werden)
  },
  logging: {
    level: '',               // leer = Vorgabe aus LOG_LEVEL; sonst trace | debug | info | warn | error | fatal | silent
  },
  smtp: {
    host: '',
    port: 587,
    security: 'starttls',    // starttls | tls | none
    user: '',
    pass: '',
    from: '',
    rejectUnauthorized: true,
  },
};

// Kennungen der abschaltbaren Formenpakete, gleiche Liste in public/js/shape-catalog.js
const SHAPE_PACK_IDS = ['icons', 'flow', 'bpmn', 'uml', 'erd', 'dfd', 'vsm', 'arch', 'wireframe', 'net', 'it', 'k8s', 'carbon', 'kubernetes', 'electrical', 'process', 'affinity', 'redhat', 'cisco'];
// Eigene Pakete heißen „cu-<Kennung>“ (lib/routes/shape-packs.js)
const cleanShapePacks = (list) => [...new Set((Array.isArray(list) ? list : String(list || '').split(/\s+/)).filter((id) => SHAPE_PACK_IDS.includes(id) || /^cu-[a-z0-9]{6,12}$/.test(id)))].slice(0, 200);

const SECRETS = Object.values(credentials.SETTINGS).flat();
const PLAIN_LDAP_OK = /^ldap:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\/?$/i;

let cache = null, loads = 0;

// Geheimnisse stehen hier offen. Was sich nicht öffnen lässt, ist leer und steht in lost: credentials.assertReadable vor jeder Verwendung
function merge(rows) {
  const out = JSON.parse(JSON.stringify(DEFAULTS));
  for (const r of rows) if (out[r.key]) Object.assign(out[r.key], r.value);
  // Bis 4.55.3 galt jede Adresse aus SAML als bestätigt. War SAML damals eingeschaltet, bleibt es dabei, bis die Administration entscheidet (assumed).
  const saml = rows.find((r) => r.key === 'saml')?.value;
  if (saml?.enabled && saml.trustEmail === undefined) Object.assign(out.saml, { trustEmail: true, assumed: true });
  for (const [section, names] of Object.entries(credentials.SETTINGS)) {
    for (const k of names) {
      const text = credentials.openSetting(section, k, out[section][k]);
      if (text === null) out[section].lost = [...(out[section].lost || []), k];
      out[section][k] = text || '';
    }
  }
  return out;
}

async function load() {
  const turn = ++loads;
  const out = merge((await db.query('SELECT key, value FROM settings')).rows);
  if (turn === loads) cache = out; // ein später begonnenes Lesen ist neuer
  return out;
}

async function get() {
  return cache || load();
}

/* Stand eines Bereichs: Ein Formular schickt ihn beim Speichern zurück. Hat ihn inzwischen jemand anderes geändert, gilt das Formular nicht, sonst
   setzte es fremde Änderungen still zurück. Geheimnisse zählen nicht mit: Ein Formular überschreibt sie nie ungefragt, und so sagt der Stand nichts
   über sie aus. */
const stand = (section, value) => crypto.createHash('sha256').update(JSON.stringify(Object.keys(DEFAULTS[section]).filter((k) => !SECRETS.includes(k) && k !== 'tokenHash').map((k) => value[k]))).digest('hex').slice(0, 16);
const stands = (all) => Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, stand(k, all[k])]));

// Schickt die Anfrage ein ganzes Formular (mehr als die Hälfte der Angaben), muss sein Stand dabei sein. Einzelne Schalter ändern nur, was sie nennen.
function isWholeForm(section, patch) {
  const fields = Object.keys(DEFAULTS[section]).filter((k) => !SECRETS.includes(k) && !k.endsWith('UpdatedAt'));
  return fields.length > 1 && fields.filter((k) => patch[k] !== undefined).length * 2 > fields.length;
}

// Liste von E-Mail-Domains. Was sich nicht verwenden lässt, wird abgelehnt statt weggelassen: Eine leere Liste ließe jede Domain zu.
const mailDomains = (text) => text.split(/[\s,;]+/).filter(Boolean).map((given) => {
  const d = given.toLowerCase().replace(/^@/, '');
  const name = /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d) ? d : require('./team-join').cleanDomain(d); // Umlaute als Punycode, wie in Adressen
  if (!name) throw new Error(`Keine gültige E-Mail-Domain: ${given.slice(0, 100)}. Bitte ohne Platzhalter angeben, Subdomains sind eingeschlossen.`);
  return name;
}).join('\n');

// Angaben eines Bereichs prüfen und säubern; liefert den neuen Bereich mit offenen Geheimnissen
function cleaned(section, patch, cur) {
  const { lost = [], ...next } = cur;
  // Gälte das gespeicherte Geheimnis plötzlich für eine andere Stelle? at: ihre Adresse. Solange keine eingetragen war, galt es noch für keine.
  const flat = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : v);
  // Wird die Adresse oder das Konto (who) geleert, entfällt das Geheimnis: Es gehörte zu nichts mehr.
  const movedSecret = (field, at, who, more = []) => {
    if (patch[field] !== undefined || !(cur[field] || lost.length) || !cur[at]) return false;
    if ([at, who].some((k) => cur[k] && !next[k])) {
      patch[field] = next[field] = '';
      return false;
    }
    return [at, who, ...more].some((k) => flat(next[k]) !== flat(cur[k]));
  };
  for (const k of Object.keys(DEFAULTS[section])) {
    if (patch[k] === undefined || k.endsWith('UpdatedAt')) continue;
    const def = DEFAULTS[section][k];
    if (typeof def === 'number') next[k] = Number(patch[k]) || def;
    else if (typeof def === 'boolean') next[k] = !!patch[k];
    else if (Array.isArray(def)) next[k] = patch[k];
    else next[k] = SECRETS.includes(k) ? String(patch[k]) : String(patch[k]).trim();
  }
  if (section === 'design') next.shapePacksOff = cleanShapePacks(next.shapePacksOff).join(' ');
  if (section === 'general') {
    if (!['open', 'approval', 'closed'].includes(next.registration)) next.registration = 'open';
    next.baseUrl = next.baseUrl.replace(/\/+$/, '');
    if (next.baseUrl && !/^https?:\/\//i.test(next.baseUrl)) throw new Error('Die öffentliche Adresse muss mit http:// oder https:// beginnen');
    next.siteName = next.siteName.slice(0, 60) || DEFAULTS.general.siteName;
  }
  if (section === 'security') {
    next.passwordMinLength = Math.max(8, Math.min(64, Math.round(next.passwordMinLength)));
    next.idleMinutes = next.idleMinutes > 0 ? Math.max(5, Math.min(1440, Math.round(next.idleMinutes))) : 0;
    if (!['off', 'ask', 'always'].includes(next.linkWarning)) next.linkWarning = cur.linkWarning;
    for (const k of ['blockedDomains', 'allowedDomains']) if (patch[k] !== undefined) next[k] = mailDomains(next[k]);
  }
  if (section === 'legal') {
    const now = new Date().toISOString();
    for (const k of ['imprint', 'privacy']) {
      if (next[k].length > 100000) throw new Error('Der Text ist zu lang (höchstens 100.000 Zeichen).');
      if (patch[k] !== undefined && next[k] !== cur[k]) next[k + 'UpdatedAt'] = now;
    }
  }
  if (section === 'collab') {
    if (!['all', 'admins'].includes(next.teamCreation)) next.teamCreation = 'all';
    if (!['private', 'view', 'comment', 'edit'].includes(next.linkMax)) next.linkMax = cur.linkMax;
    if (!['owner', 'admins'].includes(next.classLowering)) next.classLowering = cur.classLowering;
    if (!['editor', 'commenter', 'viewer'].includes(next.shareDefaultRole)) next.shareDefaultRole = cur.shareDefaultRole;
    next.linkExpireDays = Math.max(0, Math.min(3650, Math.round(next.linkExpireDays)));
    next.guestMaxDays = Math.max(1, Math.min(365, Math.round(next.guestMaxDays)));
    next.guestNoteLimit = Math.max(1, Math.min(500, Math.round(next.guestNoteLimit) || 50));
    next.recordingMaxMinutes = Math.max(1, Math.min(30, Math.round(next.recordingMaxMinutes)));
    next.fileMaxMb = Math.max(1, Math.min(100, Math.round(next.fileMaxMb)));
    next.mediaMaxMb = Math.max(1, Math.min(100, Math.round(next.mediaMaxMb)));
    next.voiceMaxSeconds = Math.max(10, Math.min(300, Math.round(next.voiceMaxSeconds)));
    next.storageMaxMb = Math.max(0, Math.min(10000000, Math.round(next.storageMaxMb) || 0));
    next.trashDays = Math.max(1, Math.min(365, Math.round(next.trashDays)));
    const { hosts, bad, full } = EmbedHosts.parseList(next.embedHosts);
    if (bad.length) throw new Error(`Kein gültiger Hostname für eingebettete Inhalte: ${bad[0].slice(0, 100)}`);
    if (full) throw new Error('Die Liste für eingebettete Inhalte ist zu lang: höchstens 100 Hosts mit zusammen 3000 Zeichen.');
    next.embedHosts = hosts.join('\n');
    const sites = EmbedHosts.parseList(next.boardEmbedSites);
    if (sites.bad.length) throw new Error(`Kein gültiger Hostname für Seiten, die Boards einbetten: ${sites.bad[0].slice(0, 100)}`);
    if (sites.full) throw new Error('Die Liste der Seiten, die Boards einbetten, ist zu lang: höchstens 100 Hosts mit zusammen 3000 Zeichen.');
    next.boardEmbedSites = sites.hosts.join('\n');
    if (next.conferenceServer) {
      const server = require('./conference').cleanServer(next.conferenceServer);
      if (!server) throw new Error('Die Adresse des Konferenzservers muss mit https:// beginnen und darf weder Zugangsdaten noch ? oder # enthalten.');
      next.conferenceServer = server;
    }
  }
  if (section === 'auth') {
    if (!['all', 'admins'].includes(next.localLogin)) next.localLogin = 'all';
    if (!['active', 'pending', 'off'].includes(next.provision)) next.provision = 'active';
    if (!['', 'oidc', 'kerberos', 'saml'].includes(next.autoSso)) next.autoSso = '';
    next.sessionHours = Math.max(1, Math.min(720, Math.round(next.sessionHours)));
  }
  if (section === 'oidc') {
    next.issuer = next.issuer.replace(/\/+$/, '');
    next.label = next.label.slice(0, 40) || DEFAULTS.oidc.label;
    next.scopes = next.scopes.split(/\s+/).includes('openid') ? next.scopes : `openid ${next.scopes}`.trim();
    if (next.enabled && (!/^https?:\/\/\S+$/i.test(next.issuer) || !next.clientId)) throw new Error('Für Keycloak sind Aussteller-Adresse und Client-ID nötig.');
    if (movedSecret('clientSecret', 'issuer', 'clientId')) throw new Error('Aussteller-Adresse oder Client-ID haben sich geändert. Trage das Client-Geheimnis neu ein oder entferne das gespeicherte.');
  }
  if (section === 'ldap') {
    for (const k of ['attrId', 'attrLogin', 'attrEmail', 'attrName', 'attrGroups']) next[k] = next[k] || DEFAULTS.ldap[k];
    next.userFilter = next.userFilter || DEFAULTS.ldap.userFilter;
    if (next.enabled) {
      if (!/^ldaps?:\/\/\S+$/i.test(next.url) || !next.baseDn) throw new Error('Für LDAP sind Server-Adresse und Basis-DN nötig.');
      if (!next.userFilter.includes('{login}')) throw new Error('Der Suchfilter muss den Platzhalter {login} enthalten.');
      // Kennwörter nie unverschlüsselt über das Netz schicken
      if (/^ldap:/i.test(next.url) && !next.startTls && !PLAIN_LDAP_OK.test(next.url)) throw new Error('LDAP braucht eine verschlüsselte Verbindung: ldaps:// oder StartTLS.');
    }
    if (movedSecret('bindPassword', 'url', 'bindDn', ['startTls', 'rejectUnauthorized', 'caCert'])) throw new Error('Server, Dienstkonto, Verschlüsselung oder Zertifikat haben sich geändert. Trage das Kennwort neu ein oder entferne das gespeicherte.');
  }
  if (section === 'kerberos') {
    next.realm = next.realm.toUpperCase();
    next.label = next.label.slice(0, 40) || DEFAULTS.kerberos.label;
    next.emailDomain = next.emailDomain.toLowerCase().replace(/^@/, '');
    if (next.enabled && !next.realm) throw new Error('Für Kerberos ist der Realm nötig.');
  }
  if (section === 'saml') {
    // Das Formular schickt alle Anmeldemethoden zusammen: Entschieden ist erst, wer den Schalter ausschaltet oder ihn ausdrücklich bestätigt (trustChecked)
    if (patch.trustChecked || !next.trustEmail) delete next.assumed;
    next.label = next.label.slice(0, 40) || DEFAULTS.saml.label;
    for (const k of ['attrEmail', 'attrName', 'attrGroups']) next[k] = next[k] || DEFAULTS.saml[k];
    if (next.enabled && (!/^https?:\/\/\S+$/i.test(next.entryPoint) || !next.idpCert.includes('BEGIN CERTIFICATE'))) throw new Error('Für SAML sind Anmeldeadresse und Zertifikat des Identitätsanbieters nötig.');
  }
  if (section === 'design') {
    const colors = (v) => v.split(/[\s,;]+/).filter(Boolean).map((c) => c.toLowerCase());
    for (const k of ['palette', 'stickyColors']) {
      const list = colors(next[k]);
      if (!list.every((c) => /^#[0-9a-f]{6}$/.test(c))) throw new Error('Farben bitte als Hexwert angeben, z. B. #4262ff.');
      next[k] = list.slice(0, 32).join(' ');
    }
    next.accent = next.accent.toLowerCase();
    if (next.accent && !/^#[0-9a-f]{6}$/.test(next.accent)) throw new Error('Farben bitte als Hexwert angeben, z. B. #4262ff.');
  }
  if (section === 'images') {
    next.pixabayKey = next.pixabayKey.trim();
    if (next.pixabayKey && !/^[\w-]{10,100}$/.test(next.pixabayKey)) throw new Error('Der API-Schlüssel hat eine ungültige Form.');
    if (next.search && !next.pixabayKey && (patch.pixabayKey !== undefined || !lost.length)) throw new Error('Für die Bildsuche ist ein eigener API-Schlüssel nötig.');
  }
  if (section === 'ai') {
    require('./ai-provider').cleanConfig(next, cur);
    const moved = next.baseUrl !== cur.baseUrl || next.kind !== cur.kind || next.internal !== cur.internal;
    // Der gespeicherte Schlüssel gilt nur für die Adresse, für die er eingetragen wurde
    if (moved && patch.aiKey === undefined && (cur.aiKey || lost.length)) throw new Error('Schnittstelle oder Adresse haben sich geändert. Trage den Schlüssel dafür neu ein oder entferne den gespeicherten.');
    if (next.enabled && next.kind === 'anthropic' && !next.aiKey && (patch.aiKey !== undefined || !lost.length)) throw new Error('Diese Schnittstelle braucht einen API-Schlüssel.');
  }
  if (section === 'cleanup') require('./board-cleanup').cleanRule(next);
  if (section === 'branding') require('./branding').clean(next);
  if (section === 'logging') {
    next.level = next.level.toLowerCase();
    if (next.level && !['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent'].includes(next.level)) throw new Error('Unbekannte Protokollstufe.');
  }
  if (section === 'smtp') {
    if (!['starttls', 'tls', 'none'].includes(next.security)) next.security = 'starttls';
    next.port = Math.max(1, Math.min(65535, Math.round(next.port)));
    // Das gespeicherte Kennwort gilt nur für den Server und den Schutz, für die es eingetragen wurde
    if (patch.pass === undefined && (cur.pass || lost.length) && !sameMailServer(next, cur)) throw new Error('Server, Port, Benutzer oder Verschlüsselung haben sich geändert. Trage das Kennwort neu ein oder entferne das gespeicherte.');
  }
  return next;
}

// Ginge das Kennwort an denselben Server, mit demselben Benutzer und gleich gut geschützt? Auch für die Testmail mit ungespeicherten Angaben.
const sameMailServer = (a, b) => ['host', 'port', 'user', 'security'].every((k) => String(a[k]) === String(b[k])) && (a.rejectUnauthorized !== false) === (b.rejectUnauthorized !== false);

const SETTINGS_LOCK = 72617003;

/**
 * Mehrere Bereiche in einem Schritt speichern: alle oder keiner. patches: { Bereich: Angaben }.
 * known: { Bereich: Stand } aus der Oberfläche, null: Aufruf aus dem Server. check(next, before, c): weitere Prüfungen und Schritte in derselben Transaktion,
 * nur in der Datenbank, denn nach einer Verklemmung läuft beides noch einmal.
 * Ergebnis: { before, next }, jeweils alle Bereiche.
 */
async function updateAll(patches, { known = null, check = null } = {}) {
  const sections = Object.keys(patches);
  for (const k of sections) if (!Object.hasOwn(DEFAULTS, k)) throw new Error('Unbekannter Bereich: ' + k);
  const done = await db.again(() => db.tx(async (c) => {
    // Nacheinander, auch solange es zu einem Bereich noch keine Zeile gibt. Gelesen wird danach, nicht aus dem Zwischenspeicher.
    await c.query('SELECT pg_advisory_xact_lock($1)', [SETTINGS_LOCK]);
    const rows = (await c.query('SELECT key, value FROM settings ORDER BY key FOR UPDATE')).rows;
    const before = merge(rows), next = { ...before };
    for (const k of sections) {
      if (known) {
        if (known[k] === undefined && isWholeForm(k, patches[k])) throw new HttpError(409, 'Diese Seite ist älter als die Anwendung. Bitte lade sie neu und speichere noch einmal.', 'settings_changed');
        if (known[k] !== undefined && known[k] !== stand(k, before[k])) throw new HttpError(409, 'Diese Einstellungen wurden inzwischen an anderer Stelle geändert. Gespeichert wurde nichts. Bitte lade die Seite neu und trage deine Änderungen noch einmal ein.', 'settings_changed');
      }
      next[k] = cleaned(k, patches[k], before[k]);
    }
    if (check) await check(next, before, c);
    for (const k of sections) {
      const value = { ...next[k] }, row = rows.find((r) => r.key === k);
      // Nicht genannte Geheimnisse bleiben, wie sie in der Datenbank stehen: Auch nicht mehr lesbare gehen so nicht verloren
      for (const n of credentials.SETTINGS[k] || []) value[n] = patches[k][n] === undefined ? row?.value?.[n] ?? '' : credentials.packSetting(k, n, next[k][n]);
      await c.query('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [k, value]);
    }
    return { before, next };
  }));
  // Bis das neue Lesen fertig ist, gilt der bisherige Stand: Wer gerade in einer Transaktion nachsieht, braucht so nie eine zweite Verbindung
  await load().catch(() => {
    cache = null;
  });
  return done;
}

const update = async (section, patch) => (await updateAll({ [section]: patch })).next[section];

// Für die Admin-Oberfläche: Passwort nie im Klartext ausliefern
async function forAdmin() {
  const s = await get();
  const gone = (x) => ({ lost: !!x.lost?.length }); // Geheimnis gespeichert, aber nicht mehr lesbar
  return {
    stands: stands(s),
    general: s.general, security: s.security, collab: s.collab, legal: s.legal, logging: s.logging, auth: s.auth, kerberos: s.kerberos, saml: s.saml, design: s.design, branding: s.branding, api: s.api, cleanup: s.cleanup,
    images: { search: s.images.search, hasKey: !!s.images.pixabayKey, ...gone(s.images) },
    ai: { ...s.ai, aiKey: '', hasKey: !!s.ai.aiKey, ...gone(s.ai) },
    scim: { enabled: s.scim.enabled, hasToken: !!s.scim.tokenHash },
    smtp: { ...s.smtp, pass: '', hasPassword: !!s.smtp.pass, ...gone(s.smtp) },
    oidc: { ...s.oidc, clientSecret: '', hasSecret: !!s.oidc.clientSecret, ...gone(s.oidc) },
    ldap: { ...s.ldap, bindPassword: '', hasPassword: !!s.ldap.bindPassword, ...gone(s.ldap) },
  };
}

// Adresse der Installation für Meldungen, die ohne Anfrage entstehen (null: nicht festgelegt)
async function siteOrigin() {
  return (await get()).general.baseUrl || String(process.env.PUBLIC_URL || '').replace(/\/+$/, '') || null;
}

async function mailConfigured() {
  const s = await get();
  return !!(s.smtp.host && s.smtp.from);
}

async function ssoConfigured() {
  const s = await get();
  return s.oidc.enabled || s.ldap.enabled || s.kerberos.enabled || s.saml.enabled;
}

module.exports = { sameMailServer, cleanShapePacks, DEFAULTS, get, update, updateAll, forAdmin, siteOrigin, mailConfigured, ssoConfigured };
