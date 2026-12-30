// Administrationsoberfläche
import './open-link.js';
import { T, LOCALE, DEC } from './i18n.js';
import { SHAPE_PACKS } from './shape-catalog.js';
import { customPacksSection } from './admin-shapes.js';
import { h, append, api, ICONS, toast, modal, confirmDialog, patientFetch, initials, relTime, fmtDate, readableOn, afterLogin, idleHooks, setPerson, sessionOver, onAuthLost } from './util.js';
import { menu } from './menu.js';
import { accountMenuItems, openSecurityDialog, schemeFrom } from './account.js';
import { renderMarkdown } from './markdown.js';
import { IMPRINT_TEMPLATE, PRIVACY_TEMPLATE } from './legal-templates.js';
import { legalFooter } from './footer.js';
import { copyLink } from './team-links.js';
import { teamDomainsSection } from './admin-teams.js';
import { cleanupSection } from './admin-cleanup.js';
import { boardClassesSection } from './admin-classes.js';
import { classTag } from './board-class.js';
import { holdsSection } from './admin-holds.js';
import { announcementsSection } from './admin-announcements.js';
import { pagedList, remotePicker } from './admin-list.js';
import { brandingFields } from './admin-brand.js';
import { adminApiSection, showToken } from './api-tokens-ui.js';
import { aiSection } from './admin-ai.js';

const main = document.getElementById('admin-main');
const nav = document.getElementById('admin-nav');
let me = null;


const SECTIONS = [
  ['overview', T('Übersicht'), 'grid'],
  ['users', T('Benutzer'), 'users'],
  ['boards', T('Boards'), 'template'],
  ['workspaces', T('Arbeitsbereiche'), 'layers'],
  ['classes', T('Vertraulichkeit'), 'lock'],
  ['holds', T('Aufbewahrung'), 'lock'],
  ['announcements', T('Ankündigungen'), 'bell'],
  ['settings', T('Allgemein'), 'settings'],
  ['security', T('Sicherheit'), 'lock'],
  ['signin', T('Anmeldung'), 'unlock'],
  ['integrations', T('Anbindungen'), 'link'],
  ['brand', T('Design & Vorlagen'), 'template'],
  ['collab', T('Zusammenarbeit'), 'team'],
  ['mail', T('Mailserver'), 'comment'],
  ['legal', T('Rechtliches'), 'edit'],
  ['audit', T('Protokoll'), 'layers'],
];

const PROVIDER = { oidc: 'Keycloak', ldap: 'LDAP', kerberos: 'Kerberos', saml: 'SAML' };

const STATUS = { active: [T('Aktiv'), 'ok'], pending: [T('Wartet auf Freigabe'), 'warn'], disabled: [T('Deaktiviert'), 'off'] };
const LINK = { private: T('Privat'), view: T('Link: ansehen'), comment: T('Link: kommentieren'), edit: T('Link: bearbeiten') };

// Formular speichern, samt dem Stand der Bereiche beim Öffnen: Hat inzwischen jemand anderes einen davon geändert, lehnt der Server ab,
// statt dessen Änderung mit den alten Werten zu überschreiben. all: Antwort, aus der das Formular gefüllt wurde
async function saveSettings(all, sections) {
  const adopt = (stands) => Object.keys(sections).forEach((k) => (all.stands[k] = stands[k]));
  try {
    const r = await api('/api/admin/settings', { method: 'PUT', body: { ...sections, stands: Object.fromEntries(Object.keys(sections).map((k) => [k, all.stands[k]])) } });
    adopt(r.stands);
    for (const f of edited) if (!f.id) edited.delete(f); // Formulare mit Kennung speichern sich selbst
    return r;
  } catch (e) {
    if (e.data?.stands) adopt(e.data.stands); // gespeichert, nur eine Folge davon scheiterte: Noch einmal speichern wiederholt sie
    throw e;
  }
}

function fmtBytes(n) {
  const u = ['B', T('KB'), T('MB'), T('GB')];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(i ? 1 : 0).replace('.', DEC)} ${u[i]}`;
}

function fmtUptime(s) {
  const d = Math.floor(s / 86400), hh = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? T`${d} T ${hh} Std` : hh ? T`${hh} Std ${m} Min` : T`${m} Min`;
}

function section(title, ...content) {
  main.innerHTML = '';
  append(main, h('h1', {}, title), ...content);
}

const shownId = () => {
  const id = location.hash.slice(1).split('/')[0];
  return SECTIONS.some(([x]) => x === id) ? id : 'overview';
};

/* ---------------- Ungespeichertes ---------------- */

const edited = new Set(); // Formulare, in denen seit dem Öffnen oder Speichern etwas geändert wurde
const unsaved = () => [...edited].some((f) => f.isConnected);
for (const type of ['input', 'change']) {
  main.addEventListener(type, (e) => {
    const form = e.target.closest?.('.admin-form, .legal-form');
    if (!form) return;
    edited.add(form);
    idleHooks.edited.delete(e.target); // Ob es gespeichert ist, weiß hier das Formular, nicht das einzelne Feld
  });
}
idleHooks.unsaved.push(unsaved); // Endet die Sitzung, bleibt die Seite damit verdeckt stehen
window.addEventListener('beforeunload', (e) => unsaved() && e.preventDefault());

let at = location.hash, asking = false;
// Anderer Bereich, auch über „Zurück“ im Browser: erst fragen. So lange zeigt die Adresse wieder den offenen Bereich.
async function moved() {
  const to = location.hash;
  if (to === at) return;
  if (!unsaved()) return route();
  history.replaceState(null, '', at || location.pathname);
  if (asking) return;
  asking = true;
  const leave = await confirmDialog(T('Änderungen verwerfen?'), T('In diesem Bereich steht noch etwas, das nicht gespeichert ist.'), T('Verwerfen'), true);
  asking = false;
  if (!leave) return;
  edited.clear();
  history.pushState(null, '', to || location.pathname);
  route();
}

// Eingaben der übrigen Formulare über einen Neuaufbau des Bereichs hinweg; saved: Kennung des gerade gespeicherten
function keepEdits(saved) {
  const held = [...edited].filter((f) => f.isConnected && f.id && f.id !== saved)
    .map((f) => ({ id: f.id, stand: f.dataset.stand, fields: [...f.elements].map((x) => [x.type, x.value, x.checked]) }));
  return () => {
    for (const { id, stand, fields } of held) {
      const f = document.getElementById(id);
      // Hat inzwischen jemand anderes gespeichert, gilt dessen Stand
      if (!f || f.dataset.stand !== stand || f.elements.length !== fields.length || [...f.elements].some((x, i) => x.type !== fields[i][0])) continue;
      [...f.elements].forEach((x, i) => {
        if (['checkbox', 'radio'].includes(x.type)) x.checked = fields[i][2];
        else if ('value' in x && !['button', 'submit', 'fieldset'].includes(x.type)) x.value = fields[i][1];
      });
      f.dispatchEvent(new Event('restored')); // Was sich nach den Angaben richtet, zieht nach
      edited.add(f);
    }
  };
}

let run = 0;
// Jeder Bereich holt sich das zu Beginn, vor dem ersten await. Schreiben darf nur der gewählte Bereich und darin nur der letzte Aufruf:
// Eine langsame Antwort ersetzt so nie, was inzwischen offen ist. Ergebnis: ob geschrieben wurde
function page(id) {
  const mine = id === shownId() ? ++run : 0;
  return (...args) => {
    if (mine !== run) return false;
    section(...args);
    return true;
  };
}

let shownList = null; // { id, list } von Benutzer oder Boards
// Nach einer Änderung: Suche, Filter und Nachgeladenes bleiben. Ist der Bereich nicht mehr offen, lädt er beim nächsten Öffnen ohnehin neu.
const relist = (id) => shownId() === id && shownList?.id === id && shownList.list.reload().catch((e) => toast(e.message));

function errorBox() {
  const el = h('div', { class: 'form-error hidden', role: 'alert' });
  return { el, show: (m) => { el.textContent = m; el.classList.remove('hidden'); }, hide: () => el.classList.add('hidden') };
}

function route() {
  at = location.hash;
  const cur = shownId();
  if (!nav.childElementCount) nav.append(...SECTIONS.map(([id, label, icon]) => h('a', { href: '#' + id, class: 'admin-nav-item' }, h('span', { html: ICONS[icon] }), label)));
  for (const a of nav.querySelectorAll('.admin-nav-item')) {
    const on = a.hash === '#' + cur;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  const opened = { overview, users, boards, workspaces, classes, holds, announcements, settings, security, signin, integrations, brand, collab, mail, legal, audit }[cur](), mine = run;
  opened.catch((e) => {
    if (mine !== run) return;
    if (e.code === 'mfa_required') {
      section(T('Zwei-Faktor-Anmeldung erforderlich'),
        h('p', {}, e.message),
        h('button', { class: 'btn primary', onclick: () => openSecurityDialog(me, (u) => {
          me = u;
          if (u.mfa) route();
        }) }, T('Jetzt einrichten')));
    } else section(T('Fehler'), h('p', {}, e.message));
  });
}

/* ---------------- Übersicht ---------------- */

/* ---------------- Systemmetriken ---------------- */

const pct = (v) => (v == null ? '–' : `${String(Math.round(v * 10) / 10).replace('.', DEC)} %`);

// Kleines Verlaufsdiagramm (letzte 10 Minuten) als SVG
function sparkline(values, max, color = '#4262ff') {
  if (values.length < 2) return h('div', { class: 'spark empty' });
  const w = 200, ht = 36, top = Math.max(max || 0, ...values, 1e-9);
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * w).toFixed(1)},${(ht - (v / top) * (ht - 2) - 1).toFixed(1)}`).join(' ');
  return h('div', { class: 'spark', html: `<svg viewBox="0 0 ${w} ${ht}" preserveAspectRatio="none"><polyline points="0,${ht} ${pts} ${w},${ht}" fill="${color}" fill-opacity="0.12" stroke="none"/><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>` });
}

function renderSystem(box, m) {
  const tile = (label, value, sub, extra, warn) => h('div', { class: 'stat-tile' + (warn ? ' warn' : '') }, h('div', { class: 'stat-label' }, label), h('div', { class: 'stat-value' }, value), sub ? h('div', { class: 'stat-sub' }, sub) : null, extra || null);
  const mem = m.memory;
  const memTotal = mem.containerLimit || mem.hostTotal;
  const memUsed = mem.containerLimit ? mem.containerUsed : mem.hostTotal - mem.hostFree;
  const memPct = memTotal ? (memUsed / memTotal) * 100 : null;
  const hist = m.history || [];
  box.innerHTML = '';
  box.append(h('div', { class: 'stat-grid' },
    tile(T('CPU (vibeboard)'), pct(m.cpu.process), T`Kerne: ${String(m.cpu.cores)} · Host ${pct(m.cpu.host)} · Last ${m.cpu.load.map((v) => v.toFixed(2).replace('.', DEC)).join(' / ')}`,
      sparkline(hist.map((x) => x.cpu), 100), m.cpu.process > 80),
    tile(T('Arbeitsspeicher (vibeboard)'), fmtBytes(mem.rss), T`JavaScript-Heap ${fmtBytes(mem.heapUsed)} von ${fmtBytes(mem.heapTotal)}`,
      sparkline(hist.map((x) => x.rss), 0, '#12b886')),
    tile(mem.containerLimit ? T('Arbeitsspeicher (Container)') : T('Arbeitsspeicher (Host)'), pct(memPct), T`${fmtBytes(memUsed)} von ${fmtBytes(memTotal)} belegt${mem.containerLimit ? '' : T(' · kein Container-Limit')}`, null, memPct > 90),
    tile(T('Reaktionszeit (Ereignisschleife)'), m.eventLoopLagMs == null ? '–' : T`${String(Math.round(m.eventLoopLagMs * 10) / 10).replace('.', DEC)} ms`,
      T`99 % unter ${m.eventLoopLagP99Ms == null ? '–' : String(Math.round(m.eventLoopLagP99Ms)) + T(' ms')} · unter 10 ms ist gut`, sparkline(hist.map((x) => x.lag), 50, '#f59f00'), m.eventLoopLagMs > 50),
    ...m.disks.map((d) => tile(d.path === m.disks[0].path ? T('Speicherplatz (Anwendung)') : T('Speicherplatz (Sicherungen)'), T`${fmtBytes(d.free)} frei`,
      T`von ${fmtBytes(d.total)} · ${pct(100 - (d.free / d.total) * 100)} belegt`, null, d.free / d.total < 0.1)),
    tile(T('Datenbank-Verbindungen'), `${m.db.connections}`, T`Pool je Instanz: ${m.db.poolSize} · Cache-Trefferquote ${pct(m.db.cacheHit)}`),
    tile(T('Echtzeit'), T`${m.realtime.online} verbunden`, T`${m.realtime.activeBoards} aktive Boards · ${m.realtime.boardsInMemory} im Arbeitsspeicher`),
    tile(T('Laufzeit'), fmtUptime(m.uptime.process), T`Host seit ${fmtUptime(m.uptime.host)} · Node.js ${m.node} · ${m.platform}`),
  ), h('p', { class: 'muted small' }, T('Wird alle 5 Sekunden aktualisiert. Verlauf: letzte 10 Minuten. Rote Kacheln weisen auf Engpässe hin.')));
}

let metricsTimer = null;

async function overview() {
  const show = page('overview');
  const o = await api('/api/admin/overview');
  const systemBox = h('div', {}, h('p', { class: 'muted' }, T('Wird geladen …')));
  const refresh = async () => {
    if (!document.body.contains(systemBox)) {
      clearInterval(metricsTimer);
      metricsTimer = null;
      return;
    }
    try {
      renderSystem(systemBox, await api('/api/admin/metrics'));
    } catch {}
  };
  const tile = (label, value, sub) => h('div', { class: 'stat-tile' }, h('div', { class: 'stat-label' }, label), h('div', { class: 'stat-value' }, value), sub ? h('div', { class: 'stat-sub' }, sub) : null);
  const pending = o.users.pending || 0;
  const total = (o.users.active || 0) + pending + (o.users.disabled || 0);
  const shown = show(T('Übersicht'), ...credentialNotes(o.credentials),
    o.samlEmailsAssumed ? h('a', { class: 'notice warn', href: '#signin' }, T('🔐 SAML: Bitte prüfe, ob die Adressen deines Anbieters bestätigt sind. Bis dahin gelten sie wie bisher als bestätigt →')) : null,
    o.openReleases ? h('a', { class: 'notice warn', href: '#signin' }, T`🔐 Konten, für die eine neue Kennung des Anmeldedienstes zugelassen ist: ${o.openReleases}. Nimm das zurück, sobald sich alle angemeldet haben →`) : null,
    o.silentProviders.length ? h('a', { class: 'notice warn', href: '#signin' }, T`🔐 ${o.silentProviders.map((k) => ({ oidc: 'Keycloak (OpenID Connect)', saml: 'SAML' })[k]).join(', ')}: Der Anmeldedienst nennt nicht, wann sich jemand zuletzt ausgewiesen hat (auth_time). Konten ohne lokales Kennwort können deshalb keine Zugriffstokens anlegen und keine Zwei-Faktor-Anmeldung einrichten →`) : null,
    o.legalHolds.large ? h('div', { class: 'notice warn', id: 'holds-large' }, T('Unter Aufbewahrung zurückgehaltene Inhalte brauchen viel Speicherplatz.'), ' ', h('a', { href: '#holds' }, T('Aufbewahrung'))) : null,
    pending ? h('a', { class: 'notice warn', href: '#users' }, pending > 1 ? T`⏳ ${pending} Registrierungen warten auf Freigabe →` : T('⏳ 1 Registrierung wartet auf Freigabe →')) : null,
    !o.mailConfigured ? h('a', { class: 'notice warn', href: '#mail' }, T('✉️ Es ist noch kein Mailserver eingerichtet. Ohne Mailserver ist keine Registrierung möglich (E-Mail-Bestätigung), und „Kennwort vergessen“ funktioniert nicht →')) : null,
    o.mailConfigured && !o.baseUrl ? h('a', { class: 'notice', href: '#settings' }, T('🔗 Tipp: Trage unter „Allgemein“ die öffentliche Adresse ein, damit Links in E-Mails auch bei Zugriff über einen Domainnamen funktionieren →')) : null,
    !o.virusScanner.configured ? h('a', { class: 'notice warn', href: '#security' }, o.requireVirusScan
      ? T('🦠 Es ist kein Virenscanner eingerichtet – Datei-Uploads sind deshalb gesperrt. Mit docker compose wird ClamAV automatisch mitgestartet (CLAMAV_HOST) →')
      : T('🦠 Es ist kein Virenscanner eingerichtet – hochgeladene Dateien werden nicht auf Schadsoftware geprüft →')) : null,
    o.virusScanner.configured && !o.virusScanner.reachable ? h('a', { class: 'notice warn', href: '#security' }, T`🦠 Der Virenscanner ist nicht erreichbar (${o.virusScanner.error}). Nach einem Neustart braucht ClamAV einige Minuten.`) : null,
    o.virusScanner.outdated ? h('a', { class: 'notice warn', href: '#security' }, T('🦠 Die Virensignaturen sind älter als drei Tage – bitte die automatische Aktualisierung (freshclam) prüfen.')) : null,
    o.withoutEmail ? h('a', { class: 'notice warn', href: '#users' }, T`✉️ Konten ohne E-Mail-Adresse: ${o.withoutEmail}. Angemeldet wird mit der E-Mail-Adresse – diese Konten können sich nur übergangsweise mit ihrem Namen anmelden. Bitte Adressen ergänzen →`) : null,
    o.network.hint === 'proxy' ? h('div', { class: 'notice warn' }, T`🌐 Die Anfrage kam über einen Reverse-Proxy (X-Forwarded-For), TRUST_PROXY ist aber nicht gesetzt. Im Protokoll und bei den Anmeldesperren steht deshalb die Adresse des Proxys (${o.network.ip}) statt der echten Adresse. Lösung: TRUST_PROXY=1 in der .env setzen (siehe README, „Echte IP-Adressen“).`) : null,
    o.network.hint === 'gateway' ? h('div', { class: 'notice warn' }, T`🌐 Deine Anfrage kommt beim Server von ${o.network.ip} an – das ist vermutlich das Docker-Netz, nicht deine Adresse. Im Protokoll und bei den Anmeldesperren landen dann alle Zugriffe unter derselben Adresse. Lösungen stehen im README unter „Echte IP-Adressen“.`) : null,
        o.failedLogins24h >= 20 ? h('a', { class: 'notice warn', href: '#audit' }, T`🔐 ${o.failedLogins24h} fehlgeschlagene Anmeldungen in den letzten 24 Stunden →`) : null,
    h('div', { class: 'stat-grid' },
      tile(T('Benutzer'), total, T`${o.users.active || 0} aktiv · ${pending} wartend · ${o.users.disabled || 0} deaktiviert`),
      tile(T('Sicherheit'), `${o.mfaUsers} / ${total}`, T`mit Zwei-Faktor-Anmeldung · ${o.unverified} unbestätigt`),
      tile(T('Fehlgeschlagene Anmeldungen'), o.failedLogins24h, T('in den letzten 24 Stunden')),
      tile(T('Boards'), o.boards, T`${o.elements.toLocaleString(LOCALE)} Elemente`),
      tile(T('Gerade online'), o.online, T`Boards: ${o.activeBoards}`),
      tile(T('Teams & Gäste'), `${o.teams} / ${o.guests}`, T('Teams · aktive Gastzugänge')),
      tile(T('Angemeldete Sitzungen'), o.sessions),
      tile(T('Datenbank'), fmtBytes(o.dbSize), o.pgVersion),
      tile(T('Virenscanner'), o.virusScanner.configured ? (o.virusScanner.reachable ? T('aktiv') : T('nicht erreichbar')) : T('aus'),
        o.virusScanner.reachable ? T`${o.virusScanner.engine} · Signaturen ${o.virusScanner.signatures}${o.virusScanner.signaturesDate ? T(' vom ') + new Date(o.virusScanner.signaturesDate).toLocaleDateString(LOCALE) : ''} · ${o.uploadsBlocked30d} blockiert${o.uploadsUnscanned30d ? T`, ${o.uploadsUnscanned30d} ungeprüft angenommen` : ''} (30 Tage)` : ''),
      tile(T('System'), 'v' + o.version, T`Laufzeit ${fmtUptime(o.uptime)} · ${o.disposableDomains.toLocaleString(LOCALE)} gesperrte Wegwerf-Domains`),
    ),
    h('div', { class: 'version-history' }, h('h2', {}, T('System')), systemBox),
    o.versionHistory.length ? h('div', { class: 'version-history' }, h('h2', {}, T('Versionshistorie')),
      h('table', { class: 'admin-table' }, h('thead', {}, h('tr', {}, [T('Version'), T('vorher'), T('Schema'), T('Sicherung vor dem Upgrade'), T('gestartet')].map((t) => h('th', {}, t)))),
        h('tbody', {}, o.versionHistory.map((v) => h('tr', {}, h('td', {}, h('b', {}, v.version)), h('td', {}, v.previous || '–'), h('td', {}, v.schema),
          h('td', { class: 'small' }, v.backup || h('span', { class: 'muted' }, '–')), h('td', {}, fmtDate(v.started_at))))))) : null);
  if (!shown) return;
  clearInterval(metricsTimer);
  metricsTimer = setInterval(refresh, 5000);
  setTimeout(refresh, 0);
}

