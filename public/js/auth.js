// Anmelden (inkl. Zwei-Faktor), Registrieren, E-Mail bestätigen, Kennwort vergessen / zurücksetzen
import { T } from './i18n.js';
import { h, append, api, applyBrand, logout } from './util.js';
import { passwordMeter } from './pwmeter.js';
import { legalFooter } from './footer.js';

const box = document.getElementById('auth');
const params = new URLSearchParams(location.search);
const mode = location.pathname.slice(1) || 'login';
let config = { siteName: 'vibeboard', registration: 'open', registrationReason: '', passwordMinLength: 12, mailEnabled: false, needsSetup: false, auth: { local: 'all', ldap: false, sso: [], auto: '' } };


// Kennungen aus Links gleich aus der Adresse nehmen, damit sie nicht in Verlauf und Referrer stehen bleiben. Die einer Einladung steht hinter #
// (in Mails bis 4.55.3 noch in der Query) und übersteht im Zustand dieses Eintrags auch das Neuladen.
const linkToken = params.get('token') || '';
const inviteToken = /^#invite=([\w-]+)$/.exec(location.hash)?.[1] || params.get('invite') || history.state?.invite || '';
// Nach externer Anmeldung fehlt noch der zweite Faktor; das Ticket dafür liegt in einem Cookie
const mfaOpen = params.has('mfa');
for (const k of ['token', 'invite', 'mfa']) params.delete(k);
// Das Ziel nach der Anmeldung kennt der Server nur ohne den Teil hinter #; der Browser hat ihn bis hierher mitgenommen. Nur für Seiten, auf denen
// er eine Ansicht nennt: Bei Einladungen und Vorlagenlinks steht dort die geheime Kennung.
const target = params.get('next') || '';
if (location.hash.length > 1 && !location.hash.startsWith('#invite=') && !target.includes('#') && /^\/($|\?|admin$|board\/)/.test(target)) params.set('next', target + location.hash);
history.replaceState(inviteToken ? { invite: inviteToken } : null, '', location.pathname + (params.size ? '?' + params : ''));
// Derselbe Tab, eine andere Einladung: Das ändert nur den Teil hinter # und lädt die Seite nicht neu
window.addEventListener('hashchange', () => location.hash.startsWith('#invite=') && location.reload());
// Wechsel zwischen Anmelden und Registrieren: Ziel und Einladung gehen mit
const carried = () => location.search + (inviteToken ? '#invite=' + inviteToken : '');

// Nur relative Ziele innerhalb der Anwendung zulassen
function nextUrl() {
  try {
    const u = new URL(params.get('next') || '/', location.origin);
    // Ein Pfad mit „//“ am Anfang (z. B. aus /.//host) wäre als Ziel eine fremde Adresse
    return u.origin === location.origin && !u.pathname.startsWith('//') ? u.pathname + u.search + u.hash : '/';
  } catch {
    return '/';
  }
}

const logo = () => h('div', { class: 'auth-brand', html: `<svg viewBox="0 0 32 32" width="40" height="40"><rect x="2" y="2" width="28" height="28" rx="7" fill="#4262ff"/><rect x="8" y="8" width="9" height="9" rx="1.5" fill="#fff9b1"/><rect x="15" y="15" width="9" height="9" rx="1.5" fill="#ffcee0"/></svg><span></span>` });

function field(label, attrs, hint) {
  const input = h('input', attrs);
  return { input, el: h('label', {}, label, input, hint ? h('span', { class: 'field-hint' }, hint) : null) };
}

function shell(title, subtitle, ...content) {
  box.innerHTML = '';
  const brand = logo();
  brand.querySelector('span').textContent = config.siteName;
  append(box, brand, h('h1', {}, title), subtitle ? h('p', { class: 'muted' }, subtitle) : null, ...content);
  applyBrand(box);
  document.title = `${title} – ${config.siteName}`;
  box.querySelector('input:not([type=hidden]):not([hidden])')?.focus();
}

function errorBox() {
  const el = h('div', { class: 'form-error hidden', role: 'alert' });
  return { el, show: (m) => { el.textContent = m; el.classList.remove('hidden'); }, hide: () => el.classList.add('hidden') };
}

