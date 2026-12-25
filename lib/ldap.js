'use strict';
// Anmeldung gegen LDAP / Active Directory (Suche mit Dienstkonto, danach Bind als gefundene Person)
const { Client, InvalidCredentialsError } = require('ldapts');
const auth = require('./auth');
const log = require('./log').child('ldap');
const { assertReadable } = require('./credentials');

const TIMEOUT = 8000;
// LDAP_MATCHING_RULE_IN_CHAIN: Active Directory löst verschachtelte Gruppen selbst auf
const IN_CHAIN = '1.2.840.113556.1.4.1941';

// RFC 4515: Sonderzeichen in Filterwerten maskieren, sonst ließe sich der Filter über den Anmeldenamen verändern
function escapeFilter(v) {
  return String(v).replace(/[\\*()\0]/g, (c) => '\\' + c.charCodeAt(0).toString(16).padStart(2, '0'));
}

const tlsOptions = (cfg) => ({ rejectUnauthorized: cfg.rejectUnauthorized, ...(cfg.caCert ? { ca: [cfg.caCert] } : {}) });

async function connect(cfg) {
  if (cfg.bindDn) assertReadable(cfg, 'bindPassword');
  const client = new Client({ url: cfg.url, timeout: TIMEOUT, connectTimeout: TIMEOUT, strictDN: false, tlsOptions: tlsOptions(cfg) });
  if (cfg.startTls) {
    try {
      await client.startTLS(tlsOptions(cfg));
    } catch (e) {
      // Sonst bliebe die Verbindung offen: Aufrufer trennen nur, was connect geliefert hat
      await client.unbind().catch(() => {});
      throw e;
    }
  }
  return client;
}

const normDn = (dn) => String(dn).toLowerCase().replace(/\s*([,=])\s*/g, '$1').trim();
const first = (v) => (Array.isArray(v) ? v[0] : v);

function identityOf(cfg, entry, groups) {
  const raw = first(entry[cfg.attrId]);
  const externalId = Buffer.isBuffer(raw) ? raw.toString('hex') : String(raw || '') || normDn(entry.dn);
  const memberOf = new Set(groups.map(normDn));
  return {
    // Ohne eigenes Merkmal zählt der Pfad, der sich beim Umziehen ändert. formerId: darüber verknüpfte Konten gehen zum Merkmal über, sobald eines eingetragen ist
    provider: 'ldap', externalId, stable: !!raw, formerId: raw ? normDn(entry.dn) : undefined, dn: entry.dn,
    email: String(first(entry[cfg.attrEmail]) || '').trim(),
    emailVerified: true, // Das Verzeichnis wird von der Organisation gepflegt
    name: String(first(entry[cfg.attrName]) || first(entry[cfg.attrLogin]) || '').trim(),
    allowed: !cfg.requiredGroup || memberOf.has(normDn(cfg.requiredGroup)),
    isAdmin: cfg.adminGroup ? memberOf.has(normDn(cfg.adminGroup)) : undefined,
  };
}

/** Verbindung mit angemeldetem Dienstkonto */
async function open(cfg) {
  const client = await connect(cfg);
  try {
    if (cfg.bindDn) await client.bind(cfg.bindDn, cfg.bindPassword);
    return client;
  } catch (e) {
    await client.unbind().catch(() => {});
    throw e;
  }
}

const filterFor = (cfg, login) => cfg.userFilter.replaceAll('{login}', () => escapeFilter(login));

async function find(cfg, client, filter) {
  const binary = cfg.attrId.toLowerCase() === 'objectguid' ? [cfg.attrId] : [];
  let found;
  try {
    found = await client.search(cfg.baseDn, {
      scope: 'sub', sizeLimit: 2, filter,
      attributes: [cfg.attrId, cfg.attrLogin, cfg.attrEmail, cfg.attrName, cfg.attrGroups], explicitBufferAttributes: binary,
    });
  } catch (e) {
    if (e.code === 4) return null; // mehr als ein Treffer: nie raten, wer gemeint ist
    throw e;
  }
  return found.searchEntries.length === 1 ? found.searchEntries[0] : null;
}

async function identify(cfg, client, entry) {
  let groups = [].concat(entry[cfg.attrGroups] || []).map(String);
  if (cfg.nestedGroups) {
    const nested = await client.search(cfg.baseDn, { scope: 'sub', filter: `(member:${IN_CHAIN}:=${escapeFilter(entry.dn)})`, attributes: ['dn'] });
    groups = [...groups, ...nested.searchEntries.map((g) => g.dn)];
  }
  return identityOf(cfg, entry, groups);
}