/* ---------------- Benutzerverwaltung ---------------- */

async function users() {
  const show = page('users');
  const search = h('input', { type: 'search', placeholder: T('Name, Benutzername oder E-Mail …'), 'aria-label': T('Suchen'), class: 'admin-search' });
  const filter = h('select', { class: 'admin-filter', 'aria-label': T('Filter') },
    [['', T('Alle')], ['pending', T('Wartet auf Freigabe')], ['unverified', T('E-Mail unbestätigt')], ['disabled', T('Deaktiviert')], ['admin', T('Administratoren')], ['nomfa', T('Ohne Zwei-Faktor')], ['owes', T('Mit Kennwort, ohne Zwei-Faktor')]].map(([v, l]) => h('option', { value: v, selected: v === (location.hash.split('/')[1] || '') }, l)));
  const list = pagedList('/api/admin/users', () => ({ q: search.value.trim(), filter: filter.value }), (rows) => h('table', { class: 'admin-table' },
      h('thead', {}, h('tr', {}, [T('Benutzer'), T('E-Mail'), T('Rolle'), T('Status'), '2FA', T('Boards'), T('Letzte Anmeldung')].map((t) => h('th', {}, t)), h('th', {}, h('span', { class: 'sr-only' }, T('Aktionen'))))),
      h('tbody', {}, rows.map((u) => {
        const [sl, sc] = STATUS[u.status];
        const actions = h('button', { class: 'icon-btn small', 'data-focus': 'user:' + u.id, title: T('Aktionen'), html: ICONS.more });
        actions.onclick = () => userMenu(actions, u);
        return h('tr', { class: u.status === 'pending' ? 'row-warn' : '' },
          h('td', {}, h('div', { class: 'user-cell' }, h('span', { class: 'avatar sm', style: { background: u.color } }, initials(u.displayName)),
            h('div', {}, h('b', {}, u.displayName), h('div', { class: 'muted small' }, (u.email || T('ohne E-Mail-Adresse')) + (u.id === me.id ? T(' · du') : '')),
              u.providers.length ? h('div', { class: 'muted small' }, u.providers.map((p) => PROVIDER[p] || p).join(', ')) : null))),
          h('td', {}, u.email ? h('div', {}, u.email, ' ', u.emailVerified ? h('span', { class: 'pill ok', title: T('bestätigt') }, '✓') : h('span', { class: 'pill warn' }, T('unbestätigt'))) : h('span', { class: 'muted' }, '–'),
            u.pendingEmail ? h('div', { class: 'muted small' }, '→ ' + u.pendingEmail + T(' (wartet)')) : null),
          h('td', {}, u.role === 'admin' ? h('span', { class: 'pill accent' }, T('Admin')) : T('Benutzer')),
          h('td', {}, h('span', { class: 'pill ' + sc }, sl), u.status === 'pending' && u.emailVerified ? h('button', { class: 'btn small primary', style: { marginLeft: '8px' }, onclick: () => {
            actions.focus(); // dieser Knopf verschwindet gleich
            return patchUser(u, { status: 'active' }, T('Freigeschaltet'));
          } }, T('Freischalten')) : null),
          h('td', {}, u.mfa ? h('span', { class: 'pill ok', title: u.recoveryCodesLeft === 1 ? T('1 Wiederherstellungscode übrig') : T`${u.recoveryCodesLeft} Wiederherstellungscodes übrig` }, T('an')) : h('span', { class: 'muted' }, T('aus'))),
          h('td', {}, u.boardCount),
          h('td', { title: u.lastLoginAt ? fmtDate(u.lastLoginAt) : '' }, u.lastLoginAt ? relTime(new Date(u.lastLoginAt).getTime()) : h('span', { class: 'muted' }, T('nie'))),
          h('td', { class: 'actions' }, actions));
      }))));
  search.addEventListener('input', list.search);
  filter.addEventListener('change', list.search);
  if (!show(T('Benutzerverwaltung'),
    h('div', { class: 'admin-toolbar' }, search, filter, list.count, h('span', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: () => createUser() }, h('span', { html: ICONS.plus }), T('Benutzer anlegen'))),
    list.el)) return;
  shownList = { id: 'users', list };
  await list.load();
}

// Ein Konto, das sich über die Adresse verknüpft hat, wird Administration: Soll die Verknüpfung dafür gelten? null: abgebrochen
function externalChoice(u) {
  return new Promise((resolve) => {
    const pick = (v) => {
      resolve(v);
      m.close();
    };
    const m = modal(T('Verknüpftes Konto zum Admin machen'), h('div', { class: 'form' },
      h('p', {}, T`${u.displayName} kann sich auch über ${u.providers.map((p) => PROVIDER[p] || p).join(', ')} anmelden. Behältst du die Verknüpfung, gelten die Adminrechte auch dort. Löst du sie, wird die Person überall abgemeldet und braucht ihr lokales Kennwort.`),
      h('div', { class: 'form-actions' }, h('button', { class: 'btn', onclick: () => pick(null) }, T('Abbrechen')), h('button', { class: 'btn', onclick: () => pick({ unlinkExternal: true }) }, T('Verknüpfung lösen')),
        h('button', { class: 'btn primary', onclick: () => pick({ keepExternal: true }) }, T('Verknüpfung behalten')))), { onClose: () => resolve(null) });
  });
}
const needsChoice = (u, role) => role === 'admin' && u.role !== 'admin' && u.providers.length && !u.external;

async function setRole(u, role) {
  const more = needsChoice(u, role) ? await externalChoice(u) : {};
  if (more) patchUser(u, { role, ...more });
}

async function patchUser(u, patch, msg) {
  try {
    await api('/api/admin/users/' + u.id, { method: 'PATCH', body: patch });
    toast(msg || T('Gespeichert'));
    relist('users');
  } catch (e) {
    toast(e.message);
  }
}

async function post(url, msg) {
  try {
    const r = await api(url, { method: 'POST' });
    toast(typeof msg === 'function' ? msg(r) : msg);
    return r;
  } catch (e) {
    toast(e.message);
  }
}

function userMenu(anchor, u) {
  const self = u.id === me.id;
  menu(anchor, [
    { label: T('Bearbeiten …'), icon: 'edit', onClick: () => editUser(u) },
    u.status === 'pending' ? { label: T('Freischalten'), icon: 'check', onClick: () => patchUser(u, { status: 'active' }, u.emailVerified || !u.email ? T('Freigeschaltet') : T('Freigeschaltet. Anmelden geht erst, wenn die E-Mail-Adresse bestätigt ist.')) } : null,
    u.status === 'pending' && !u.emailVerified && u.email ? { label: T('Freischalten und E-Mail bestätigen'), icon: 'check', onClick: () => patchUser(u, { status: 'active', emailVerified: true }, T('Freigeschaltet')) } : null,
    !u.emailVerified && u.email ? { label: T('Bestätigungsmail erneut senden'), icon: 'comment', onClick: () => post(`/api/admin/users/${u.id}/resend-verification`, (r) => T`Bestätigungsmail an ${r.email} gesendet`) } : null,
    !u.emailVerified && u.email ? { label: T('E-Mail manuell bestätigen'), icon: 'check', onClick: () => patchUser(u, { emailVerified: true }, T('E-Mail-Adresse als bestätigt markiert')) } : null,
    u.external ? null : { label: T('Link zum Kennwort-Zurücksetzen'), icon: 'link', onClick: () => resetLink(u) },
    u.mfa && !self ? { label: T('Zwei-Faktor-Anmeldung zurücksetzen'), icon: 'unlock', onClick: async () => {
      if (await confirmDialog(T('Zwei-Faktor zurücksetzen'), T`${u.displayName} kann sich danach wieder nur mit Kennwort anmelden und die Zwei-Faktor-Anmeldung neu einrichten. Nur nach sicherer Identitätsprüfung verwenden.`, T('Zurücksetzen'), true)) patchUser(u, { resetMfa: true }, T('Zwei-Faktor-Anmeldung zurückgesetzt'));
    } } : null,
    u.sessionCount && !self ? { label: T`Alle Sitzungen beenden (${u.sessionCount})`, icon: 'close', onClick: () => post(`/api/admin/users/${u.id}/revoke-sessions`, T('Sitzungen beendet')).then(() => relist('users')) } : null,
    u.status === 'active' && !self ? { label: T('Deaktivieren'), icon: 'lock', onClick: () => patchUser(u, { status: 'disabled' }, T('Deaktiviert')) } : null,
    u.status === 'disabled' ? { label: T('Aktivieren'), icon: 'unlock', onClick: () => patchUser(u, { status: 'active' }, T('Aktiviert')) } : null,
    u.disabledBy === 'scim' ? { label: T('Sperre übernehmen'), icon: 'lock', onClick: () => patchUser(u, { status: 'disabled' }, T('Nur die Administration kann dieses Konto jetzt wieder aktivieren')) } : null,
    !self ? { label: u.role === 'admin' ? T('Adminrechte entziehen') : T('Zum Admin machen'), icon: 'settings', onClick: () => setRole(u, u.role === 'admin' ? 'user' : 'admin') } : null,
    u.role === 'admin' && !u.providers.length ? { label: u.externalLinkOk ? T('Externe Anmeldung nicht mehr freigeben') : T('Für externe Anmeldung freigeben'), icon: 'link', onClick: () => patchUser(u, { allowExternalLink: !u.externalLinkOk }, u.externalLinkOk ? T('Freigabe zurückgenommen') : T('Bei der nächsten externen Anmeldung mit dieser Adresse wird das Konto verknüpft')) } : null,
    u.providers.some((p) => ['oidc', 'ldap'].includes(p)) ? { label: u.externalLinkOk ? T('Neue Kennung des Anmeldedienstes nicht mehr zulassen') : T('Neue Kennung des Anmeldedienstes zulassen'), icon: 'link', onClick: async () => {
      if (u.externalLinkOk) return patchUser(u, { allowExternalLink: false }, T('Freigabe zurückgenommen'));
      if (await confirmDialog(T('Neue Kennung zulassen'), T`Wer sich als Nächstes extern mit der Adresse ${u.email} und einer neuen Kennung anmeldet, erhält dieses Konto mit allen Boards und Notizen. Die bisherige Kennung gilt dann nicht mehr. Nur zulassen, wenn es dieselbe Person ist. Hat jemand anderes die Adresse übernommen, gib diesem Konto zuerst eine andere Adresse.`, T('Zulassen'), true)) patchUser(u, { allowExternalLink: true }, T('Neue Kennung zugelassen'));
    } } : null,
    u.providers.length && !u.external ? { label: T('Externe Verknüpfung lösen'), icon: 'unlock', onClick: async () => {
      if (await confirmDialog(T('Externe Verknüpfung lösen'), u.role === 'admin' ? T`${u.displayName} wird überall abgemeldet, Zugriffstokens werden widerrufen. Danach gilt nur noch das lokale Kennwort.` : T`${u.displayName} wird überall abgemeldet, Zugriffstokens werden widerrufen. Bei der nächsten externen Anmeldung mit der Adresse ${u.email} wird das Konto wieder verknüpft. Soll das nicht geschehen, ändere zuerst die Adresse.`, T('Lösen'), true)) patchUser(u, { unlinkExternal: true }, T('Verknüpfung gelöst'));
    } } : null,
    { label: T('Profilbild und Beschreibung entfernen'), icon: 'eyeOff', onClick: async () => {
      if (!(await confirmDialog(T('Profilbild und Beschreibung entfernen'), T`Profilbild und Kurzbeschreibung von ${u.displayName} werden gelöscht. Die Person kann beides neu angeben.`, T('Entfernen'), true))) return;
      try {
        await api(`/api/admin/users/${u.id}/profile`, { method: 'DELETE' });
        toast(T('Profilbild und Beschreibung entfernt'));
      } catch (e) {
        toast(e.message);
      }
    } },
    { label: T('Protokoll anzeigen'), icon: 'layers', onClick: () => (location.hash = 'audit/' + encodeURIComponent(u.email || u.displayName)) },
    !self ? '-' : null,
    !self ? { label: T('Löschen …'), icon: 'trash', danger: true, onClick: () => deleteUser(u) } : null,
  ], { placement: 'left' });
}

async function createUser() {
  const { mailEnabled } = await api('/api/config', { quiet: true }).catch(() => ({ mailEnabled: true }));
  const err = errorBox();
  const username = h('input', { type: 'text', required: true, maxlength: 60 });
  const email = h('input', { type: 'email', required: true });
  const role = h('select', {}, h('option', { value: 'user' }, T('Benutzer')), h('option', { value: 'admin' }, T('Administrator')));
  const inviteRadio = h('input', { type: 'radio', name: 'pwmode', checked: mailEnabled });
  const pwRadio = h('input', { type: 'radio', name: 'pwmode', checked: !mailEnabled });
  const pw = h('input', { type: 'password', autocomplete: 'new-password', disabled: true, maxlength: 256 });
  const sync = () => {
    pw.disabled = inviteRadio.checked;
    pw.required = !inviteRadio.checked; // leer hieße für den Server: per E-Mail einladen
  };
  inviteRadio.addEventListener('change', sync);
  pwRadio.addEventListener('change', sync);
  sync();
  const form = h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    err.hide();
    try {
      const r = await api('/api/admin/users', { method: 'POST', body: { name: username.value, email: email.value, role: role.value, password: pwRadio.checked ? pw.value : '' } });
      m.close();
      toast(r.invited ? T`Einladung an ${r.email} verschickt` : r.inviteError ? T`Benutzer angelegt, Einladung fehlgeschlagen: ${r.inviteError}` : T('Benutzer angelegt'), 5000);
      relist('users');
    } catch (ex) {
      err.show(ex.message);
    }
  } },
  h('label', {}, T('Name'), username, h('span', { class: 'field-hint' }, T('Muss nicht eindeutig sein.'))),
  h('label', {}, T('E-Mail-Adresse'), email, h('span', { class: 'field-hint' }, T('Damit meldet sich die Person an. Vom Admin eingetragene Adressen gelten als bestätigt.'))),
  h('label', {}, T('Rolle'), role),
  h('div', {}, h('div', { class: 'label' }, T('Kennwort')),
    mailEnabled ? h('label', { class: 'check' }, inviteRadio, T('Einladung per E-Mail – die Person legt ihr Kennwort selbst fest (empfohlen)')) : null,
    h('label', { class: 'check' }, pwRadio, T('Kennwort jetzt festlegen')), pw,
    mailEnabled ? null : h('p', { class: 'field-hint' }, T('Einladungen per E-Mail brauchen einen Mailserver. Gib das Kennwort der Person selbst weiter.'))),
  err.el,
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Anlegen'))));
  const m = modal(T('Benutzer anlegen'), form);
  setTimeout(() => username.focus(), 0);
}