const toLogin = (label = T('Zur Anmeldung')) => h('a', { class: 'btn primary block', href: '/login' }, label);

/* ---------------- Anmelden ---------------- */

const SSO_ERRORS = {
  failed: T('Die Anmeldung über den Anmeldedienst ist fehlgeschlagen. Bitte versuche es noch einmal.'),
  kerberos: T('Die automatische Anmeldung ist in diesem Browser nicht möglich. Bitte melde dich anders an.'),
  denied: T('Du hast keinen Zugang zu dieser Anwendung. Bitte wende dich an deine IT.'),
  no_email: T('Dein Verzeichniseintrag enthält keine E-Mail-Adresse. Bitte wende dich an deine IT.'),
  unverified_email: T('Deine E-Mail-Adresse ist beim Anmeldedienst nicht bestätigt.'),
  admin_link: T('Dieses Administrator-Konto ist nicht für die externe Anmeldung freigegeben.'),
  admin_nameid: T('Für Administrator-Konten muss der Anmeldedienst eine gleichbleibende NameID senden. Melde dich bis dahin mit deinem lokalen Kennwort an. Hast du keines, kann eine andere Administration es festlegen.'),
  other_identity: T('Zu deiner E-Mail-Adresse gibt es schon ein Konto, das zu einer anderen Kennung deines Anmeldedienstes gehört. Bitte wende dich an einen Administrator.'),
  no_account: T('Für dich gibt es hier noch kein Konto. Bitte wende dich an einen Administrator.'),
  disabled: T('Dein Konto wurde deaktiviert.'),
  pending: T('Dein Konto wartet noch auf die Freigabe durch einen Administrator.'),
};

// Anmeldedienste der Organisation; das Ziel nach der Anmeldung läuft über den Server mit
function ssoButtons() {
  const next = encodeURIComponent(nextUrl());
  return config.auth.sso.map((p) => h('a', { class: 'btn primary block', href: `${p.url}?next=${next}` }, T`Anmelden mit ${p.label}`));
}