// Prüft Anmeldename und Kennwort. null = falsche Angaben oder nicht eindeutig.
async function authenticate(cfg, login, password) {
  // Ein Bind ohne Kennwort gilt in LDAP als „erfolgreich anonym“ (RFC 4513) und darf nie als Anmeldung zählen
  if (!login || !password) return null;
  const since = performance.now(), client = await open(cfg);
  let pause = performance.now() - since;
  try {
    const entry = await find(cfg, client, filterFor(cfg, login));
    if (!entry) {
      // Ohne Treffer entfallen zweite Verbindung und Bind. Beides hat für das Dienstkonto eben schon einmal gedauert: So lange warten, damit die
      // Antwortzeit nicht verrät, wen es im Verzeichnis gibt. Ohne Dienstkonto entsteht die Verbindung erst mit der Suche.
      if (!cfg.bindDn) pause = performance.now() - since;
      await new Promise((r) => setTimeout(r, pause));
      return null;
    }
    // Je Verzeichniseintrag begrenzen: Sonst könnten Name, UPN und Adresse zusammen eine Kontosperre im AD auslösen
    const limit = 'ldap-bind:' + normDn(entry.dn);
    auth.rateLimit(limit, 10, 15 * 60000);
    const check = await connect(cfg);
    try {
      await check.bind(entry.dn, password);
    } catch (e) {
      if (e instanceof InvalidCredentialsError) return null;
      throw e;
    } finally {
      await check.unbind().catch(() => {});
    }
    auth.rateRefund(limit); // Gezählt werden nur Fehlversuche
    return await identify(cfg, client, entry);
  } finally {
    await client.unbind().catch(() => {});
  }
}

/**
 * Für Kerberos: Eintrag zu einem bereits geprüften Prinzipal (short@REALM). Ein Kennwort, an dem eine Verwechslung auffiele, gibt es hier nicht. Der
 * Suchfilter bleibt als Einschränkung bestehen (eigene Filter schließen oft Konten aus), verlangt wird aber immer, dass der Kontoname stimmt: Sonst
 * träfe schmidt@FIRMA.DE auch die Person mit der E-Mail-Adresse schmidt@firma.de.
 */
async function lookup(cfg, principal, short) {
  // Steht im Feld „Anmeldename“ der UPN oder der Prinzipal selbst, wird mit dem ganzen Namen verglichen
  const name = /principalname$/i.test(cfg.attrLogin) ? principal : short;
  const own = (login) => filterFor(cfg, login).replace(/^(?!\()(.*)$/s, '($1)');
  const client = await open(cfg);
  try {
    const entry = await find(cfg, client, `(&(${cfg.attrLogin}=${escapeFilter(name)})(|${own(principal)}${own(short)}))`);
    const names = Object.entries(entry || {}).filter(([k]) => k.toLowerCase() === cfg.attrLogin.toLowerCase()).flatMap(([, v]) => v);
    // Verzeichnisse vergleichen großzügiger als wir, etwa ohne Akzente
    if (!names.some((n) => String(n).toLowerCase() === name.toLowerCase())) {
      log.warn('Kein eindeutiger Verzeichniseintrag mit dem Kontonamen des Kerberos-Prinzipals', { attribute: cfg.attrLogin });
      return null;
    }
    return await identify(cfg, client, entry);
  } finally {
    await client.unbind().catch(() => {});
  }
}

// Verbindungstest für die Administration: zeigt, wie die Zuordnung für eine Beispielperson ausfällt
async function test(cfg, login) {
  const steps = [];
  const client = await connect(cfg);
  try {
    steps.push({ ok: true, text: 'Verbindung hergestellt' });
    if (cfg.bindDn) {
      await client.bind(cfg.bindDn, cfg.bindPassword);
      steps.push({ ok: true, text: 'Dienstkonto angemeldet' });
    }
    if (login) {
      const entry = await find(cfg, client, filterFor(cfg, login)), id = entry && await identify(cfg, client, entry);
      if (!id) steps.push({ ok: false, text: 'Kein eindeutiger Eintrag gefunden' });
      else steps.push({ ok: !!id.email, text: 'Eintrag gefunden', details: { dn: id.dn, email: id.email, name: id.name, allowed: id.allowed, admin: id.isAdmin === undefined ? null : id.isAdmin } });
    }
  } finally {
    await client.unbind().catch((e) => log.debug('Trennen fehlgeschlagen', { err: e }));
  }
  return steps;
}

module.exports = { authenticate, lookup, test, escapeFilter };