async function releaseAll(provider, name, allow) {
  if (allow && !(await confirmDialog(T('Neue Kennungen zulassen'), T`Wer sich danach über ${name} mit der Adresse eines verknüpften Kontos anmeldet, erhält dieses Konto, auch mit einer neuen Kennung. Nur nach einem Umzug des Dienstes verwenden.`, T('Zulassen'), true))) return;
  try {
    const { count } = await api(`/api/admin/identities/${provider}/release`, { method: 'POST', body: { allow } });
    toast(allow ? T`Neue Kennungen zugelassen, Konten: ${count}` : T`Freigabe zurückgenommen, Konten: ${count}`, 5000);
  } catch (e) {
    toast(e.message);
  }
}

function editUser(u) {
  const self = u.id === me.id; // eigene Rolle/Status nicht hier ändern (Selbstaussperrung)
  const err = errorBox();
  const display = h('input', { type: 'text', value: u.displayName, required: true, maxlength: 60 });
  const email = h('input', { type: 'email', value: u.email, required: !!u.email });
  const role = h('select', { disabled: self }, h('option', { value: 'user', selected: u.role === 'user' }, T('Benutzer')), h('option', { value: 'admin', selected: u.role === 'admin' }, T('Administrator')));
  const status = h('select', { disabled: self }, Object.entries(STATUS).map(([k, [l]]) => h('option', { value: k, selected: u.status === k }, l)));
  const pw = h('input', { type: 'password', autocomplete: 'new-password', placeholder: T('unverändert lassen'), maxlength: 256 });
  const form = h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    err.hide();
    const more = !self && needsChoice(u, role.value) ? await externalChoice(u) : {};
    if (!more) return;
    try {
      await api('/api/admin/users/' + u.id, { method: 'PATCH', body: { ...more, displayName: display.value, email: email.value, ...(self ? {} : { role: role.value, ...(status.value !== u.status ? { status: status.value } : {}) }), ...(pw.value ? { password: pw.value } : {}) } });
      m.close();
      toast(T('Gespeichert'));
      relist('users');
    } catch (ex) {
      err.show(ex.message);
    }
  } },
  h('label', {}, T('Name'), display),
  h('label', {}, T('E-Mail-Adresse (Anmeldung)'), email, h('span', { class: 'field-hint' }, !u.email ? T('Fehlt – ohne E-Mail-Adresse ist die Anmeldung nur übergangsweise mit dem Namen möglich.') : u.emailVerified ? T('Bestätigt. Eine neue Adresse gilt als bestätigt.') : T('Noch nicht bestätigt.'))),
  h('div', { class: 'form-row' }, h('label', {}, T('Rolle'), role), h('label', {}, T('Status'), status)),
  h('label', {}, T('Neues Kennwort'), pw, h('span', { class: 'field-hint' }, T('Besser: „Link zum Kennwort-Zurücksetzen“ im Aktionsmenü. Ein neues Kennwort meldet alle Sitzungen ab.'))),
  err.el,
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Speichern'))));
  const m = modal(T`Benutzer bearbeiten: ${u.displayName}`, form);
}

async function resetLink(u) {
  try {
    const r = await api(`/api/admin/users/${u.id}/reset-link`, { method: 'POST' });
    if (r.sent) return toast(T`E-Mail an ${r.email} verschickt`);
    const input = h('input', { type: 'text', value: r.link, readonly: true, onclick: (e) => e.target.select() });
    modal(T('Link zum Kennwort-Zurücksetzen'), h('div', { class: 'form' },
      h('p', {}, r.error ? T`Die E-Mail konnte nicht verschickt werden (${r.error}). Gib den Link bitte selbst weiter:` : T`Für ${u.displayName} ist keine E-Mail-Adresse oder kein Mailserver hinterlegt. Gib diesen Link auf sicherem Weg weiter – er ist 24 Stunden gültig:`),
      h('div', { class: 'copy-row' }, input, h('button', { class: 'btn', onclick: () => copyLink(input) }, T('Kopieren')))));
  } catch (e) {
    toast(e.message);
  }
}

function deleteUser(u) {
  const transfer = h('input', { type: 'radio', name: 'b', checked: true });
  const del = h('input', { type: 'radio', name: 'b' });
  const m = modal(T('Benutzer löschen'), h('div', { class: 'form' },
    h('p', {}, T`„${u.displayName}“ (${u.email || T('ohne E-Mail-Adresse')}) wird endgültig gelöscht.`),
    u.boardCount ? h('div', {}, h('div', { class: 'label' }, T`Was passiert mit den eigenen Boards (${u.boardCount})?`),
      h('label', { class: 'check' }, transfer, T('An mich übertragen')),
      h('label', { class: 'check' }, del, T('Ebenfalls löschen')),
      h('p', { class: 'muted small' }, T('Boards mit Mitbesitzern gehen in beiden Fällen an die Person, die am längsten Mitglied ist. Ausgenommen sind beim Löschen Boards im Papierkorb.'))) : null,
    h('div', { class: 'form-actions' }, h('button', { class: 'btn', onclick: () => m.close() }, T('Abbrechen')),
      h('button', { class: 'btn danger primary', onclick: async () => {
        try {
          const r = await api(`/api/admin/users/${u.id}?boards=${del.checked ? 'delete' : 'transfer'}`, { method: 'DELETE' });
          m.close();
          if (r.boardsLeft) toast(r.boardsLeft === 1 ? T('Benutzer gelöscht. 1 Board ließ sich nicht löschen und liegt in deinem Papierkorb.') : T`Benutzer gelöscht. ${r.boardsLeft} Boards ließen sich nicht löschen und liegen in deinem Papierkorb.`, 8000);
          else toast(T('Benutzer gelöscht'));
          relist('users');
        } catch (e) {
          toast(e.message);
        }
      } }, T('Endgültig löschen')))));
}

/* ---------------- Zugangsdaten ---------------- */

const secretHint = (s, has) => (s.lost ? T('Nicht mehr lesbar, bitte neu eingeben') : has ? T('unverändert lassen') : '');
const PLACES = { smtp: T('Mailserver'), ldap: 'LDAP', oidc: 'Keycloak', images: T('Bildsuche'), ai: T('KI-Funktionen'), tracker: T('Jira und Azure DevOps'), webhook: T('Webhooks'), cloud: T('Nextcloud und WebDAV') };

// Hinweise zur Verschlüsselung der Zugangsdaten; nichts, wenn alles in Ordnung ist
function credentialNotes(c) {
  const lost = Object.entries(c.lost).map(([k, n]) => `${PLACES[k] || k} (${n})`);
  return [
    lost.length ? h('div', { class: 'notice warn', id: 'credentials-lost', role: 'alert' }, h('b', {}, T('Zugangsdaten nicht lesbar')), h('p', {}, T`Betroffen: ${lost.join(', ')}.`),
      h('p', {}, T('CREDENTIALS_KEY fehlt oder ist ein anderer als beim Speichern. Mit dem richtigen Schlüssel geht nach einem Neustart alles wieder. Ist er verloren, trage die Zugangsdaten neu ein. Gelöscht wurde nichts.'))) : null,
    c.plain && c.key !== 'ready' ? h('div', { class: 'notice', id: 'credentials-plain' }, h('b', {}, T('Zugangsdaten liegen unverschlüsselt in der Datenbank')),
      h('p', {}, c.key === 'short' ? T('CREDENTIALS_KEY ist zu kurz: Nötig sind mindestens 32 Zeichen.') : T('Setze auf dem Server CREDENTIALS_KEY und starte neu, dann werden sie verschlüsselt. Bewahre den Schlüssel getrennt von den Sicherungen auf.'))) : null,
  ];
}

/* ---------------- Boards ---------------- */

async function holds() {
  const show = page('holds');
  show(T('Aufbewahrung'), await holdsSection());
}

// Alle Arbeitsbereiche, auch solche, die niemand mehr verwaltet. Verwaltet werden sie auf ihrer Übersichtsseite.
async function workspaces() {
  const show = page('workspaces');
  const search = h('input', { type: 'search', placeholder: T('Suchen …'), 'aria-label': T('Suchen'), class: 'admin-search' });
  const list = pagedList('/api/admin/workspaces', () => ({ q: search.value.trim() }), (rows) => (rows.length ? h('table', { class: 'admin-table', id: 'admin-workspaces' },
    h('thead', {}, h('tr', {}, [T('Name'), T('Verwaltet von'), T('Mitglieder'), T('Boards'), ''].map((t) => h('th', {}, t)))),
    h('tbody', {}, rows.map((w) => h('tr', { 'data-workspace': w.id }, h('td', {}, w.name),
      h('td', {}, w.managers.length ? w.managers.join(', ') : h('span', { class: 'pill warn' }, T('niemand'))), h('td', {}, String(w.members)), h('td', {}, String(w.boards)),
      h('td', {}, h('a', { class: 'btn small', href: '/#arbeitsbereich-' + w.id, 'aria-label': T`Arbeitsbereich „${w.name}“ öffnen` }, T('Öffnen'))))))) : h('p', { class: 'muted pad' }, search.value.trim() ? T('Keine Einträge.') : T('Noch keine Arbeitsbereiche.'))));
  search.addEventListener('input', list.search);
  const shown = show(T('Arbeitsbereiche'), h('p', { class: 'muted' }, T('Als Administration kannst du jeden Arbeitsbereich öffnen und dort Mitglieder ändern, etwa wenn ihn niemand mehr verwaltet.')),
    h('div', { class: 'admin-toolbar' }, search, list.count), list.el);
  if (shown) await list.load();
}

async function classes() {
  const show = page('classes');
  const { collab: c } = await api('/api/admin/settings');
  show(T('Vertraulichkeitsstufen'), await boardClassesSection(c));
}

async function announcements() {
  const show = page('announcements');
  show(T('Ankündigungen'), await announcementsSection());
}