// message: warum die vorige Anmeldung nicht weiterging
function renderLogin(message) {
  if (config.needsSetup) return location.replace('/register');
  if (mfaOpen && !renderLogin.done) {
    renderLogin.done = true;
    return renderMfa();
  }
  const { auth } = config;
  const ssoError = params.get('sso_error');
  // Direkt weiterleiten – außer nach einer Abmeldung oder einem Fehler, sonst gäbe es eine Schleife
  const auto = auth.sso.find((p) => p.id === auth.auto);
  if (auto && !message && !ssoError && !params.has('loggedout') && !params.has('idle') && !params.has('local')) return location.replace(`${auto.url}?next=${encodeURIComponent(nextUrl())}`);
  const err = errorBox();
  const ssoAlert = message ? h('div', { class: 'form-error', role: 'alert' }, message) : ssoError ? h('div', { class: 'form-error', role: 'alert' }, Object.hasOwn(SSO_ERRORS, ssoError) ? SSO_ERRORS[ssoError] : SSO_ERRORS.failed) : null;
  // Ohne Verzeichnis gibt es für die meisten kein Formular mehr: Es bleibt als Notzugang der Administration erreichbar
  const idleNote = params.has('idle') ? h('p', { class: 'notice', role: 'status' }, T('Du wurdest abgemeldet, weil länger nichts geschehen ist.')) : null;
  const formFirst = auth.local === 'all' || auth.ldap;
  const extra = h('div');
  const login = field(auth.ldap ? T('Anmeldename oder E-Mail-Adresse') : T('E-Mail-Adresse'), { type: 'text', inputmode: auth.ldap ? 'text' : 'email', autocomplete: 'username', required: true, autocapitalize: 'none', spellcheck: 'false' },
    auth.ldap ? T('Mit den Zugangsdaten deiner Organisation.') : T('Früher hast du dich mit einem Benutzernamen angemeldet? Jetzt gilt die E-Mail-Adresse deines Kontos.'));
  const pw = field(T('Kennwort'), { type: 'password', autocomplete: 'current-password', required: true });
  const form = h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    err.hide();
    extra.innerHTML = '';
    try {
      const r = await api('/api/auth/login', { method: 'POST', body: { login: login.input.value, password: pw.input.value } });
      if (r.mfa) return renderMfa(r.ticket);
      globalThis.ColorScheme.adopt(r.user); // schon die nächste Seite beginnt richtig
      if (r.mfaSetup) return await renderSetup(pw.input.value);
      location.href = nextUrl();
    } catch (ex) {
      err.show(ex.message);
      pw.input.select();
      if (ex.code === 'unverified') {
        extra.append(h('button', { type: 'button', class: 'btn block', onclick: async (ev) => {
          await api('/api/auth/resend-verification', { method: 'POST', body: { login: login.input.value } });
          ev.target.replaceWith(h('p', { class: 'muted small' }, T('Falls die Adresse noch nicht bestätigt ist, haben wir dir eine neue Bestätigungsmail geschickt.')));
        } }, T('Bestätigungsmail erneut senden')));
      }
    }
  } }, login.el, pw.el, err.el, extra, h('button', { type: 'submit', class: 'btn primary block' }, T('Anmelden')));
  const links = h('div', { class: 'auth-links' },
    auth.local !== 'all' ? null : config.mailEnabled ? h('a', { href: '/forgot' }, T('Kennwort vergessen?')) : h('span', { class: 'muted small' }, T('Kennwort vergessen? Wende dich an einen Administrator.')),
    config.registration !== 'closed' ? h('span', {}, T('Noch kein Konto? '), h('a', { href: '/register' + carried() }, T('Registrieren'))) : null);
  const sso = ssoButtons();
  const ssoBox = sso.length ? h('div', { class: 'auth-sso' }, sso) : null;
  if (formFirst) return shell(T('Anmelden'), null, idleNote, ssoAlert, ssoBox, sso.length ? h('p', { class: 'auth-or' }, T('oder')) : null, form, links);
  shell(T('Anmelden'), null, idleNote, ssoAlert, ssoBox,
    h('details', { class: 'auth-local', open: params.has('local') }, h('summary', {}, T('Lokales Administrator-Konto')), form));
}

function renderMfa(ticket) {
  const err = errorBox();
  const code = field(T('Bestätigungscode'), { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', required: true, maxlength: 20, pattern: '[0-9a-zA-Z \\-]{6,20}' },
    T('Den 6-stelligen Code aus deiner Authenticator-App – oder einen Wiederherstellungscode.'));
  const form = h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    err.hide();
    try {
      const r = await api('/api/auth/login/mfa', { method: 'POST', body: { ticket, code: code.input.value } });
      globalThis.ColorScheme.adopt(r.user);
      location.href = nextUrl();
    } catch (ex) {
      if (ex.code === 'mfa_expired') return renderLogin(ex.message);
      err.show(ex.message);
      code.input.select();
    }
  } }, code.el, err.el, h('button', { type: 'submit', class: 'btn primary block' }, T('Bestätigen')));
  shell(T('Zwei-Faktor-Anmeldung'), T('Bitte gib den aktuellen Code ein.'), form,
    h('div', { class: 'auth-links' }, h('a', { href: '/login' }, T('Abbrechen'))));
}

/* ---------------- Vorgeschriebenen zweiten Faktor einrichten ---------------- */

const SETUP_WHY = T('Für dein Konto ist die Zwei-Faktor-Anmeldung vorgeschrieben. Du brauchst dafür eine Authenticator-App, zum Beispiel Aegis, FreeOTP, 2FAS, Google oder Microsoft Authenticator.');
const signOut = () => h('div', { class: 'auth-links' }, h('button', { type: 'button', class: 'btn small', onclick: logout }, T('Abmelden')));