async function boards() {
  const show = page('boards');
  const { classes: levels } = await api('/api/admin/board-classes');
  const wanted = location.hash.split('/')[1] || '';
  const level = h('select', { class: 'admin-filter', id: 'admin-board-class', 'aria-label': T('Vertraulichkeitsstufe'), hidden: !levels.length }, [['', T('Jede Vertraulichkeitsstufe')], ...levels.map((k) => [k.id, k.name]), ['none', T('Keine Stufe')]].map(([v, l]) => h('option', { value: v, selected: v === wanted }, l)));
  const search = h('input', { type: 'search', placeholder: T('Suchen …'), 'aria-label': T('Suchen'), class: 'admin-search' });
  const trash = h('select', { class: 'admin-filter', id: 'admin-board-trash', 'aria-label': T('Papierkorb') }, h('option', { value: '' }, T('Alle Boards')), h('option', { value: '1', selected: wanted === 'trash' }, T('Im Papierkorb')));
  const list = pagedList('/api/admin/boards', () => ({ q: search.value.trim(), class: level.value, trash: trash.value }), (rows) => h('table', { class: 'admin-table' },
      h('thead', {}, h('tr', {}, [T('Board'), T('Besitzer'), T('Elemente'), T('Mitglieder'), T('Zugriff'), T('Geändert'), ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, rows.map((b) => {
        const actions = h('button', { class: 'icon-btn small', 'data-focus': 'board:' + b.id, title: T('Aktionen'), html: ICONS.more });
        actions.onclick = () => menu(actions, [
          b.deletedAt ? null : { label: T('Öffnen'), icon: 'fit', onClick: () => window.open('/board/' + b.id, '_blank', 'noopener') },
          { label: T('Besitzer ändern …'), icon: 'users', onClick: () => changeOwner(b).catch((e) => toast(e.message)) },
          ...(b.deletedAt ? [
            { label: T('Wiederherstellen'), icon: 'restore', onClick: () => restoreBoard(b) },
            { label: T('Endgültig löschen'), icon: 'trash', danger: true, onClick: () => eraseBoard(b) },
          ] : ['-', { label: T('In den Papierkorb'), icon: 'trash', danger: true, onClick: async () => {
            if (!(await confirmDialog(T('Board löschen'), b.owner
              ? T`„${b.name}“ kommt in den Papierkorb und ist für alle Mitglieder nicht mehr erreichbar. ${b.owner} kann es dort wiederherstellen, bis es nach Ablauf der Frist endgültig gelöscht wird.`
              : T`„${b.name}“ kommt in den Papierkorb und wird nach Ablauf der Frist endgültig gelöscht.`, T('In den Papierkorb'), true))) return;
            try {
              await api('/api/boards/' + b.id, { method: 'DELETE' });
              toast(T('Board liegt im Papierkorb'));
              relist('boards');
            } catch (e) {
              toast(e.message);
            }
          } }]),
        ], { placement: 'left' });
        return h('tr', {},
          h('td', {}, b.deletedAt ? b.name : h('a', { href: '/board/' + b.id, target: '_blank', rel: 'noopener' }, b.name), b.online ? h('span', { class: 'pill ok', style: { marginLeft: '8px' } }, b.online + T(' online')) : null, b.class ? [' ', classTag(b.class)] : null, b.deletedAt ? [' ', h('span', { class: 'pill off' }, T('im Papierkorb')), h('div', { class: 'muted small' }, trashNote(b))] : null),
          h('td', {}, b.owner || h('span', { class: 'muted' }, T('ohne'))),
          h('td', {}, b.elements),
          h('td', {}, b.members),
          h('td', {}, LINK[b.linkAccess] + (b.linkAccess === 'private' ? '' : b.hasLinkPassword ? T(' · mit Kennwort') : T(' · ohne Kennwort'))),
          h('td', { title: fmtDate(b.updatedAt) }, relTime(new Date(b.updatedAt).getTime())),
          h('td', { class: 'actions' }, actions));
      }))));
  search.addEventListener('input', list.search);
  level.addEventListener('change', list.search);
  trash.addEventListener('change', list.search);
  if (!show(T('Boards'), h('div', { class: 'admin-toolbar' }, search, level, trash, list.count), list.el)) return;
  shownList = { id: 'boards', list };
  await list.load();
}

// purgeAt null: unter Aufbewahrung, siehe #holds
function trashNote(b) {
  if (b.kept) return T('Bleibt wegen einer Aufbewahrung erhalten');
  return T`Tage übrig: ${Math.max(0, Math.ceil((new Date(b.purgeAt).getTime() - Date.now()) / 86400000))}`;
}

async function restoreBoard(b) {
  try {
    const r = await api(`/api/trash/${b.id}/restore`, { method: 'POST' });
    toast(r.workspace ? T`„${b.name}“ wiederhergestellt. Es liegt im Arbeitsbereich „${r.workspace}“, dessen Mitglieder haben wieder Zugriff.` : T`„${b.name}“ wiederhergestellt`, r.workspace ? 8000 : undefined);
  } catch (e) {
    toast(e.message);
  }
  relist('boards'); // auch nach einem Fehler: Jemand anderes war womöglich schneller
}

async function eraseBoard(b) {
  if (!(await confirmDialog(T('Endgültig löschen'), T`„${b.name}“ wird mit allen Inhalten, Versionen, Dateien und Aufzeichnungen endgültig gelöscht. Das lässt sich nicht rückgängig machen.`, T('Endgültig löschen'), true))) return;
  try {
    await api('/api/trash/' + b.id, { method: 'DELETE' });
    toast(T('Endgültig gelöscht'));
  } catch (e) {
    toast(e.message, 8000);
  }
  relist('boards');
}

async function changeOwner(b) {
  const person = remotePicker(T('Person'), '/api/admin/users', { filter: 'active' }, (u) => `${u.displayName} (${u.email || T('ohne E-Mail')})`);
  await person.load();
  const m = modal(T('Besitzer ändern'), h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    try {
      if (!person.value()) throw new Error(T('Bitte wähle eine Person.'));
      await api('/api/admin/boards/' + b.id, { method: 'PATCH', body: { ownerId: person.value() } });
      m.close();
      toast(T('Besitzer geändert'));
      relist('boards');
    } catch (ex) {
      toast(ex.message);
    }
  } }, h('p', {}, T`Neuer Besitzer für „${b.name}“:`), person.el,
  h('p', { class: 'muted small' }, T('Die bisherige Person bleibt mit der Rolle „Bearbeiten“ Mitglied; die neue wird benachrichtigt.')),
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Übernehmen')))));
}

/* ---------------- Allgemeine Einstellungen ---------------- */

const LOG_LEVELS = [
  ['trace', T('trace – alles, auch Einzelschritte (nur zur Fehlersuche)')],
  ['debug', T('debug – zusätzlich jede Anfrage und abgelehnte Anfragen')],
  ['info', T('info – Start, Upgrades, wichtige Abläufe (empfohlen)')],
  ['warn', T('warn – nur Warnungen und Fehler')],
  ['error', T('error – nur Fehler')],
  ['fatal', T('fatal – nur Fehler, die den Betrieb beenden')],
  ['silent', T('silent – nichts protokollieren')],
];

async function settings() {
  const show = page('settings');
  const all = await api('/api/admin/settings');
  const s = all.general;
  const logLevel = h('select', {}, h('option', { value: '' }, T`Vorgabe aus LOG_LEVEL (${all.logInfo.envLevel})`),
    LOG_LEVELS.map(([v, l]) => h('option', { value: v, selected: all.logging.level === v }, l)));
  const err = errorBox();
  const siteName = h('input', { type: 'text', value: s.siteName, maxlength: 60 });
  const baseUrl = h('input', { type: 'url', value: s.baseUrl, placeholder: location.origin });
  const radio = (v, label, hint) => h('label', { class: 'radio-card' }, h('input', { type: 'radio', name: 'reg', value: v, checked: s.registration === v }), h('div', {}, h('b', {}, label), h('div', { class: 'muted small' }, hint)));
  const notifyAdmins = h('input', { type: 'checkbox', checked: s.notifyAdmins });
  const form = h('form', { class: 'form admin-form', onsubmit: async (e) => {
    e.preventDefault();
    err.hide();
    try {
      await saveSettings(all, { general: {
        siteName: siteName.value, baseUrl: baseUrl.value, registration: form.querySelector('input[name=reg]:checked').value, notifyAdmins: notifyAdmins.checked,
      }, logging: { level: logLevel.value } });
      toast(T('Einstellungen gespeichert'));
    } catch (ex) {
      err.show(ex.message);
    }
  } },
  h('fieldset', {}, h('legend', {}, T('Instanz')),
    h('label', {}, T('Name der Anwendung'), siteName, h('span', { class: 'field-hint' }, T('Erscheint auf der Anmeldeseite, im Betreff von E-Mails und in Authenticator-Apps.'))),
    h('label', {}, T('Öffentliche Adresse'), baseUrl, h('span', { class: 'field-hint' }, T('Wird für Links in E-Mails verwendet, z. B. https://board.example.de. Leer: nur Zugriffe über localhost oder die IP-Adressen dieses Servers erzeugen Links.')))),
  h('fieldset', {}, h('legend', {}, T('Registrierung')),
    radio('open', T('Offen'), T('Jede Person kann sich registrieren; nach Bestätigung der E-Mail-Adresse ist das Konto aktiv.')),
    radio('approval', T('Mit Freigabe'), T('Nach Bestätigung der E-Mail-Adresse muss ein Administrator das Konto freischalten.')),
    radio('closed', T('Geschlossen'), T('Nur Administratoren legen Konten an bzw. laden ein.')),
    h('label', { class: 'check' }, notifyAdmins, T('Administratoren per E-Mail über Registrierungen informieren, die auf Freigabe warten')),
    h('p', { class: 'muted small' }, T('Die E-Mail-Bestätigung ist immer erforderlich. Regeln für Kennwörter und E-Mail-Domains findest du unter „Sicherheit“.'))),
  h('fieldset', {}, h('legend', {}, T('Protokollierung (Server-Log)')),
    h('label', {}, T('Protokollstufe'), logLevel, h('span', { class: 'field-hint' },
      T`Gilt sofort, ohne Neustart. Aktuell: ${all.logInfo.current} · Ausgabeformat: ${all.logInfo.format === 'json' ? T('JSON') : T('Text')} (LOG_FORMAT). Das Protokoll erscheint in der Konsole bzw. in „docker compose logs app“. Geheimnisse wie Kennwörter und Tokens werden geschwärzt, IP-Adressen nicht protokolliert.`)),
    h('p', { class: 'muted small' }, T('Sicherheitsrelevante Ereignisse (Anmeldungen, Änderungen) stehen unabhängig davon im „Protokoll“ der Administration.'))),
  err.el,
  h('div', { class: 'form-actions start' }, h('button', { type: 'submit', class: 'btn primary' }, T('Speichern'))));
  show(T('Allgemeine Einstellungen'), form);
}

/* ---------------- Sicherheit ---------------- */

async function security() {
  const show = page('security');
  const all = await api('/api/admin/settings');
  const s = all.security;
  const vs = all.virusScanner;
  const requireScan = h('input', { type: 'checkbox', checked: s.requireVirusScan });
  const failOpen = h('input', { type: 'checkbox', checked: s.virusScanFailOpen });
  const err = errorBox();
  const minLen = h('input', { type: 'number', min: 8, max: 64, value: s.passwordMinLength });
  const hibp = h('input', { type: 'checkbox', checked: s.hibpCheck });
  const disposable = h('input', { type: 'checkbox', checked: s.blockDisposable });
  const blocked = h('textarea', { rows: 4, placeholder: T('eine Domain pro Zeile, z. B. example.com') }, s.blockedDomains);
  const allowed = h('textarea', { rows: 3, placeholder: T('leer = alle Domains erlaubt') }, s.allowedDomains);
  const requireMfa = h('input', { type: 'checkbox', checked: s.requireMfaAdmins });
  const requireMfaAll = h('input', { type: 'checkbox', checked: s.requireMfaAll, id: 'require-mfa-all' });
  const linkWarning = h('select', { id: 'link-warning-mode' }, [['off', T('nicht warnen')], ['ask', T('warnen, einzelne Seiten lassen sich ausnehmen')], ['always', T('immer warnen')]].map(([v, l]) => h('option', { value: v, selected: v === s.linkWarning }, l)));
  const idleMinutes = h('input', { type: 'number', min: 0, max: 1440, value: s.idleMinutes, id: 'idle-minutes' });
  const idleGuests = h('input', { type: 'checkbox', checked: s.idleGuests });
  const form = h('form', { class: 'form admin-form', onsubmit: async (e) => {
    e.preventDefault();
    err.hide();
    try {
      await saveSettings(all, { security: {
        passwordMinLength: Number(minLen.value), hibpCheck: hibp.checked, blockDisposable: disposable.checked,
        blockedDomains: blocked.value, allowedDomains: allowed.value, requireMfaAdmins: requireMfa.checked, requireMfaAll: requireMfaAll.checked, linkWarning: linkWarning.value, idleMinutes: Number(idleMinutes.value) || 0, idleGuests: idleGuests.checked,
        requireVirusScan: requireScan.checked, virusScanFailOpen: failOpen.checked,
      } });
      toast(T('Sicherheitseinstellungen gespeichert'));
      await security().catch((ex) => toast(ex.message)); // gespeichert ist schon
    } catch (ex) {
      err.show(ex.message);
    }
  } },
  h('fieldset', {}, h('legend', {}, T('Kennwörter')),
    h('label', {}, T('Mindestlänge'), minLen, h('span', { class: 'field-hint' }, T('Empfohlen: 12 oder mehr. Zusätzlich werden die 10.000 häufigsten Kennwörter, einfache Muster und Kennwörter mit Benutzername/E-Mail abgelehnt. Erzwungene Sonderzeichen gibt es bewusst nicht (NIST SP 800-63B).'))),
    h('label', { class: 'check' }, hibp, T('Kennwörter mit bekannten Datenlecks ablehnen („Have I Been Pwned“)')),
    h('p', { class: 'muted small' }, T('Dabei werden nur die ersten 5 Zeichen eines SHA-1-Hashs an api.pwnedpasswords.com übertragen (k-Anonymität), nie das Kennwort selbst. Ist der Dienst nicht erreichbar, wird die Prüfung übersprungen.'))),
  h('fieldset', {}, h('legend', {}, T('Abmeldung bei Untätigkeit')),
    h('label', {}, T('Vor Links auf fremde Seiten'), linkWarning, h('span', { class: 'field-hint' }, T('Der Hinweis zeigt vor dem Öffnen den echten Namen der Seite. Ausnahmen merkt sich nur der Browser der jeweiligen Person.'))),
    h('label', {}, T('Abmelden nach so vielen Minuten ohne Eingabe (0 = aus)'), idleMinutes, h('span', { class: 'field-hint' }, T('5 bis 1440. Vorher erscheint eine Warnung, mit der man angemeldet bleibt. Es zählen Maus, Tastatur und Berührung in allen Tabs, nicht aber der Abgleich im Hintergrund.'))),
    h('label', { class: 'check' }, idleGuests, T('Auch für Gäste')),
    h('p', { class: 'muted small' }, T('Unabhängig davon enden Sitzungen wie bisher spätestens nach 30 Tagen und nach 14 Tagen ohne Verbindung. Zugriffstokens der API sind nicht betroffen. Mit automatischer Weiterleitung zum Anmeldedienst kommt man beim nächsten Aufruf ohne Kennwort wieder hinein, solange die Sitzung dort besteht.'))),
  h('fieldset', {}, h('legend', {}, T('E-Mail-Domains')),
    h('label', { class: 'check' }, disposable, T('Wegwerf-E-Mail-Adressen sperren (mehrere Tausend bekannte Anbieter)')),
    h('label', {}, T('Zusätzlich gesperrte Domains'), blocked),
    h('label', {}, T('Nur diese Domains zulassen'), allowed, h('span', { class: 'field-hint' }, T('Z. B. die Firmendomain. Ist hier etwas eingetragen, sind alle anderen Domains für Registrierung, Einladungen und Änderungen der Adresse gesperrt. Subdomains sind eingeschlossen. Nicht betroffen sind Konten, die ein Anmeldedienst, SCIM oder die Administration anlegt.')))),
  h('fieldset', {}, h('legend', {}, T('Virenscan für hochgeladene Dateien')),
    h('p', {}, vs.configured
      ? (vs.reachable
        ? h('span', {}, h('span', { class: 'pill ok' }, T('aktiv')), T` ${vs.engine}, Signaturen ${vs.signatures}${vs.signaturesDate ? T(' vom ') + new Date(vs.signaturesDate).toLocaleString(LOCALE) : ''}. Die Signaturen aktualisiert ClamAV selbstständig (freshclam).`)
        : h('span', {}, h('span', { class: 'pill warn' }, T('nicht erreichbar')), ` ${vs.error || ''}`))
      : h('span', {}, h('span', { class: 'pill off' }, T('nicht eingerichtet')), T(' Mit docker compose wird ClamAV automatisch mitgestartet. Ohne Docker: ClamAV (clamd) installieren und CLAMAV_HOST/CLAMAV_PORT setzen.'))),
    h('p', { class: 'muted small' }, T('Geprüft werden alle hochgeladenen Bilder (Einfügen, Drag & Drop, Upload), Bilder in importierten Boards und Vorschaubilder. Zusätzlich muss der Dateiinhalt zum angegebenen Bildtyp passen.')),
    h('label', { class: 'check' }, requireScan, T('Uploads sperren, solange kein Virenscanner eingerichtet ist (empfohlen)')),
    h('label', { class: 'check' }, failOpen, T('Uploads trotzdem annehmen, wenn der Scanner vorübergehend nicht erreichbar ist (nicht empfohlen)'))),
  h('fieldset', {}, h('legend', {}, T('Zwei-Faktor-Anmeldung')),
    h('label', { class: 'check' }, requireMfa, T('Für Administratoren verpflichtend')),
    h('span', { class: 'field-hint' }, T('Ohne zweiten Faktor ruhen alle Administratorrechte, auch auf fremden Boards, in Teams und bei Zugriffstokens. Eigene Boards und das Einrichten bleiben möglich.')),
    h('p', { class: 'muted small' }, T('Administratoren ohne Zwei-Faktor-Anmeldung haben dann keinen Zugriff auf die Administration, bis sie sie im Profil unter „Sicherheit & Geräte“ eingerichtet haben. Jeder Benutzer kann sie freiwillig nutzen.')),
    h('label', { class: 'check' }, requireMfaAll, T('Für alle Konten verpflichtend, die sich mit einem Kennwort von vibeboard anmelden')),
    h('span', { class: 'field-hint' }, T('Wer sie noch nicht eingerichtet hat, wird sofort zum Einrichten geführt und kann vorher nichts anderes öffnen. Auch Zugriffstokens dieser Konten ruhen so lange. Anmeldungen über Keycloak, SAML, Kerberos oder LDAP und Gäste sind nicht betroffen.')),
    h('p', { class: 'muted small' }, h('a', { href: '#users/owes' }, T('Betroffene Konten ohne Zwei-Faktor-Anmeldung anzeigen'))),
    me.mfa ? null : h('p', { class: 'notice warn', id: 'own-mfa' }, T('Dein eigenes Konto hat noch keine Zwei-Faktor-Anmeldung.'), ' ', h('button', { type: 'button', class: 'btn small', onclick: () => openSecurityDialog(me, (u) => {
      me = u;
      if (u.mfa) document.getElementById('own-mfa')?.remove();
    }) }, T('Jetzt einrichten')))),
  err.el,
  h('div', { class: 'form-actions start' }, h('button', { type: 'submit', class: 'btn primary' }, T('Speichern'))));
  show(T('Sicherheit'), form);
}

/* ---------------- Zusammenarbeit ---------------- */

/* ---------------- Anmeldung ---------------- */

const adField = (label, input, hint) => h('label', {}, label, input, hint ? h('span', { class: 'field-hint' }, hint) : null);

// Ergebnis eines Verbindungstests – als Live-Region, damit Screenreader es ansagen
function testButton(provider, loginInput) {
  const out = h('div', { class: 'auth-test', role: 'status' });
  const btn = h('button', { type: 'button', class: 'btn', onclick: async () => {
    btn.disabled = true;
    out.textContent = T('Wird geprüft …');
    try {
      const { steps } = await api('/api/admin/auth/test', { method: 'POST', body: { provider, login: loginInput ? loginInput.value : '' } });
      out.textContent = '';
      for (const s of steps) {
        out.append(h('div', { class: s.ok ? 'ok-text' : 'warn-text' }, `${s.ok ? '✓' : '✗'} ${T(s.text)}`,
          s.details ? h('span', { class: 'muted small' }, ' ' + Object.entries(s.details).map(([k, v]) => `${k}: ${v}`).join(' · ')) : null));
      }
    } catch (e) {
      out.textContent = e.message;
    }
    btn.disabled = false;
  } }, T('Gespeicherte Einstellungen testen'));
  return h('div', { class: 'auth-test-row' }, loginInput ? adField(T('Beispiel-Anmeldename (optional)'), loginInput) : null, btn, out);
}

// Bleibt, bis jemand den Schalter ausschaltet oder hier zustimmt. Das übrige Formular bleibt dabei, wie es ist.
function assumedNote() {
  const note = h('div', { class: 'notice warn', role: 'note' }, h('p', {}, T('Dieser Schalter ist neu. Weil SAML hier schon eingeschaltet war, gelten Adressen wie bisher als bestätigt. Bitte prüfe, ob das stimmt. Wenn nicht, schalte ihn aus und speichere.')),
    h('button', { type: 'button', class: 'btn small', onclick: async () => {
      try {
        await api('/api/admin/settings', { method: 'PUT', body: { saml: { trustChecked: true } } });
        note.remove();
        toast(T('Einstellungen gespeichert'));
      } catch (ex) {
        toast(ex.message);
      }
    } }, T('Geprüft: Die Adressen sind bestätigt')));
  return note;
}

async function signin() {
  const show = page('signin');
  const all = await api('/api/admin/settings');
  const { auth, oidc, ldap, kerberos, saml, scim } = all;
  const err = errorBox();
  const text = (value, attrs = {}) => h('input', { type: 'text', value, spellcheck: 'false', autocomplete: 'off', ...attrs });
  const box = (checked) => h('input', { type: 'checkbox', checked });
  const select = (value, options) => h('select', {}, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l)));
  const a = {
    localLogin: select(auth.localLogin, [['all', T('Alle lokalen Konten')], ['admins', T('Nur Administratoren (Notzugang)')]]),
    provision: select(auth.provision, [['active', T('Konto automatisch anlegen und freischalten')], ['pending', T('Konto anlegen, Freigabe durch Admin')], ['off', T('Kein neues Konto – nur vorhandene Adressen')]]),
    sessionHours: h('input', { type: 'number', min: 1, max: 720, value: auth.sessionHours }),
    autoSso: select(auth.autoSso, [['', T('Nein, Anmeldeseite zeigen')], ['oidc', 'Keycloak'], ['saml', 'SAML'], ['kerberos', 'Kerberos']]),
  };
  const o = {
    enabled: box(oidc.enabled), label: text(oidc.label, { maxlength: 40 }), issuer: text(oidc.issuer, { placeholder: 'https://sso.example.org/realms/firma' }), clientId: text(oidc.clientId),
    clientSecret: h('input', { type: 'password', autocomplete: 'new-password', placeholder: secretHint(oidc, oidc.hasSecret) }),
    clearSecret: box(false), scopes: text(oidc.scopes), requiredRole: text(oidc.requiredRole), adminRole: text(oidc.adminRole), trustUnverifiedEmail: box(oidc.trustUnverifiedEmail),
  };
  const l = {
    enabled: box(ldap.enabled), url: text(ldap.url, { placeholder: 'ldaps://dc.example.org:636' }), startTls: box(ldap.startTls), rejectUnauthorized: box(ldap.rejectUnauthorized),
    caCert: h('textarea', { rows: 3, spellcheck: 'false', placeholder: '-----BEGIN CERTIFICATE-----' }, ldap.caCert),
    bindDn: text(ldap.bindDn, { placeholder: 'CN=vibeboard,OU=Dienste,DC=example,DC=org' }),
    bindPassword: h('input', { type: 'password', autocomplete: 'new-password', placeholder: secretHint(ldap, ldap.hasPassword) }), clearPassword: box(false),
    baseDn: text(ldap.baseDn, { placeholder: 'DC=example,DC=org' }), userFilter: h('textarea', { rows: 3, spellcheck: 'false' }, ldap.userFilter),
    attrId: text(ldap.attrId), attrLogin: text(ldap.attrLogin), attrEmail: text(ldap.attrEmail), attrName: text(ldap.attrName), attrGroups: text(ldap.attrGroups),
    nestedGroups: box(ldap.nestedGroups), requiredGroup: text(ldap.requiredGroup), adminGroup: text(ldap.adminGroup),
  };
  const k = { enabled: box(kerberos.enabled), label: text(kerberos.label, { maxlength: 40 }), realm: text(kerberos.realm, { placeholder: 'EXAMPLE.ORG' }), servicePrincipal: text(kerberos.servicePrincipal, { placeholder: 'HTTP/board.example.org' }), emailDomain: text(kerberos.emailDomain) };
  const sa = {
    enabled: box(saml.enabled), label: text(saml.label, { maxlength: 40 }), entryPoint: text(saml.entryPoint, { placeholder: 'https://idp.example.org/saml/sso' }), issuer: text(saml.issuer),
    idpCert: h('textarea', { rows: 4, spellcheck: 'false', placeholder: '-----BEGIN CERTIFICATE-----' }, saml.idpCert),
    attrEmail: text(saml.attrEmail), attrName: text(saml.attrName), attrGroups: text(saml.attrGroups), requiredGroup: text(saml.requiredGroup), adminGroup: text(saml.adminGroup), trustEmail: box(saml.trustEmail),
  };
  const scimOn = box(scim.enabled);
  const values = (fields) => Object.fromEntries(Object.entries(fields).map(([key, el]) => [key, el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value]));
  const form = h('form', { class: 'form admin-form', onsubmit: async (e) => {
    e.preventDefault();
    err.hide();
    if (auth.localLogin === 'all' && a.localLogin.value === 'admins'
      && !(await confirmDialog(T('Lokale Anmeldung einschränken'), T('Personen mit lokalem Kennwort können sich dann nicht mehr damit anmelden. Sie brauchen ein Konto beim Anmeldedienst mit derselben E-Mail-Adresse. Administratoren behalten den Notzugang.'), T('Einschränken'), true))) return;
    try {
      await saveSettings(all, { oidc: values(o), ldap: values(l), kerberos: values(k), saml: values(sa), scim: { enabled: scimOn.checked }, auth: values(a) });
      toast(T('Einstellungen gespeichert'));
      await signin().catch((ex) => toast(ex.message)); // gespeichert ist schon
    } catch (ex) {
      err.show(ex.message);
    }
  } },
  h('p', { class: 'muted' }, T('Mehrere Methoden können gleichzeitig aktiv sein. So lässt sich umstellen, ohne dass jemand den Zugang verliert. Lokale Administrator-Konten behalten immer ihren Notzugang, auch wenn ein Anmeldedienst ausfällt.')),
  h('fieldset', {}, h('legend', {}, T('Allgemein')),
    adField(T('Anmeldung mit lokalem Kennwort'), a.localLogin, T('„Nur Administratoren“ schließt zugleich die Registrierung.')),
    adField(T('Bei der ersten externen Anmeldung'), a.provision, T('Hat jemand bereits ein Konto mit derselben E-Mail-Adresse, wird es verknüpft. Administrator-Konten nur nach Freigabe in der Benutzerverwaltung.')),
    adField(T('Gültigkeit externer Sitzungen (Stunden)'), a.sessionHours, T('Im Verzeichnis gesperrte Personen fallen spätestens nach dieser Zeit heraus.')),
    adField(T('Anmeldeseite direkt weiterleiten'), a.autoSso, T('Mit ?local=1 an der Adresse /login bleibt die Anmeldeseite erreichbar.'))),
  h('fieldset', {}, h('legend', {}, T('Umzug eines Anmeldedienstes')),
    h('p', { class: 'muted small' }, T('Nennt ein Dienst zu einer Adresse eine andere Kennung als bisher, lehnt vibeboard die Anmeldung ab: Die Adresse könnte jetzt jemand anderem gehören. Nach einem Umzug des Dienstes sind alle Kennungen neu. Lass sie dann für alle verknüpften Konten zu und nimm das zurück, sobald sich alle angemeldet haben. Administrator-Konten gibst du einzeln in der Benutzerverwaltung frei.')),
    ...[['oidc', 'Keycloak'], ['ldap', 'LDAP']].map(([id, name]) => h('div', { class: 'form-row' }, h('span', {}, name),
      h('button', { type: 'button', class: 'btn small', onclick: () => releaseAll(id, name, true) }, T('Neue Kennungen zulassen')), h('button', { type: 'button', class: 'btn small', onclick: () => releaseAll(id, name, false) }, T('Zurücknehmen'))))),
  h('fieldset', {}, h('legend', {}, 'Keycloak (OpenID Connect)'),
    h('label', { class: 'check' }, o.enabled, T('Anmeldung über Keycloak einschalten')),
    h('p', { class: 'muted small' }, T`Client in Keycloak mit Standard Flow anlegen. Gültige Weiterleitung: ${(location.origin)}/api/auth/oidc/callback · nach der Abmeldung: ${location.origin}/login`),
    adField(T('Aussteller-Adresse (Issuer)'), o.issuer), h('div', { class: 'form-row' }, adField(T('Client-ID'), o.clientId), adField(T('Client-Geheimnis'), o.clientSecret)),
    oidc.hasSecret || oidc.lost ? h('label', { class: 'check' }, o.clearSecret, T('Gespeichertes Client-Geheimnis entfernen')) : null,
    h('div', { class: 'form-row' }, adField(T('Text auf der Schaltfläche'), o.label), adField(T('Scopes'), o.scopes)),
    h('div', { class: 'form-row' }, adField(T('Nötige Rolle oder Gruppe (optional)'), o.requiredRole), adField(T('Rolle oder Gruppe für Adminrechte (optional)'), o.adminRole)),
    h('label', { class: 'check' }, o.trustUnverifiedEmail, T('E-Mail-Adressen auch ohne Bestätigungsvermerk vertrauen')),
    h('p', { class: 'muted small' }, T('Nur einschalten, wenn in Keycloak niemand seine Adresse selbst ändern kann: Sonst ließen sich fremde Konten und Einladungen übernehmen, und wer eine passende Adresse einträgt, käme über die E-Mail-Domain in Teams.')),
    testButton('oidc')),
  h('fieldset', {}, h('legend', {}, 'LDAP / Active Directory'),
    h('label', { class: 'check' }, l.enabled, T('Anmeldung über LDAP einschalten')),
    h('p', { class: 'muted small' }, T('Die Felder sind für Active Directory vorbelegt. Angemeldet wird im normalen Formular mit Anmeldename, UPN oder E-Mail-Adresse.')),
    adField(T('Server-Adresse'), l.url, T('ldaps:// oder ldap:// mit StartTLS – Kennwörter gehen nie unverschlüsselt über das Netz.')),
    h('label', { class: 'check' }, l.startTls, T('StartTLS verwenden')), h('label', { class: 'check' }, l.rejectUnauthorized, T('Serverzertifikat prüfen')),
    adField(T('Eigene Zertifizierungsstelle (PEM, optional)'), l.caCert),
    h('div', { class: 'form-row' }, adField(T('Dienstkonto (Bind-DN)'), l.bindDn), adField(T('Kennwort des Dienstkontos'), l.bindPassword)),
    ldap.hasPassword || ldap.lost ? h('label', { class: 'check' }, l.clearPassword, T('Gespeichertes Kennwort entfernen')) : null,
    adField(T('Suchbasis (Base-DN)'), l.baseDn), adField(T('Suchfilter'), l.userFilter, T('{login} wird durch die Eingabe ersetzt. Vorbelegt: Personen, keine deaktivierten Konten.')),
    h('div', { class: 'form-row' }, adField(T('Dauerhafte Kennung'), l.attrId), adField(T('Anmeldename'), l.attrLogin)),
    h('div', { class: 'form-row' }, adField(T('E-Mail-Adresse'), l.attrEmail), adField(T('Anzeigename'), l.attrName)),
    adField(T('Gruppen'), l.attrGroups),
    h('div', { class: 'form-row' }, adField(T('Nötige Gruppe (DN, optional)'), l.requiredGroup), adField(T('Gruppe für Adminrechte (DN, optional)'), l.adminGroup)),
    h('label', { class: 'check' }, l.nestedGroups, T('Verschachtelte Gruppen auflösen (nur Active Directory)')),
    testButton('ldap', text(''))),
  h('fieldset', {}, h('legend', {}, 'SAML 2.0'),
    h('label', { class: 'check' }, sa.enabled, T('Anmeldung über SAML einschalten')),
    h('p', { class: 'muted small' }, T`Metadaten für den Identitätsanbieter: ${location.origin}/api/auth/saml/metadata · Antwortadresse (ACS): ${location.origin}/api/auth/saml/acs`),
    adField(T('Anmeldeadresse des Identitätsanbieters (SSO-URL)'), sa.entryPoint), adField(T('Zertifikat des Identitätsanbieters (PEM)'), sa.idpCert),
    h('div', { class: 'form-row' }, adField(T('Eigene Kennung (Entity ID, optional)'), sa.issuer), adField(T('Text auf der Schaltfläche'), sa.label)),
    h('div', { class: 'form-row' }, adField(T('Attribut für die E-Mail-Adresse'), sa.attrEmail), adField(T('Attribut für den Namen'), sa.attrName)),
    h('div', { class: 'form-row' }, adField(T('Attribut für Gruppen'), sa.attrGroups), adField(T('Nötige Gruppe (optional)'), sa.requiredGroup)),
    adField(T('Gruppe für Adminrechte (optional)'), sa.adminGroup),
    h('label', { class: 'check' }, sa.trustEmail, T('Adressen dieses Anbieters sind bestätigt')),
    h('p', { class: 'muted small' }, T('Einschalten, wenn beim Anbieter niemand eine ungeprüfte Adresse eintragen kann: Darüber werden Konten verknüpft und Einladungen eingelöst. Ist es aus, kann sich nur anmelden, wessen Konto schon mit SAML verknüpft ist.')),
    saml.assumed ? assumedNote() : null,
    testButton('saml')),
  h('fieldset', {}, h('legend', {}, 'SCIM 2.0'),
    h('label', { class: 'check' }, scimOn, T('Konten automatisch über SCIM anlegen und sperren')),
    h('p', { class: 'muted small' }, T`Der Identitätsanbieter verwaltet die Konten über ${location.origin}/scim/v2. Gesperrt wird statt gelöscht, Boards bleiben erhalten. Gruppen werden nicht übertragen.`),
    h('div', {}, h('button', { type: 'button', class: 'btn', onclick: async (e) => {
      const button = e.currentTarget;
      if (scim.hasToken && !(await confirmDialog(T('Neues Token erzeugen'), T('Das bisherige Token verliert sofort seine Gültigkeit.'), T('Erzeugen'), true))) return;
      try {
        const r = await api('/api/admin/scim/token', { method: 'POST' });
        scim.hasToken = true; // das nächste ersetzt dieses
        button.textContent = T('Neues Token erzeugen');
        showToken(r.token);
      } catch (ex) {
        toast(ex.message);
      }
    } }, scim.hasToken ? T('Neues Token erzeugen') : T('Token erzeugen')))),
  h('fieldset', {}, h('legend', {}, 'Kerberos (SSO)'),
    h('label', { class: 'check' }, k.enabled, T('Einmalanmeldung per Kerberos einschalten')),
    h('p', { class: 'muted small' }, T('Braucht eine Keytab-Datei für den Dienst (KRB5_KTNAME) und im Browser die Freigabe dieser Adresse. Ist LDAP eingeschaltet, kommen Adresse, Name und Gruppen aus dem Verzeichnis.')),
    h('div', { class: 'form-row' }, adField(T('Realm'), k.realm), adField(T('Dienstprinzipal (optional)'), k.servicePrincipal)),
    h('div', { class: 'form-row' }, adField(T('Text auf der Schaltfläche'), k.label), adField(T('E-Mail-Domain (nötig ohne LDAP)'), k.emailDomain, T('Kurzname@Domain muss das Postfach der Person sein: Darüber werden Konten und Einladungen zugeordnet.'))),
    testButton('kerberos')),
  err.el,
  h('div', { class: 'form-actions start' }, h('button', { type: 'submit', class: 'btn primary' }, T('Speichern'))));
  show(T('Anmeldung'), form);
}

async function collab() {
  const show = page('collab');
  const all = await api('/api/admin/settings');
  const c = all.collab;
  const err = errorBox();
  const mentionEmails = h('input', { type: 'checkbox', checked: c.mentionEmails });
  const chat = h('input', { type: 'checkbox', checked: c.chat });
  const guestLinks = h('input', { type: 'checkbox', checked: c.guestLinks });
  const guestMaxDays = h('input', { type: 'number', min: 1, max: 365, value: c.guestMaxDays });
  const guestContributions = h('input', { type: 'checkbox', checked: c.guestContributions });
  const guestCommentImages = h('input', { type: 'checkbox', checked: c.guestCommentImages });
  const guestNoteLimit = h('input', { type: 'number', min: 1, max: 500, value: c.guestNoteLimit });
  const linkPasswordRequired = h('input', { type: 'checkbox', id: 'link-password-required', checked: c.linkPasswordRequired });
  const linkMax = h('select', {}, [['edit', T('Ansehen, Kommentieren und Bearbeiten')], ['comment', T('Ansehen und Kommentieren')], ['view', T('Nur Ansehen')], ['private', T('Keine Link-Freigaben')]].map(([v, l]) => h('option', { value: v, selected: c.linkMax === v }, l)));
  const linkExpireDays = h('input', { type: 'number', min: 0, max: 3650, value: c.linkExpireDays });
  const shareDefaultRole = h('select', {}, [['editor', T('bearbeiten')], ['commenter', T('kommentieren')], ['viewer', T('ansehen')]].map(([v, l]) => h('option', { value: v, selected: c.shareDefaultRole === v }, l)));
  const accessRequests = h('input', { type: 'checkbox', checked: c.accessRequests });
  const teamCreation = h('select', {}, h('option', { value: 'all', selected: c.teamCreation === 'all' }, T('alle angemeldeten Benutzer')), h('option', { value: 'admins', selected: c.teamCreation === 'admins' }, T('nur Administratoren')));
  const teamLinks = h('input', { type: 'checkbox', checked: c.teamLinks, id: 'team-links' });
  const templateLinks = h('input', { type: 'checkbox', checked: c.templateLinks, id: 'template-links-on' });
  const recordings = h('input', { type: 'checkbox', checked: c.recordings });
  const recordingMax = h('input', { type: 'number', min: 1, max: 30, value: c.recordingMaxMinutes });
  const recordingCamera = h('input', { type: 'checkbox', checked: c.recordingCamera, id: 'recording-camera' });
  const files = h('input', { type: 'checkbox', checked: c.files });
  const fileMax = h('input', { type: 'number', min: 1, max: 100, value: c.fileMaxMb });
  const media = h('input', { type: 'checkbox', checked: c.media, id: 'media-on' });
  const mediaMax = h('input', { type: 'number', min: 1, max: 100, value: c.mediaMaxMb, id: 'media-max' });
  const voiceComments = h('input', { type: 'checkbox', checked: c.voiceComments, id: 'voice-comments' });
  const voiceMax = h('input', { type: 'number', min: 10, max: 300, value: c.voiceMaxSeconds, id: 'voice-max' });
  const storageMax = h('input', { type: 'number', min: 0, max: 10000000, value: c.storageMaxMb });
  const trashDays = h('input', { type: 'number', min: 1, max: 365, value: c.trashDays });
  const webhooks = h('input', { type: 'checkbox', checked: c.webhooks });
  const webhookPrivate = h('input', { type: 'checkbox', checked: c.webhookPrivate });
  const activityFeed = h('input', { type: 'checkbox', checked: c.activityFeed, id: 'activity-feed' });
  const feedNames = h('input', { type: 'checkbox', checked: c.feedNames, id: 'feed-names' });
  const linkPreviews = h('input', { type: 'checkbox', checked: c.linkPreviews });
  const urlImports = h('input', { type: 'checkbox', checked: c.urlImports });
  const ownShapes = h('input', { type: 'checkbox', checked: c.ownShapes });
  const imageSearch = h('input', { type: 'checkbox', checked: all.images.search, id: 'image-search-on' });
  const imageKey = h('input', { type: 'password', autocomplete: 'off', maxlength: 100, placeholder: all.images.lost ? secretHint(all.images) : all.images.hasKey ? T('•••••••• (gespeichert – leer lassen zum Beibehalten)') : '' });
  const imageKeyClear = h('input', { type: 'checkbox', onchange: () => imageKeyClear.checked && (imageSearch.checked = false) });
  const embedHosts = h('textarea', { rows: 4, spellcheck: 'false', placeholder: 'video.example.org\n*.example.com' }, c.embedHosts);
  const boardEmbeds = h('input', { type: 'checkbox', checked: c.boardEmbeds });
  const boardEmbedSites = h('textarea', { rows: 3, spellcheck: 'false', placeholder: 'intranet.example.org\n*.example.com' }, c.boardEmbedSites);
  const boardDisplays = h('input', { type: 'checkbox', checked: c.boardDisplays, id: 'board-displays' });
  const conference = h('input', { type: 'checkbox', checked: c.conference });
  const conferenceServer = h('input', { type: 'url', maxlength: 2000, placeholder: 'https://konferenz.example.org', value: c.conferenceServer });
  const form = h('form', { class: 'form admin-form', onsubmit: async (e) => {
    e.preventDefault();
    err.hide();
    if (c.boardEmbeds && !boardEmbeds.checked && !(await confirmDialog(T('Einbetten abschalten'), T('Alle bestehenden Einbettungen werden widerrufen und zeigen nichts mehr an. Beim späteren Einschalten leben sie nicht wieder auf.'), T('Abschalten'), true))) return;
    if (c.boardDisplays && !boardDisplays.checked && !(await confirmDialog(T('Displays abschalten'), T('Alle verbundenen Displays werden getrennt und zeigen nichts mehr an.'), T('Abschalten'), true))) return;
    // Displays haben kein Kennwort und gelten als Link-Freigabe: Auch diese beiden Vorgaben beenden sie
    const screens = c.boardDisplays && boardDisplays.checked && !c.linkPasswordRequired && c.linkMax !== 'private';
    if (screens && (linkPasswordRequired.checked || linkMax.value === 'private') && !(await confirmDialog(T('Displays trennen'), T('Mit dieser Vorgabe für Link-Freigaben sind Displays nicht erlaubt. Alle verbundenen Displays werden getrennt und zeigen nichts mehr an.'), T('Trennen'), true))) return;
    if (c.teamLinks && !teamLinks.checked && !(await confirmDialog(T('Einladungslinks abschalten'), T('Alle bestehenden Einladungslinks für Teams werden widerrufen. Beim späteren Einschalten leben sie nicht wieder auf. Wer schon beigetreten ist, bleibt im Team.'), T('Abschalten'), true))) return;
    if (c.templateLinks && !templateLinks.checked && !(await confirmDialog(T('Vorlagenlinks abschalten'), T('Alle bestehenden Vorlagenlinks werden widerrufen. Beim späteren Einschalten leben sie nicht wieder auf. Schon angelegte Kopien bleiben.'), T('Abschalten'), true))) return;
    if (c.guestLinks && !guestLinks.checked && !(await confirmDialog(T('Gastzugang abschalten'), T('Alle bestehenden Gastlinks werden gesperrt und alle Gäste sofort abgemeldet.'), T('Abschalten'), true))) return;
    if (c.guestLinks && guestLinks.checked && c.guestContributions && !guestContributions.checked && !(await confirmDialog(T('Stufe „Beiträge“ abschalten'), T('Alle Gastlinks mit dieser Stufe werden gesperrt und ihre Gäste sofort abgemeldet. Ihre Notizen bleiben auf den Boards.'), T('Abschalten'), true))) return;
    const levels = ['private', 'view', 'comment', 'edit'], expire = Number(linkExpireDays.value) || 0;
    if (levels.indexOf(linkMax.value) < levels.indexOf(c.linkMax) && !(await confirmDialog(T('Link-Freigaben einschränken'), T('Bestehende Link-Freigaben über dieser Stufe werden sofort gesenkt. Das lässt sich nicht gesammelt rückgängig machen. Eingeladene Personen behalten ihren Zugriff.'), T('Einschränken'), true))) return;
    if (expire && (!c.linkExpireDays || expire < c.linkExpireDays) && !(await confirmDialog(T('Ungenutzte Link-Freigaben beenden'), T('Link-Freigaben, die schon länger als diese Frist niemand genutzt hat, enden sofort. Eingeladene Personen behalten ihren Zugriff.'), T('Einschalten'), true))) return;
    try {
      await saveSettings(all, { collab: {
        mentionEmails: mentionEmails.checked, chat: chat.checked, guestLinks: guestLinks.checked, guestMaxDays: Number(guestMaxDays.value),
        guestContributions: guestContributions.checked, guestNoteLimit: Number(guestNoteLimit.value), guestCommentImages: guestCommentImages.checked,
        teamCreation: teamCreation.value, teamLinks: teamLinks.checked, templateLinks: templateLinks.checked, linkPasswordRequired: linkPasswordRequired.checked, linkMax: linkMax.value, linkExpireDays: expire, shareDefaultRole: shareDefaultRole.value, accessRequests: accessRequests.checked, recordings: recordings.checked, recordingMaxMinutes: Number(recordingMax.value), recordingCamera: recordingCamera.checked,
        files: files.checked, fileMaxMb: Number(fileMax.value), media: media.checked, mediaMaxMb: Number(mediaMax.value), voiceComments: voiceComments.checked, voiceMaxSeconds: Number(voiceMax.value), storageMaxMb: Number(storageMax.value) || 0, trashDays: Number(trashDays.value),
        activityFeed: activityFeed.checked, feedNames: feedNames.checked,
        webhooks: webhooks.checked, webhookPrivate: webhookPrivate.checked, linkPreviews: linkPreviews.checked, urlImports: urlImports.checked, ownShapes: ownShapes.checked, embedHosts: embedHosts.value,
        boardEmbeds: boardEmbeds.checked, boardEmbedSites: boardEmbedSites.value, boardDisplays: boardDisplays.checked, conference: conference.checked, conferenceServer: conferenceServer.value.trim(),
      }, images: { search: imageSearch.checked, pixabayKey: imageKey.value.trim(), clearKey: imageKeyClear.checked } });
      toast(T('Einstellungen gespeichert'));
      collab();
    } catch (ex) {
      err.show(ex.message);
    }
  } },
  h('fieldset', {}, h('legend', {}, T('Benachrichtigungen')),
    h('label', { class: 'check' }, mentionEmails, T('Benachrichtigungen auch per E-Mail verschicken')),
    h('p', { class: 'muted small' }, T('Gilt für Erwähnungen, Antworten, Zuweisungen, Prüfungen, Board-Chat, Statusmeldungen, Zugriffsanfragen, Team-Einladungen, Besitzwechsel, abonnierte Boards, unbenutzte Boards und Retro-Zusammenfassungen. In der Glocke erscheinen Benachrichtigungen immer. Zu Beiträgen auf einem Board gehen E-Mails nur an Personen, die gerade nicht dort sind – höchstens eine alle zehn Minuten. Jede Person kann sie im Profil abschalten. Nicht betroffen ist die E-Mail, die jemand beim Teilen eines Boards verschickt. Voraussetzung ist ein eingerichteter Mailserver.'))),
  h('fieldset', {}, h('legend', {}, T('Aktivitätsfeed auf der Startseite')),
    h('label', { class: 'check' }, activityFeed, T('Neue Boards, Statusmeldungen und laufende Sitzungen auf der Startseite zeigen')),
    h('label', { class: 'check' }, feedNames, T('Bei laufenden Sitzungen auch die Namen nennen')),
    h('p', { class: 'muted small' }, T('Jede Person sieht nur Boards, zu denen sie heute gehört. Der Feed nennt Tage, keine Uhrzeiten, und wertet keine Tätigkeit einzelner Personen aus. Boards im Inkognito-Modus und Gäste fehlen. Im Profil kann sich jede Person aus den laufenden Sitzungen herausnehmen. Bitte die Datenschutzerklärung ergänzen (Vorlage unter „Rechtliches“).'))),
  h('fieldset', {}, h('legend', {}, T('Board-Chat')),
    h('label', { class: 'check' }, chat, T('Dauerhaften Chat auf allen Boards anbieten')),
    h('p', { class: 'muted small' }, T('Lesen kann, wer das Board sieht, schreiben, wer kommentieren darf, auch Gäste. Beim Abschalten bleiben vorhandene Nachrichten gespeichert und erscheinen nach dem Einschalten wieder. Bitte die Datenschutzerklärung ergänzen (Vorlage unter „Rechtliches“).'))),
  h('fieldset', {}, h('legend', {}, T('Gastzugang per Link')),
    h('label', { class: 'check' }, guestLinks, T('Besitzer dürfen Gastlinks erstellen (Zugang ohne Konto)')),
    h('label', {}, T('Längste Gültigkeit eines Gastlinks (Tage)'), guestMaxDays),
    h('label', { class: 'check' }, guestContributions, T('Gastlinks mit der Stufe „Beiträge“ erlauben (Gäste legen eigene Notizen an)')),
    h('label', {}, T('Höchstzahl eigener Notizen je Gast'), guestNoteLimit),
    h('label', { class: 'check' }, guestCommentImages, T('Gäste dürfen Bilder an Kommentare anhängen')),
    h('p', { class: 'muted small' }, T('Gäste geben nur einen Namen an und sehen ausschließlich das eine Board. Sie dürfen ansehen oder kommentieren, mit der Stufe „Beiträge“ zusätzlich eigene Notizen anlegen, ändern und löschen. Ihre Zugänge werden mit Ablauf oder Sperre des Links gelöscht, ihre Beiträge bleiben. Bitte die Datenschutzerklärung ergänzen (Vorlage unter „Rechtliches“).'))),
  h('fieldset', {}, h('legend', {}, T('Teilen')),
    h('label', {}, T('Vorgeschlagene Rolle beim Einladen'), shareDefaultRole),
    h('label', {}, T('Link-Freigaben erlauben höchstens'), linkMax),
    h('label', {}, T('Ungenutzte Link-Freigaben nach so vielen Tagen beenden (0 = nie)'), linkExpireDays),
    h('p', { class: 'muted small' }, T('Betrifft den Zugriff über den Link zum Board. Gespeichert wird dafür je Board nur, wann er zuletzt genutzt wurde, nicht von wem. Für Gastlinks gelten die Einstellungen oben.'))),
  h('fieldset', {}, h('legend', {}, T('Vorlagenlinks')),
    h('label', { class: 'check' }, templateLinks, T('Besitzer dürfen Vorlagenlinks erstellen')),
    h('p', { class: 'muted small' }, T('Über einen Vorlagenlink legt sich jede Person mit Konto eine eigene Kopie des Boards an, ohne Zugriff auf das Original. Jeder Link ist befristet, zählt seine Kopien und lässt sich widerrufen. Sind Link-Freigaben abgeschaltet oder nur mit Kennwort erlaubt, ruhen Vorlagenlinks.'))),
  h('fieldset', {}, h('legend', {}, T('Kennwort für Links')),
    h('label', { class: 'check' }, linkPasswordRequired, T('Kennwort für Link-Freigaben verlangen')),
    h('p', { class: 'muted small' }, T('Neue Link-Freigaben und Gastlinks lassen sich dann nur mit Kennwort anlegen. Bestehende bleiben unverändert; im Teilen-Dialog und unter „Boards“ steht bei ihnen „ohne Kennwort“.'))),
  h('fieldset', {}, h('legend', {}, T('Teams')),
    h('label', {}, T('Teams und Arbeitsbereiche anlegen dürfen'), teamCreation),
    h('label', { class: 'check' }, teamLinks, T('Team-Verwaltende dürfen Einladungslinks erstellen')),
    h('p', { class: 'muted small' }, T('Ein Link gilt höchstens 90 Tage und für eine begrenzte Zahl von Beitritten. Beitreten können nur Personen mit Konto; an der Registrierung ändert er nichts.'))),
  h('fieldset', {}, h('legend', {}, T('Zugriffsanfragen')),
    h('label', { class: 'check' }, accessRequests, T('Angemeldete Personen ohne Berechtigung dürfen beim Besitzer Zugriff oder mehr Rechte anfragen')),
    h('p', { class: 'muted small' }, T('Die Anfrage verrät der anfragenden Person weder Namen noch Inhalt des Boards. Der Besitzer sieht sie in der Glocke und im Teilen-Dialog und nimmt sie an oder lehnt sie ab. Offene Anfragen werden nach 30 Tagen gelöscht.'))),
  h('fieldset', {}, h('legend', {}, T('Aufzeichnungen (Rundgänge)')),
    h('label', { class: 'check' }, recordings, T('Aufzeichnungen erlauben (Ansicht, Zeiger, Laser – optional mit Ton)')),
    h('label', {}, T('Längste Aufzeichnung (Minuten)'), recordingMax),
    h('p', { class: 'muted small' }, T('Tonspuren werden wie Uploads auf Schadsoftware geprüft und bis zum Löschen der Aufzeichnung gespeichert.')),
    h('label', { class: 'check' }, recordingCamera, T('Kamerabild in Aufzeichnungen erlauben')),
    h('p', { class: 'muted small' }, T('Wer aufzeichnet, wählt die Kamera je Aufnahme selbst. Gesichter sind personenbezogene Daten, und ein Kamerabild braucht etwa 2,5 MB je Minute. Beim Abschalten bleiben vorhandene Aufzeichnungen abspielbar.')),
    h('p', { class: 'muted small' }, T('Der Webserver vor vibeboard muss Anfragen in dieser Größe erlauben, für 30 Minuten 100 MB (nginx: client_max_body_size). Zum Hochladen braucht es eine Verbindung mit mindestens 1,3 Mbit/s.'))),
  h('fieldset', {}, h('legend', {}, T('Sprachnachrichten')),
    h('label', { class: 'check' }, voiceComments, T('Sprachnachrichten in Kommentaren erlauben')),
    h('label', {}, T('Längste Sprachnachricht (Sekunden)'), voiceMax),
    h('p', { class: 'muted small' }, T('Aufnehmen können Personen mit Konto, die kommentieren dürfen, abspielen alle mit Zugriff auf das Board. Es gibt keine Umschrift in Text. Beim Abschalten bleiben vorhandene Nachrichten hörbar, bis ihr Kommentar gelöscht wird. Stimmen sind personenbezogene Daten: Bitte die Datenschutzerklärung ergänzen (Vorlage unter „Rechtliches“).'))),
  h('fieldset', {}, h('legend', {}, T('Dateianhänge')),
    h('label', { class: 'check' }, files, T('Dateien auf Boards erlauben (PDF, Word, Excel, PowerPoint, OpenDocument, Text, CSV, JSON)')),
    h('label', {}, T('Größte Datei (MB)'), fileMax),
    h('label', { class: 'check' }, media, T('Auch Ton und Video erlauben (MP4, WebM, MOV, MP3, M4A, OGG, WAV)')),
    h('label', {}, T('Größte Ton- oder Videodatei (MB)'), mediaMax),
    h('p', { class: 'muted small' }, T('Aufnahmen werden nicht umgewandelt: Ob eine Datei läuft, hängt vom Browser ab. Größere Werte müssen auch ein vorgeschalteter Proxy und der Virenscanner zulassen.')),
    h('label', {}, T('Speicher je Konto (MB, 0 = unbegrenzt)'), storageMax),
    h('p', { class: 'muted small' }, T('Zählt Dateianhänge, Bilder und Sprachnachrichten in Kommentaren und Aufzeichnungen auf allen Boards, auch im Papierkorb. Kopien zählen für das Konto, dem die Kopie gehört. Wer schon darüber liegt, behält alles, kann aber nichts Neues hochladen.')),
    h('p', { class: 'muted small' }, T('Der Dateityp wird am Inhalt erkannt, jede Datei auf Schadsoftware geprüft und immer als Download ausgeliefert. Nicht mehr verwendete Dateien werden nach sieben Tagen entfernt.'))),
  h('fieldset', {}, h('legend', {}, T('Eigene Formen')),
    h('label', { class: 'check' }, ownShapes, T('Personen und Teams dürfen eigene Formen (SVG) hochladen')),
    h('p', { class: 'muted small' }, T('Persönliche Pakete sieht nur die Person selbst, Pakete eines Teams alle Mitglieder. Jede Datei wird wie bei den zentralen Formenpaketen bereinigt, je Person und Team gelten feste Grenzen. Beim Abschalten bleiben die Pakete gespeichert, und was schon auf Boards liegt, bleibt dort.'))),
  h('fieldset', {}, h('legend', {}, T('Bildsuche')),
    h('label', { class: 'check' }, imageSearch, T('Bildsuche bei Pixabay anbieten')),
    h('label', {}, T('Eigener API-Schlüssel'), imageKey, h('span', { class: 'field-hint' }, T('Den Schlüssel gibt es mit einem kostenlosen Konto auf pixabay.com/api/docs.'))),
    all.images.hasKey || all.images.lost ? h('label', { class: 'check' }, imageKeyClear, T('Gespeicherten Schlüssel entfernen')) : null,
    h('p', { class: 'muted small' }, T('Die Anfragen stellt der Server: Der Anbieter erfährt Suchwort, Sprache und die IP-Adresse des Servers, aber nichts über Person oder Board. Gewählte Bilder werden geprüft und als Kopie auf das Board gelegt. Treffer bleiben 24 Stunden zwischengespeichert, wie es der Anbieter verlangt. Für die Nutzung der Bilder gelten seine Bedingungen. Bitte die Datenschutzerklärung ergänzen (Vorlage unter „Rechtliches“).'))),
  h('fieldset', {}, h('legend', {}, T('Papierkorb')),
    h('label', {}, T('Gelöschte Boards und Elemente aufbewahren (Tage)'), trashDays),
    h('p', { class: 'muted small' }, T('Bis dahin können Besitzer gelöschte Boards wiederherstellen; danach werden sie endgültig entfernt.'))),
  h('fieldset', {}, h('legend', {}, T('Chat-Anbindung (Webhooks)')),
    h('label', { class: 'check' }, webhooks, T('Webhooks erlauben (Microsoft Teams, Slack, Matrix oder JSON)')),
    h('label', { class: 'check' }, webhookPrivate, T('Auch interne Adressen zulassen (Intranet, nicht localhost) und http ohne Verschlüsselung')),
    h('p', { class: 'muted small' }, T('Personen können Benachrichtigungen an einen eigenen Kanal schicken lassen, Team-Verwaltende neue Team-Boards und Retro-Zusammenfassungen. Der Server ruft dabei fremde Adressen auf; interne Netze sind gesperrt, solange die zweite Option aus ist. Die Weitergabe an den Chat-Dienst gehört in die Datenschutzerklärung.'))),
  h('fieldset', {}, h('legend', {}, T('Links und eingebettete Inhalte')),
    h('label', { class: 'check' }, linkPreviews, T('Vorschaukarten für eingefügte Webadressen (Titel, Beschreibung, Bild)')),
    h('p', { class: 'muted small' }, T('Der Server ruft dafür die eingefügte Adresse auf; die Seite sieht seine IP-Adresse, aber keine Angaben zu Person oder Board. Das geschieht bei jeder einzeln eingefügten Adresse: Links, die nur einmal gelten, sind danach verbraucht. Interne Netze sind immer gesperrt; eigene Netze mit öffentlichen Adressen sperrt BLOCKED_NETWORKS.')),
    h('label', { class: 'check' }, urlImports, T('Bilder und Dateien über eine Webadresse einfügen')),
    h('p', { class: 'muted small' }, T('Der Server lädt die Datei von der angegebenen Adresse. Dafür gelten derselbe Schutz und dieselben Sperren wie bei den Vorschaukarten, dazu die Grenzen für Dateianhänge und die Virenprüfung. Angaben zu Person oder Board gehen nicht hinaus.')),
    h('label', {}, T('Inhalte dieser Hosts dürfen auf Boards eingebettet werden (einer je Zeile, leer = keine)'), embedHosts),
    h('p', { class: 'muted small' }, T('Zum Beispiel video.example.org oder *.example.com für alle Unterdomains. Geladen wird erst nach einem Klick, dann verbindet sich der Browser direkt mit dem Anbieter. Trage nur Hosts ein, denen du vertraust. Offene Boards übernehmen Änderungen nach dem Neuladen. Bitte die Datenschutzerklärung ergänzen (Vorlage unter „Rechtliches“).'))),
  h('fieldset', {}, h('legend', {}, T('Boards in andere Seiten einbetten')),
    h('label', { class: 'check' }, boardEmbeds, T('Besitzer dürfen Boards zum Ansehen einbetten (ohne Konto)')),
    h('label', {}, T('Diese Seiten dürfen Boards einbetten (ein Host je Zeile, leer = keine)'), boardEmbedSites),
    h('p', { class: 'muted small' }, T('Zum Beispiel intranet.example.org oder *.example.com für alle Unterdomains, immer über https. Die Liste bestimmt, wo ein Browser die Einbettung in einem Rahmen zeigt. Wer ihre Adresse kennt, kann sie auch direkt öffnen. Einbettungen ruhen, solange Link-Freigaben abgeschaltet sind oder ein Kennwort verlangt wird. Bitte die Datenschutzerklärung ergänzen (Vorlage unter „Rechtliches“).'))),
  h('fieldset', {}, h('legend', {}, T('Boards auf Displays zeigen')),
    h('label', { class: 'check' }, boardDisplays, T('Besitzer dürfen Boards auf Displays ohne Anmeldung zeigen')),
    h('p', { class: 'muted small' }, T('Ein Gerät, etwa im Besprechungsraum, öffnet /display und zeigt einen Code. Wer ihn am Board eingibt, zeigt es dort für höchstens 24 Stunden an, nur zum Ansehen und ohne Kommentare, Namen, private und verborgene Inhalte. Schaltest du Link-Freigaben ab oder verlangst ein Kennwort für Links, werden alle Displays getrennt. Bitte die Datenschutzerklärung ergänzen (Vorlage unter „Rechtliches“).'))),
  h('fieldset', {}, h('legend', {}, T('Video- und Audiokonferenz')),
    h('label', { class: 'check' }, conference, T('Besitzer dürfen zu einem Board eine Konferenz hinterlegen')),
    h('label', {}, T('Eigener Konferenzserver für neue Räume (leer = nur hinterlegte Adressen)'), conferenceServer),
    h('p', { class: 'muted small' }, T('Zum Beispiel eine eigene Jitsi-Instanz: Boards erzeugen dort einen Raum mit zufälligem Namen. Die Konferenz öffnet sich immer in einem neuen Tab. vibeboard lädt nichts von dort und übergibt keine Namen. Bitte die Datenschutzerklärung ergänzen (Vorlage unter „Rechtliches“).'))),
  err.el,
  h('div', { class: 'form-actions start' }, h('button', { type: 'submit', class: 'btn primary' }, T('Speichern'))));
  const domains = await teamDomainsSection(), cleanup = await cleanupSection(all), restore = keepEdits();
  if (show(T('Zusammenarbeit'), form, cleanup, h('h2', {}, T('Teams nach E-Mail-Domain')), domains)) restore();
}