// password: eben zur Anmeldung eingegeben, sonst fragt die Seite danach
async function renderSetup(password) {
  const err = errorBox();
  if (password === undefined) {
    const pw = field(T('Kennwort'), { type: 'password', autocomplete: 'current-password', required: true });
    return shell(T('Zwei-Faktor-Anmeldung einrichten'), SETUP_WHY, h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      err.hide();
      try {
        await showCode(await api('/api/auth/2fa/setup', { method: 'POST', body: { password: pw.input.value } }));
      } catch (ex) {
        err.show(ex.message);
        pw.input.select();
      }
    } }, pw.el, err.el, h('button', { type: 'submit', class: 'btn primary block' }, T('Weiter'))), signOut());
  }
  try {
    return showCode(await api('/api/auth/2fa/setup', { method: 'POST', body: { password } }));
  } catch {
    return renderSetup();
  }
}

function showCode(data) {
  const err = errorBox(), qr = h('div', { class: 'qr' });
  qr.innerHTML = data.qr; // vom Server erzeugtes SVG, enthält nur Rechtecke
  const code = field(T('2. Code aus der App eingeben'), { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', required: true, maxlength: 6, pattern: '[0-9]{6}', placeholder: '123456' });
  shell(T('Zwei-Faktor-Anmeldung einrichten'), SETUP_WHY, h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    err.hide();
    try {
      showCodes((await api('/api/auth/2fa/enable', { method: 'POST', body: { code: code.input.value } })).recoveryCodes);
    } catch (ex) {
      err.show(ex.message);
      code.input.select();
    }
  } },
  h('p', {}, T('1. Scanne den QR-Code mit deiner Authenticator-App.')), qr,
  h('details', {}, h('summary', {}, T('QR-Code lässt sich nicht scannen?')),
    h('p', { class: 'small' }, T('Gib diesen Schlüssel manuell ein (zeitbasiert, 6 Ziffern, 30 Sekunden):')),
    h('code', { class: 'secret' }, data.secret.replace(/(.{4})/g, '$1 ').trim()),
    h('p', { class: 'small' }, h('a', { href: data.otpauth }, T('Direkt in der App öffnen (auf dem Smartphone)')))),
  code.el, err.el, h('button', { type: 'submit', class: 'btn primary block' }, T('Aktivieren'))), signOut());
}

function showCodes(codes) {
  shell(T('Wiederherstellungscodes'), T('Mit diesen Codes meldest du dich an, wenn du dein Gerät verlierst. Jeder gilt einmal. Bewahre sie sicher auf, sie werden nur jetzt angezeigt.'),
    h('pre', { class: 'codes', id: 'recovery-codes' }, codes.join('\n')),
    h('button', { type: 'button', class: 'btn block', onclick: async (e) => {
      await navigator.clipboard.writeText(codes.join('\n')).then(() => (e.target.textContent = T('Kopiert')), () => {});
    } }, T('Kopieren')),
    h('button', { type: 'button', class: 'btn primary block', onclick: () => (location.href = nextUrl()) }, T('Codes sind gesichert')));
}

/* ---------------- Registrieren ---------------- */