/* ---------------- Anbindungen ---------------- */

// saved: Kennung des gerade gespeicherten Formulars. Was in den anderen steht, bleibt.
async function integrations(saved) {
  const show = page('integrations');
  const { connections, links } = await api('/api/admin/trackers');
  const apiSection = await adminApiSection(integrations);
  const list = h('div', { class: 'form' });
  const test = async (c, out) => {
    out.textContent = T('Wird geprüft …');
    try {
      const r = await api(`/api/admin/trackers/${c.id}/test`, { method: 'POST' });
      out.textContent = r.ok ? T('✓ Verbindung funktioniert') : `✗ ${r.error}`;
    } catch (e) {
      out.textContent = e.message;
    }
  };
  const replaceToken = (c) => {
    const secret = h('input', { type: 'password', required: true, autocomplete: 'new-password' }), failed = errorBox();
    const m = modal(T('Token ersetzen'), h('form', { class: 'form', id: 'tracker-token', onsubmit: async (e) => {
      e.preventDefault();
      failed.hide();
      try {
        await api(`/api/admin/trackers/${c.id}/token`, { method: 'PUT', body: { secret: secret.value } });
        m.close();
        toast(T('Token ersetzt'));
        integrations();
      } catch (ex) {
        failed.show(ex.message);
      }
    } },
    h('p', {}, T`Neues Token für „${c.name}“ (${c.baseUrl}). Adresse und Benutzer bleiben, verbundene Boards auch.`),
    h('label', {}, T('API-Token oder persönliches Zugriffstoken'), secret), failed.el,
    h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Speichern')))));
  };
  for (const c of connections) {
    const out = h('span', { class: 'small', role: 'status' });
    list.append(h('div', { class: 'row wrap' }, h('b', {}, c.name), h('span', { class: 'muted small' }, `${c.kind === 'azure' ? 'Azure DevOps' : 'Jira'} · ${c.baseUrl}`), c.lost ? h('span', { class: 'small warn-text' }, T('Token nicht mehr lesbar: bitte neu eintragen')) : null, h('span', { class: 'spacer' }), out,
      h('button', { class: 'btn small', onclick: () => test(c, out) }, T('Testen')),
      h('button', { class: 'btn small', 'data-tracker-token': c.id, onclick: () => replaceToken(c) }, T('Token ersetzen …')),
      h('button', { class: 'btn small danger', onclick: async () => {
        if (!(await confirmDialog(T('Verbindung löschen'), T`„${c.name}“ wird gelöscht. Boards verlieren ihre Verbindung, die Karten bleiben.`, T('Löschen'), true))) return;
        await api('/api/admin/trackers/' + c.id, { method: 'DELETE' }).catch((e) => toast(e.message));
        integrations();
      } }, T('Löschen'))));
  }
  const cloudSection = await cloudServersSection(), ai = aiSection(await api('/api/admin/settings'), () => integrations('ai-form'));
  const linkAct = async (l, method, path = '') => {
    await api(`/api/admin/tracker-links/${encodeURIComponent(l.boardId)}${path}`, { method }).catch((e) => toast(e.message));
    integrations();
  };
  const linked = links.map((l) => h('div', { class: 'row wrap' },
    h('div', {}, h('b', {}, l.board), l.approved ? null : h('span', { class: 'pill' }, T('ruht')),
      h('div', { class: 'muted small' }, [l.connection, l.project, l.by].filter(Boolean).join(' · ')), h('code', { class: 'small' }, l.query)),
    h('span', { class: 'spacer' }),
    l.approved ? null : h('button', { class: 'btn small', onclick: () => linkAct(l, 'POST', '/approve') }, T('Freigeben')),
    h('button', { class: 'btn small danger', onclick: () => linkAct(l, 'DELETE') }, T('Verbindung lösen'))));
  const err = errorBox();
  const kind = h('select', {}, h('option', { value: 'jira' }, 'Jira'), h('option', { value: 'azure' }, 'Azure DevOps'));
  const name = h('input', { type: 'text', required: true, maxlength: 80 });
  const baseUrl = h('input', { type: 'url', required: true, placeholder: 'https://firma.atlassian.net' });
  const username = h('input', { type: 'text', autocomplete: 'off' });
  const secret = h('input', { type: 'password', required: true, autocomplete: 'new-password' });
  const form = h('form', { class: 'form admin-form', id: 'tracker-form', onsubmit: async (e) => {
    e.preventDefault();
    err.hide();
    try {
      await api('/api/admin/trackers', { method: 'POST', body: { kind: kind.value, name: name.value, baseUrl: baseUrl.value, username: username.value, secret: secret.value } });
      toast(T('Verbindung gespeichert'));
      integrations('tracker-form');
    } catch (ex) {
      err.show(ex.message);
    }
  } },
  h('fieldset', {}, h('legend', {}, T('Neue Verbindung')),
    h('div', { class: 'form-row' }, h('label', {}, T('Dienst'), kind), h('label', {}, T('Name'), name)),
    h('label', {}, T('Adresse'), baseUrl, h('span', { class: 'field-hint' }, T('Jira: Adresse der Instanz. Azure DevOps: https://dev.azure.com/organisation'))),
    h('div', { class: 'form-row' }, h('label', {}, T('Benutzer (Jira Cloud: E-Mail-Adresse, sonst leer)'), username), h('label', {}, T('API-Token oder persönliches Zugriffstoken'), secret)),
    h('p', { class: 'muted small' }, T('Welche Tickets auf ein Board kommen, legst nur du fest. Alle, die ein verbundenes Board bearbeiten dürfen, können diese Tickets lesen und ändern. Gib dem Token daher nur Zugriff auf die nötigen Projekte.')),
    err.el,
    h('div', { class: 'form-actions start' }, h('button', { type: 'submit', class: 'btn primary' }, T('Speichern')))));
  const restore = keepEdits(saved);
  if (show(T('Anbindungen'), h('h2', {}, T('Jira und Azure DevOps')), connections.length ? list : h('p', { class: 'muted' }, T('Noch keine Verbindung eingerichtet.')),
    ...(links.length ? [h('h3', {}, T('Verknüpfte Boards')), h('p', { class: 'muted small' }, T('Ruhende Verknüpfungen stammen nicht von der Administration. Sie gleichen erst nach der Freigabe wieder ab.')), h('div', { class: 'form' }, linked)] : []), form, ...cloudSection, ...ai, ...apiSection)) restore();
}

// Nextcloud und WebDAV: Server eintragen und die Funktion einschalten. Zugangsdaten gibt hier niemand ein, jede Person verbindet ihr eigenes Konto.
async function cloudServersSection() {
  const [{ key, servers }, all] = await Promise.all([api('/api/admin/cloud-servers'), api('/api/admin/settings')]);
  const on = all.collab.cloudFiles;
  const toggle = h('input', { type: 'checkbox', id: 'cloud-files-on', checked: on, disabled: key !== 'ready' && !on, onchange: async () => {
    const want = toggle.checked;
    if (!want && !(await confirmDialog(T('Dateien aus Nextcloud und WebDAV abschalten'), T('Die gespeicherten Zugangsdaten aller Personen werden gelöscht. Nach dem Einschalten müssen sie ihr Konto neu verbinden. Dateien auf Boards bleiben. App-Kennwörter aus der Anmeldung im Browser widerruft der Server danach, soweit die Nextcloud antwortet.'), T('Abschalten'), true))) return void (toggle.checked = true);
    try {
      await api('/api/admin/settings', { method: 'PUT', body: { collab: { cloudFiles: want } } });
      toast(T('Einstellungen gespeichert'));
    } catch (e) {
      toast(e.message, 6000);
    }
    integrations();
  } });
  const rows = servers.map((s) => {
    const out = h('span', { class: 'small', role: 'status' });
    return h('div', { class: 'row wrap' }, h('b', {}, s.name), h('span', { class: 'muted small' }, [s.kind === 'nextcloud' ? 'Nextcloud' : 'WebDAV', s.baseUrl, s.internal ? T('internes Netz') : '', s.accounts === 1 ? T('1 verbundenes Konto') : T`${s.accounts} verbundene Konten`].filter(Boolean).join(' · ')), h('span', { class: 'spacer' }), out,
      h('button', { type: 'button', class: 'btn small', onclick: async () => {
        out.textContent = T('Wird geprüft …');
        const r = await api(`/api/admin/cloud-servers/${s.id}/test`, { method: 'POST' }).catch((e) => ({ error: e.message }));
        out.textContent = r.ok ? T('✓ Verbindung funktioniert') : `✗ ${r.error}`;
      } }, T('Testen')),
      h('button', { type: 'button', class: 'btn small danger', onclick: async () => {
        if (!(await confirmDialog(T('Server entfernen'), T`„${s.name}“ wird entfernt. Die Zugangsdaten aller Personen für diesen Server werden gelöscht. Dateien auf Boards bleiben. App-Kennwörter aus der Anmeldung im Browser widerruft der Server danach, soweit die Nextcloud antwortet.`, T('Entfernen'), true))) return;
        await api('/api/admin/cloud-servers/' + s.id, { method: 'DELETE' }).catch((e) => toast(e.message));
        integrations();
      } }, T('Entfernen')));
  });
  const err = errorBox();
  const kind = h('select', {}, h('option', { value: 'nextcloud' }, 'Nextcloud'), h('option', { value: 'webdav' }, 'WebDAV'));
  const name = h('input', { type: 'text', required: true, maxlength: 80 });
  const baseUrl = h('input', { type: 'url', required: true, maxlength: 1000, placeholder: 'https://cloud.example.org' });
  const internal = h('input', { type: 'checkbox' });
  const form = h('form', { class: 'form admin-form', id: 'cloud-server-form', onsubmit: async (e) => {
    e.preventDefault();
    err.hide();
    try {
      await api('/api/admin/cloud-servers', { method: 'POST', body: { kind: kind.value, name: name.value, baseUrl: baseUrl.value, internal: internal.checked } });
      toast(T('Server eingetragen'));
      integrations('cloud-server-form');
    } catch (ex) {
      err.show(ex.message);
    }
  } },
  h('fieldset', {}, h('legend', {}, T('Neuer Server')),
    h('div', { class: 'form-row' }, h('label', {}, T('Dienst'), kind), h('label', {}, T('Name'), name)),
    h('label', {}, T('Adresse'), baseUrl, h('span', { class: 'field-hint' }, T('Nextcloud: Adresse der Startseite. WebDAV: Adresse des Ordners, der als oberster gelten soll. Sie lässt sich später nicht ändern.'))),
    h('label', { class: 'check' }, internal, T('Der Server steht im internen Netz (erlaubt private Adressen und http ohne Verschlüsselung)')),
    err.el,
    h('div', { class: 'form-actions start' }, h('button', { type: 'submit', class: 'btn primary' }, T('Eintragen')))));
  return [h('h2', {}, T('Dateien aus Nextcloud und WebDAV')),
    h('div', { class: 'form' }, h('label', { class: 'check' }, toggle, T('Personen dürfen Dateien aus den eingetragenen Servern auf Boards legen')),
      key === 'ready' ? null : h('p', { class: 'small', id: 'cloud-key-hint' }, key === 'short' ? T('CREDENTIALS_KEY ist zu kurz: Nötig sind mindestens 32 Zeichen.') : T('Dafür braucht der Server einen Schlüssel, mit dem er Zugangsdaten verschlüsselt: CREDENTIALS_KEY mit mindestens 32 zufälligen Zeichen setzen und neu starten.')),
      h('p', { class: 'muted small' }, T('Jede Person verbindet ihr eigenes Konto und sieht nur die eigenen Dateien. Der Server liest nur und legt Kopien auf das Board, mit denselben Grenzen und derselben Virenprüfung wie beim Hochladen. Gäste können die Funktion nicht nutzen. Bitte die Datenschutzerklärung ergänzen (Vorlage unter „Rechtliches“).')),
      servers.length ? rows : h('p', { class: 'muted' }, T('Noch kein Server eingetragen.'))), form];
}

/* ---------------- Design und zentrale Vorlagen ---------------- */

async function brand() {
  const show = page('brand');
  const all = await api('/api/admin/settings');
  const d = all.design;
  const err = errorBox();
  const own = brandingFields(all.branding, (m) => err.show(m));
  const accent = h('input', { type: 'text', value: d.accent, placeholder: '#4262ff', spellcheck: 'false', maxlength: 7 });
  const picker = h('input', { type: 'color', value: d.accent || '#4262ff', 'aria-label': T('Akzentfarbe wählen'), oninput: (e) => (accent.value = e.target.value) });
  const palette = h('textarea', { rows: 2, spellcheck: 'false', placeholder: '#1a1a1a #4262ff #12b886' }, d.palette);
  const sticky = h('textarea', { rows: 2, spellcheck: 'false', placeholder: '#fff9b1 #a6ccf5 #93d275' }, d.stickyColors);
  const hideBuiltin = h('input', { type: 'checkbox', checked: d.hideBuiltin });
  const packsOff = String(d.shapePacksOff || '').split(/\s+/);
  const packBoxes = SHAPE_PACKS.filter((p) => p.id !== 'basic').map((p) => {
    const box = h('input', { type: 'checkbox', checked: !packsOff.includes(p.id) });
    box.dataset.pack = p.id;
    return box;
  });
  const form = h('form', { class: 'form admin-form', onsubmit: async (e) => {
    e.preventDefault();
    err.hide();
    try {
      await saveSettings(all, { branding: own.values(), design: { accent: accent.value, palette: palette.value, stickyColors: sticky.value, hideBuiltin: hideBuiltin.checked, shapePacksOff: packBoxes.filter((b) => !b.checked).map((b) => b.dataset.pack).join(' ') } });
      toast(T('Einstellungen gespeichert'));
      location.reload();
    } catch (ex) {
      err.show(ex.message);
    }
  } },
  own.node,
  h('fieldset', {}, h('legend', {}, T('Designvorgaben')),
    h('label', {}, T('Akzentfarbe'), h('div', { class: 'row' }, picker, accent), h('span', { class: 'field-hint' }, T('Schrift auf Akzentfarbe und Links passen sich an, damit der Kontrast stimmt. Leer = Standard.'))),
    h('label', {}, T('Farben für Formen und Text'), palette, h('span', { class: 'field-hint' }, T('Hexwerte, getrennt durch Leerzeichen. Nur diese Farben stehen dann zur Auswahl. Leer = Standard.'))),
    h('label', {}, T('Farben für Notizen'), sticky),
    h('p', { class: 'muted small' }, T('Die Vorgaben gelten für neue Inhalte. Bestehende Elemente behalten ihre Farbe.'))),
  h('fieldset', {}, h('legend', {}, T('Vorlagen')),
    h('label', { class: 'check' }, hideBuiltin, T('Nur zentrale und eigene Vorlagen anbieten (mitgelieferte ausblenden)')),
    h('p', { class: 'muted small' }, T('Zentrale Vorlagen legst du im Board an: Exportieren & Importieren → Board als Vorlage speichern → Sichtbar für alle. Sie erscheinen bei allen unter „Unsere Vorlagen“.'))),
  h('fieldset', {}, h('legend', {}, T('Formenpakete')),
    packBoxes.map((box) => h('label', { class: 'check' }, box, SHAPE_PACKS.find((p) => p.id === box.dataset.pack).name)),
    h('p', { class: 'muted small' }, T('Abgewählte Pakete erscheinen niemandem mehr in der Formenauswahl. Vorhandene Elemente bleiben unverändert, die Grundformen stehen immer zur Verfügung.'))),
  err.el,
  h('div', { class: 'form-actions start' }, h('button', { type: 'submit', class: 'btn primary' }, T('Speichern'))));
  const { templates } = await api('/api/templates');
  const org = templates.filter((t) => t.scope === 'org');
  const packs = await customPacksSection();
  show(T('Design & Vorlagen'), form, h('h2', {}, T('Eigene Formenpakete')), packs, h('h2', {}, T('Zentrale Vorlagen')),
    org.length ? h('table', { class: 'admin-table' }, h('tbody', {}, org.map((t) => h('tr', {}, h('td', {}, `${t.icon} ${t.name}`), h('td', { class: 'muted' }, t.description), h('td', { class: 'actions' },
      h('button', { class: 'btn small danger', onclick: async (e) => {
        const row = e.currentTarget.closest('tr');
        if (!(await confirmDialog(T('Vorlage löschen'), T`Die Vorlage „${t.name}“ wird gelöscht. Boards, die daraus entstanden sind, bleiben erhalten.`, T('Löschen'), true))) return;
        // Nur die Zeile: Darüber steht vielleicht Ungespeichertes
        await api('/api/templates/' + t.id, { method: 'DELETE' }).then(() => row.remove(), (ex) => toast(ex.message));
      } }, T('Löschen'))))))) : h('p', { class: 'muted' }, T('Noch keine zentralen Vorlagen.')));
}

/* ---------------- Mailserver ---------------- */

async function mail() {
  const show = page('mail');
  const all = await api('/api/admin/settings'), s = all.smtp;
  const err = errorBox();
  const host = h('input', { type: 'text', value: s.host, placeholder: 'smtp.example.de' });
  const port = h('input', { type: 'number', value: s.port, min: 1, max: 65535 });
  const security = h('select', {},
    h('option', { value: 'starttls', selected: s.security === 'starttls' }, T('STARTTLS (meist Port 587)')),
    h('option', { value: 'tls', selected: s.security === 'tls' }, T('SSL/TLS (meist Port 465)')),
    h('option', { value: 'none', selected: s.security === 'none' }, T('Keine Verschlüsselung (nur im lokalen Netz!)')));
  security.addEventListener('change', () => {
    const def = { starttls: 587, tls: 465, none: 25 }[security.value];
    if ([25, 465, 587].includes(Number(port.value))) port.value = def;
  });
  const user = h('input', { type: 'text', value: s.user, autocomplete: 'off' });
  const pass = h('input', { type: 'password', autocomplete: 'new-password', placeholder: s.lost ? secretHint(s) : s.hasPassword ? T('•••••••• (gespeichert – leer lassen zum Beibehalten)') : '' });
  const clearPw = h('input', { type: 'checkbox' });
  const from = h('input', { type: 'text', value: s.from, placeholder: 'vibeboard <noreply@example.de>' });
  const verify = h('input', { type: 'checkbox', checked: s.rejectUnauthorized !== false });
  const testTo = h('input', { type: 'email', value: me.email || '', placeholder: 'empfaenger@example.de' });
  for (const type of ['input', 'change']) testTo.addEventListener(type, (e) => e.stopPropagation()); // wird nicht gespeichert
  const values = () => ({ host: host.value, port: Number(port.value), security: security.value, user: user.value, pass: pass.value, from: from.value, rejectUnauthorized: verify.checked, clearPassword: clearPw.checked });
  const testResult = h('div', { class: 'test-result hidden' });
  const form = h('form', { class: 'form admin-form', onsubmit: async (e) => {
    e.preventDefault();
    err.hide();
    try {
      await saveSettings(all, { smtp: values() });
      toast(T('Mailserver gespeichert'));
      await mail().catch((ex) => toast(ex.message)); // gespeichert ist schon
    } catch (ex) {
      err.show(ex.message);
    }
  } },
  h('p', { class: 'muted' }, T('Der Mailserver wird für die E-Mail-Bestätigung bei der Registrierung, „Kennwort vergessen“, Einladungen und Sicherheitshinweise verwendet. Ohne Mailserver ist keine Registrierung möglich.')),
  h('fieldset', {}, h('legend', {}, T('Server')),
    h('div', { class: 'form-row wide-first' }, h('label', {}, T('SMTP-Server'), host), h('label', {}, T('Port'), port)),
    h('label', {}, T('Verschlüsselung'), security),
    h('label', { class: 'check' }, verify, T('TLS-Zertifikat prüfen (nur bei selbstsignierten Zertifikaten abschalten)'))),
  h('fieldset', {}, h('legend', {}, T('Anmeldung')),
    h('label', {}, T('Benutzername'), user, h('span', { class: 'field-hint' }, T('Leer lassen, wenn der Server keine Anmeldung verlangt.'))),
    h('label', {}, T('Kennwort'), pass),
    s.hasPassword || s.lost ? h('label', { class: 'check' }, clearPw, T('Gespeichertes Kennwort entfernen')) : null),
  h('fieldset', {}, h('legend', {}, T('Absender')),
    h('label', {}, T('Absenderadresse'), from, h('span', { class: 'field-hint' }, T('Muss vom Mailserver akzeptiert werden, oft identisch mit dem Benutzernamen.')))),
  err.el,
  h('div', { class: 'form-actions start' }, h('button', { type: 'submit', class: 'btn primary' }, T('Speichern'))),
  h('fieldset', {}, h('legend', {}, T('Verbindung testen')),
    h('p', { class: 'muted small' }, T('Verschickt eine Testnachricht mit den Werten aus dem Formular – auch ohne vorher zu speichern.')),
    h('div', { class: 'copy-row' }, testTo, h('button', { type: 'button', class: 'btn', onclick: async () => {
      testResult.className = 'test-result';
      testResult.textContent = T('Sende …');
      try {
        await api('/api/admin/test-mail', { method: 'POST', body: { to: testTo.value, smtp: values() } });
        testResult.className = 'test-result ok';
        testResult.textContent = T`✅ Testnachricht an ${testTo.value} wurde vom Server angenommen.`;
      } catch (ex) {
        testResult.className = 'test-result fail';
        testResult.textContent = '❌ ' + ex.message;
      }
    } }, T('Testmail senden'))),
    h('div', { role: 'status' }, testResult)));
  show(T('Mailserver'), form);
}

/* ---------------- Rechtliches: Impressum & Datenschutz ---------------- */

async function legal() {
  const show = page('legal');
  const all = await api('/api/admin/settings'), l = all.legal;
  const docs = {
    imprint: { label: T('Impressum'), path: '/impressum', template: IMPRINT_TEMPLATE },
    privacy: { label: T('Datenschutzerklärung'), path: '/datenschutz', template: PRIVACY_TEMPLATE },
  };
  let current = (location.hash.split('/')[1] === 'privacy') ? 'privacy' : 'imprint';
  const texts = { imprint: l.imprint || '', privacy: l.privacy || '' };
  const err = errorBox();
  const tabs = h('div', { class: 'seg' });
  const editor = h('textarea', { class: 'legal-editor', rows: 24, spellcheck: true, 'aria-label': T('Text') });
  const preview = h('article', { class: 'legal-text legal-preview' });
  const status = h('div', { class: 'muted small' });
  const updated = (k) => l[k + 'UpdatedAt'] ? T('zuletzt geändert am ') + new Date(l[k + 'UpdatedAt']).toLocaleString(LOCALE) : T('noch nicht veröffentlicht');

  const renderPreview = () => {
    preview.innerHTML = '';
    preview.append(h('h1', {}, docs[current].label));
    if (editor.value.trim()) preview.append(renderMarkdown(editor.value));
    else preview.append(h('p', { class: 'muted' }, T('Kein Text – die Seite wird nicht verlinkt.')));
  };
  const select = (k) => {
    texts[current] = editor.value;
    current = k;
    editor.value = texts[k];
    tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.k === k));
    status.innerHTML = '';
    status.append(T`Öffentlich unter `, h('a', { href: docs[k].path, target: '_blank', rel: 'noopener' }, location.origin + docs[k].path), ` · ${updated(k)}`);
    renderPreview();
  };
  for (const [k, d] of Object.entries(docs)) tabs.append(h('button', { type: 'button', class: 'btn small', 'data-k': k, onclick: () => select(k) }, d.label));
  let t;
  editor.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(renderPreview, 150);
  });

  const form = h('form', { class: 'form legal-form', onsubmit: async (e) => {
    e.preventDefault();
    err.hide();
    texts[current] = editor.value;
    try {
      const r = await saveSettings(all, { legal: { imprint: texts.imprint, privacy: texts.privacy } });
      Object.assign(l, r.legal);
      toast(T('Gespeichert und veröffentlicht'));
      select(current);
    } catch (ex) {
      err.show(ex.message);
    }
  } },
  h('div', { class: 'notice' }, h('b', {}, T('Hinweis: ')), T('Die Vorlagen sind Formulierungshilfen, die auf die tatsächliche Datenverarbeitung von vibeboard zugeschnitten sind. Sie ersetzen keine Rechtsberatung. Ersetze alle Angaben in [eckigen Klammern], entferne nicht zutreffende Abschnitte und lass die Texte im Zweifel prüfen.')),
  h('div', { class: 'admin-toolbar' }, tabs, h('span', { class: 'spacer' }),
    h('button', { type: 'button', class: 'btn small', onclick: async () => {
      if (editor.value.trim() && !(await confirmDialog(T('Vorlage einfügen'), T('Der aktuelle Text wird durch die Vorlage ersetzt.'), T('Ersetzen'), true))) return;
      editor.value = docs[current].template;
      edited.add(form);
      renderPreview();
    } }, T('Vorlage einfügen'))),
  status,
  h('div', { class: 'legal-split' },
    h('div', { class: 'legal-col' }, editor,
      h('details', { class: 'md-help' }, h('summary', {}, T('Formatierung')),
        h('pre', {}, T('# Überschrift\n\nAbsatz – Zeilenumbrüche bleiben erhalten.\n\n- Aufzählung\n- noch ein Punkt\n\n**fett**  *kursiv*\n[Linktext](https://example.de)\nE-Mail-Adressen und https://…-Links werden automatisch verlinkt.\n\n---  (Trennlinie)')))),
    h('div', { class: 'legal-col' }, h('div', { class: 'label' }, T('Vorschau')), preview)),
  err.el,
  h('div', { class: 'form-actions start' }, h('button', { type: 'submit', class: 'btn primary' }, T('Speichern & veröffentlichen')),
    h('span', { class: 'muted small' }, T('Leere Texte werden nicht veröffentlicht; die Links verschwinden dann automatisch.'))));
  show(T('Impressum & Datenschutz'), form);
  // Gespeicherten Text zuerst in den Editor laden – select() übernimmt sonst den leeren Editor als Text
  editor.value = texts[current] || '';
  select(current);
}

/* ---------------- Sicherheitsprotokoll ---------------- */

// Auswahl mehrerer Ereignisse: aufklappbare Liste mit Suchfeld. Nichts gewählt heißt alle.
function eventPicker(onChange) {
  const picked = new Set(), label = h('span'), box = h('div', { class: 'audit-events-list', role: 'group', 'aria-label': T('Ereignisse') });
  const find = h('input', { type: 'search', placeholder: T('Ereignis suchen …'), 'aria-label': T('Ereignis suchen …') });
  const clear = h('button', { type: 'button', class: 'btn small' }, T('Auswahl aufheben'));
  const tell = () => {
    label.textContent = !picked.size ? T('Alle Ereignisse') : picked.size === 1 ? T('1 Ereignis') : T`${picked.size} Ereignisse`;
    clear.disabled = !picked.size;
  };
  const el = h('details', { class: 'audit-events', id: 'audit-events' }, h('summary', { class: 'btn' }, label), h('div', { class: 'audit-events-pop' }, find, box, clear));
  const changed = () => {
    tell();
    onChange();
  };
  find.addEventListener('input', () => {
    const q = find.value.trim().toLowerCase();
    for (const row of box.children) row.hidden = !row.textContent.toLowerCase().includes(q);
  });
  clear.addEventListener('click', () => {
    picked.clear();
    for (const x of box.querySelectorAll('input')) x.checked = false;
    changed();
    find.focus();
  });
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !el.open) return;
    el.open = false;
    el.querySelector('summary').focus();
  });
  el.addEventListener('focusout', (e) => e.relatedTarget && !el.contains(e.relatedTarget) && (el.open = false));
  tell();
  const fill = (events) => box.append(...Object.entries(events).map(([key, text]) => [key, T(text)]).sort((a, b) => a[1].localeCompare(b[1], LOCALE)).map(([key, text]) =>
    h('label', { class: 'check' }, h('input', { type: 'checkbox', value: key, onchange: (e) => {
      if (e.target.checked) picked.add(key);
      else picked.delete(key);
      changed();
    } }), text)));
  return { el, picked, fill };
}