async function renderRegister() {
  // Einladungslink: Adresse und Hinweis, wer was teilen möchte
  let invite = null;
  let gone = false; // vom Server verneint; bei jedem anderen Fehler ist offen, ob die Einladung gilt
  if (inviteToken) invite = await api('/api/invites/info', { method: 'POST', body: { token: inviteToken } }).catch((e) => void (gone = e.status === 404));
  if (config.registration === 'closed') {
    shell(T('Registrierung nicht möglich'), config.registrationReason || T('Neue Konten können derzeit nur von einem Administrator angelegt werden.'), toLogin());
    return;
  }
  const err = errorBox();
  const min = config.passwordMinLength;
  const user = field(T('Name'), { type: 'text', autocomplete: 'name', required: true, maxlength: 60 }, T('So sehen dich andere auf den Boards – zum Beispiel Vor- und Nachname.'));
  const email = field(T('E-Mail-Adresse'), { type: 'email', autocomplete: 'email', required: true, value: invite ? invite.email : '' },
    config.needsSetup ? T('Damit meldest du dich an.') : T('Damit meldest du dich an. Du bekommst einen Bestätigungslink; Wegwerf-Adressen sind nicht möglich.'));
  const pw = field(T('Kennwort'), { type: 'password', autocomplete: 'new-password', required: true, minlength: min, maxlength: 256 });
  const pw2 = field(T('Kennwort wiederholen'), { type: 'password', autocomplete: 'new-password', required: true });
  const form = h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    err.hide();
    if (pw.input.value !== pw2.input.value) return err.show(T('Die Kennwörter stimmen nicht überein.'));
    try {
      const r = await api('/api/auth/register', { method: 'POST', body: { name: user.input.value, email: email.input.value, password: pw.input.value, inviteToken: gone ? undefined : inviteToken || undefined } });
      if (r.status === 'pending') {
        shell(T('Fast geschafft'), T('Dein Konto wartet noch auf die Freigabe durch einen Administrator. Danach kannst du dich anmelden; das Geteilte steht dann bereit.'), toLogin());
        return;
      }
      if (r.status === 'verify') {
        shell(T('Bitte E-Mail bestätigen'), T`Wir haben einen Bestätigungslink an ${email.input.value} geschickt. Bitte öffne ihn, um dein Konto zu aktivieren. Der Link ist 48 Stunden gültig.`,
          h('p', { class: 'muted small' }, T('Keine E-Mail erhalten? Prüfe den Spam-Ordner. Auf der Anmeldeseite kannst du die Bestätigungsmail erneut anfordern.')),
          toLogin());
        return;
      }
      location.href = nextUrl();
    } catch (ex) {
      err.show(ex.message);
    }
  } },
  invite ? h('div', { class: 'hint' }, h('b', {}, invite.kind === 'team' ? T`${invite.inviter} lädt dich in das Team „${invite.name}“ ein` : T`${invite.inviter} möchte das Board „${invite.name}“ mit dir teilen`), T('Registriere dich mit dieser E-Mail-Adresse – danach steht es direkt bereit.')) : null,
  gone ? h('div', { class: 'hint' }, T('Diese Einladung ist ungültig oder abgelaufen. Du kannst dich trotzdem registrieren.')) : null,
  inviteToken && !invite && !gone ? h('div', { class: 'hint', id: 'invite-open' }, T('Die Einladung ließ sich gerade nicht prüfen. Registriere dich mit der Adresse, an die sie ging, dann gilt sie, solange sie nicht abgelaufen ist.')) : null,
  config.needsSetup ? h('div', { class: 'hint' }, h('b', {}, T('Ersteinrichtung')), T('Das erste Konto erhält automatisch Administratorrechte. Richte danach in der Administration den Mailserver ein, damit sich weitere Personen registrieren können.')) : null,
  config.registration === 'approval' && !config.needsSetup ? h('div', { class: 'hint' }, T('Nach der Bestätigung deiner E-Mail-Adresse schaltet ein Administrator dein Konto frei.')) : null,
  user.el, email.el, pw.el, passwordMeter(pw.input, min), pw2.el,
  config.legal && config.legal.privacy ? h('p', { class: 'muted small' }, T('Informationen zur Verarbeitung deiner Daten findest du in der '),
    h('a', { href: '/datenschutz', target: '_blank', rel: 'noopener' }, T('Datenschutzerklärung')), '.') : null,
  err.el,
  h('button', { type: 'submit', class: 'btn primary block' }, config.needsSetup ? T('Administrator-Konto anlegen') : T('Konto erstellen')));
  shell(config.needsSetup ? T('Willkommen!') : T('Konto erstellen'), null, form,
    config.needsSetup ? null : h('div', { class: 'auth-links' }, h('span', {}, T('Schon registriert? '), h('a', { href: '/login' + carried() }, T('Anmelden')))));
}

/* ---------------- E-Mail bestätigen ---------------- */

async function renderVerify() {
  if (!linkToken) return shell(T('Link unvollständig'), T('Bitte öffne den Link aus der E-Mail vollständig.'), toLogin());
  shell(T('E-Mail wird bestätigt …'), null);
  let info;
  try {
    info = await api('/api/auth/verify/info', { method: 'POST', body: { token: linkToken } });
  } catch (ex) {
    // Ungültiger Link: weiter, das Bestätigen nennt den Grund. Sonst ist offen, worum es geht, und abgeschickt wird nichts.
    if (ex.status !== 404) return shell(T('Bestätigung nicht möglich'), ex.message, h('button', { type: 'button', class: 'btn primary block', onclick: renderVerify }, T('Erneut versuchen')));
  }
  if (info?.change) return askChange(info);
  sendVerify();
}