async function audit() {
  const show = page('audit');
  const preset = decodeURIComponent(location.hash.split('/')[1] || '');
  const search = h('input', { type: 'search', placeholder: T('Benutzer oder IP …'), 'aria-label': T('Suchen'), class: 'admin-search', value: preset });
  const events = eventPicker(() => reload());
  const from = h('input', { type: 'date', class: 'admin-filter', id: 'audit-from', onchange: () => reload() }), to = h('input', { type: 'date', class: 'admin-filter', id: 'audit-to', onchange: () => reload() });
  const file = h('button', { type: 'button', class: 'btn', id: 'audit-csv' }, T('Als CSV herunterladen'));
  const table = h('div', { class: 'table-wrap' });
  const more = h('button', { class: 'btn small hidden' }, T('Ältere laden'));
  let entries = [];
  let labelsLoaded = false, round = 0;
  const reload = () => load().catch((e) => toast(e.message));

  // Tage gelten in der Zeitzone des Browsers, „bis“ einschließlich
  const day = (value, plus) => {
    const [y, m, d] = value.split('-').map(Number);
    return new Date(y, m - 1, d + plus).toISOString();
  };
  function query() {
    if (from.value && to.value && from.value > to.value) throw new Error(T('Der Zeitraum endet vor seinem Beginn.'));
    const p = new URLSearchParams();
    if (search.value.trim()) p.set('q', search.value.trim());
    for (const e of events.picked) p.append('event', e);
    if (from.value) p.set('from', day(from.value, 0));
    if (to.value) p.set('to', day(to.value, 1));
    return p;
  }

  async function load(append = false) {
    const p = query();
    p.set('limit', 200);
    if (append && entries.length) p.set('before', entries[entries.length - 1].id);
    const mine = ++round;
    const r = await api('/api/admin/audit?' + p);
    if (mine !== round) return; // Inzwischen läuft eine neuere Suche
    if (!labelsLoaded) {
      labelsLoaded = true;
      events.fill(r.events);
    }
    entries = append ? entries.concat(r.entries) : r.entries;
    more.classList.toggle('hidden', r.entries.length < 200);
    table.innerHTML = '';
    table.append(h('table', { class: 'admin-table' },
      h('thead', {}, h('tr', {}, [T('Zeit'), T('Ereignis'), T('Benutzer'), T('Durch'), T('IP-Adresse'), T('Details')].map((t) => h('th', {}, t)))),
      h('tbody', {}, entries.map((e) => h('tr', { class: /failed/.test(e.event) ? 'row-warn' : '' },
        h('td', { title: fmtDate(e.at) }, new Date(e.at).toLocaleString(LOCALE)),
        h('td', {}, T(e.label)),
        h('td', {}, e.user_name || (e.details && e.details.login) || h('span', { class: 'muted' }, '–')),
        h('td', {}, e.actor_name || ''),
        h('td', { title: e.user_agent || '' }, e.ip || ''),
        h('td', { class: 'muted small' }, e.details ? Object.entries(e.details).filter(([k]) => k !== 'login').map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`).join(' · ') : ''))))));
    if (!entries.length) table.append(h('p', { class: 'muted pad' }, T('Keine Einträge.')));
  }
  let t;
  search.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(reload, 300);
  });
  more.addEventListener('click', () => load(true).catch((e) => toast(e.message)));
  file.addEventListener('click', async () => {
    file.disabled = true;
    try {
      const r = await patientFetch('/api/admin/audit.csv?' + query(), { credentials: 'same-origin', headers: { 'X-Vibeboard': '1' } });
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || T('Die Datei ließ sich nicht abrufen.'));
      // Bricht der Abruf ab, scheitert blob(): Eine halbe Datei wird nie gespeichert
      const data = await r.blob().catch(() => {
        throw new Error(T('Die Datei ließ sich nicht abrufen.'));
      });
      (await import('./exporter.js')).download(`audit-${new Date().toLocaleDateString('sv')}.csv`, data);
    } catch (e) {
      toast(e.message, 6000);
    } finally {
      file.disabled = false;
    }
  });
  if (!show(T('Sicherheitsprotokoll'),
    h('p', { class: 'muted' }, T('Anmeldungen, Kontoänderungen und Administrationsaktionen der letzten 12 Monate.')),
    h('div', { class: 'admin-toolbar wrap' }, search, events.el, h('label', { class: 'admin-range' }, T('Von'), from), h('label', { class: 'admin-range' }, T('Bis'), to), file), table, more)) return;
  await load();
}

/* ---------------- Start ---------------- */

(async () => {
  try {
    me = (await api('/api/auth/me')).user;
    schemeFrom(me);
    setPerson({ id: me.id, guest: false });
  } catch {
    location.href = '/login?next=' + afterLogin();
    return;
  }
  // Diese Seite fragt von selbst nichts ab: So erfährt sie von einer Leerlaufzeit, die jemand anderes gerade einschaltet
  // Auch wer gerade speichert, verliert die Eingabe nicht: sessionOver verdeckt die Seite, statt sie zu verlassen
  onAuthLost(() => {
    sessionOver();
    return true;
  });
  setInterval(() => api('/api/auth/idle', { quiet: true }).catch((e) => e.status === 401 && sessionOver()), 60000);
  const btn = document.getElementById('admin-user');
  btn.textContent = initials(me.displayName);
  btn.style.background = me.color;
  btn.style.color = readableOn(me.color);
  btn.onclick = () => menu(btn, accountMenuItems(me, (u) => (me = u)), { placement: 'bottom' });
  window.addEventListener('hashchange', moved);
  route();
  legalFooter().then((f) => nav.append(f));
})();