// Eine geänderte Adresse gilt erst nach einem Klick: Wer den Link bekommt, muss sehen, an welches Konto er seine Adresse bindet
function askChange({ account, email, confirm }) {
  const text = T`Für das Konto „${account}“ soll künftig die Adresse ${email} gelten. Bestätige das nur, wenn es dein eigenes Konto ist.`;
  if (confirm === 'login') return shell(T('Neue E-Mail-Adresse bestätigen'), text, h('p', {}, T('Melde dich zuerst in diesem Browser mit dem Konto an, dessen Adresse du ändern möchtest. Öffne danach den Link aus der E-Mail noch einmal.')), toLogin());
  const err = errorBox();
  const pw = confirm === 'password' ? field(T('Kennwort dieses Kontos'), { type: 'password', autocomplete: 'current-password', required: true }) : null;
  const form = h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    err.hide();
    try {
      await api('/api/auth/verify', { method: 'POST', body: { token: linkToken, password: pw?.input.value } });
      shell(T('Neue Adresse bestätigt'), T('Deine E-Mail-Adresse wurde geändert.'), h('a', { class: 'btn primary block', href: '/' }, T('Weiter')));
    } catch (ex) {
      // Inzwischen abgemeldet
      if (!pw && ex.code === 'password_required') return askChange({ account, email, confirm: 'password' });
      err.show(ex.message);
      pw?.input.select();
    }
  } }, pw?.el, err.el, h('button', { type: 'submit', class: 'btn primary block' }, T('Neue Adresse bestätigen')));
  shell(T('Neue E-Mail-Adresse bestätigen'), text, form, h('div', { class: 'auth-links' }, h('a', { href: '/' }, T('Abbrechen'))));
}

async function sendVerify(password) {
  try {
    const r = await api('/api/auth/verify', { method: 'POST', body: { token: linkToken, password } });
    if (r.status === 'pending') return shell(T('E-Mail bestätigt'), T('Danke! Ein Administrator schaltet dein Konto in Kürze frei. Du bekommst dann eine E-Mail.'), toLogin());
    shell(T('E-Mail bestätigt'), T('Dein Konto ist aktiv. Du kannst dich jetzt anmelden.'), toLogin(T('Jetzt anmelden')));
  } catch (ex) {
    if (ex.code === 'password_required') return askVerifyPassword();
    if (password !== undefined) return askVerifyPassword(ex.message);
    shell(T('Bestätigung fehlgeschlagen'), ex.message, toLogin());
  }
}

// Das Kennwort der Registrierung zeigt, dass dieselbe Person das Konto angelegt hat
function askVerifyPassword(message) {
  const err = errorBox();
  const pw = field(T('Kennwort'), { type: 'password', autocomplete: 'current-password', required: true });
  const form = h('form', { class: 'form', onsubmit: (e) => {
    e.preventDefault();
    sendVerify(pw.input.value);
  } }, pw.el, err.el, h('button', { type: 'submit', class: 'btn primary block' }, T('E-Mail-Adresse bestätigen')));
  shell(T('E-Mail-Adresse bestätigen'), T('Bitte gib das Kennwort ein, das du bei der Registrierung gewählt hast. Hast du dich nicht selbst registriert, setze über „Kennwort vergessen“ ein eigenes.'), form,
    h('div', { class: 'auth-links' }, h('a', { href: '/forgot' }, T('Kennwort vergessen?'))));
  if (message) err.show(message);
}

/* ---------------- Kennwort vergessen / zurücksetzen ---------------- */

function renderForgot() {
  const err = errorBox();
  const login = field(T('E-Mail-Adresse'), { type: 'email', autocomplete: 'email', required: true, autocapitalize: 'none' });
  const form = h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    err.hide();
    try {
      const r = await api('/api/auth/forgot', { method: 'POST', body: { login: login.input.value } });
      shell(r.mail === false ? T('E-Mail nicht möglich') : T('E-Mail unterwegs'), r.mail === false
        ? T('Der E-Mail-Versand ist nicht eingerichtet. Bitte wende dich an einen Administrator.')
        : T('Falls ein Konto mit hinterlegter E-Mail-Adresse existiert, haben wir dir einen Link zum Zurücksetzen geschickt. Er ist eine Stunde gültig.'),
      toLogin());
    } catch (ex) {
      err.show(ex.message);
    }
  } }, login.el, err.el, h('button', { type: 'submit', class: 'btn primary block' }, T('Link anfordern')));
  shell(T('Kennwort vergessen'), T('Wir schicken dir einen Link, mit dem du ein neues Kennwort festlegen kannst.'), form,
    h('div', { class: 'auth-links' }, h('a', { href: '/login' }, T('Zurück zur Anmeldung'))));
}

function renderReset() {
  if (!linkToken) return shell(T('Link unvollständig'), T('Bitte öffne den Link aus der E-Mail vollständig.'), h('a', { class: 'btn primary block', href: '/forgot' }, T('Neuen Link anfordern')));
  const err = errorBox();
  const min = config.passwordMinLength;
  const pw = field(T('Neues Kennwort'), { type: 'password', autocomplete: 'new-password', required: true, minlength: min, maxlength: 256 });
  const pw2 = field(T('Kennwort wiederholen'), { type: 'password', autocomplete: 'new-password', required: true });
  const form = h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    err.hide();
    if (pw.input.value !== pw2.input.value) return err.show(T('Die Kennwörter stimmen nicht überein.'));
    try {
      const r = await api('/api/auth/reset', { method: 'POST', body: { token: linkToken, password: pw.input.value } });
      shell(T('Kennwort gespeichert'), r.status === 'pending' ? T('Dein Konto wartet noch auf die Freigabe durch einen Administrator.') : T('Du kannst dich jetzt mit deinem neuen Kennwort anmelden.'), toLogin());
    } catch (ex) {
      err.show(ex.message);
    }
  } }, h('input', { type: 'text', autocomplete: 'username', hidden: true, 'aria-hidden': 'true' }),
  pw.el, passwordMeter(pw.input, min), pw2.el, err.el, h('button', { type: 'submit', class: 'btn primary block' }, T('Kennwort speichern')));
  shell(T('Neues Kennwort festlegen'), null, form);
}

async function start() {
  let failed = false;
  try {
    config = { ...config, ...(await api('/api/config')) };
  } catch {
    failed = true;
  }
  // Nach „Erneut versuchen“: Was schon im Formular steht, geht mit
  const old = [...box.querySelectorAll('input')];
  const pages = { register: renderRegister, verify: renderVerify, forgot: renderForgot, reset: renderReset };
  if (Object.hasOwn(pages, mode)) await pages[mode]();
  else if (params.has('setup') && (await api('/api/auth/me').catch(() => null))?.mfaSetup) await renderSetup();
  else renderLogin();
  for (const input of box.querySelectorAll('input')) {
    const i = old.findIndex((x) => x !== input && x.autocomplete === input.autocomplete);
    const typed = i < 0 ? '' : old.splice(i, 1)[0].value;
    if (!typed) continue;
    input.value = typed;
    input.dispatchEvent(new Event('input')); // Anzeige der Kennwortstärke
  }
  // Dann gelten die Vorgaben von oben, und Anmeldedienste fehlen. Nur wo es darauf ankommt und noch nichts abgeschickt ist.
  if (failed && !['verify', 'forgot', 'reset'].includes(mode)) {
    box.querySelector('h1')?.after(h('div', { class: 'notice warn', id: 'config-failed', role: 'status' }, T('Die Seite ließ sich nicht vollständig laden. Vielleicht fehlen Anmeldemöglichkeiten.'), ' ',
      h('button', { type: 'button', class: 'btn small', onclick: start }, T('Erneut versuchen'))));
  }
}

(async () => {
  await start();
  document.querySelector('.auth-wrap').append(await legalFooter());
})();
