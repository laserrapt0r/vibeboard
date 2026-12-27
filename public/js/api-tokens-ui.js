// Persönliche Zugriffstokens für die öffentliche API: Abschnitt unter „Sicherheit & Geräte“ und Liste in der Administration
import { T, LOCALE } from './i18n.js';
import { h, api, modal, onceDialog, toast, confirmDialog, relTime, fmtDate } from './util.js';

const SCOPE = { read: T('nur lesen'), write: T('lesen und schreiben') };
const DAYS = [7, 30, 90, 180, 365];

const day = (ts) => new Date(ts).toLocaleDateString(LOCALE);
const usage = (t) => (t.lastUsedAt ? T`zuletzt benutzt ${relTime(new Date(t.lastUsedAt).getTime())}` : T('noch nie benutzt'));
const expiry = (t) => (t.expired ? h('span', { class: 'pill off' }, T('abgelaufen')) : h('span', { title: fmtDate(t.expiresAt) }, T`gültig bis ${day(t.expiresAt)}`));

async function revoke(url, t, done) {
  if (!(await confirmDialog(T('Zugriffstoken widerrufen'), T`Programme, die „${t.name}“ benutzen, verlieren sofort den Zugriff. Das lässt sich nicht rückgängig machen.`, T('Widerrufen'), true))) return;
  try {
    await api(`${url}/${t.id}`, { method: 'DELETE' });
    toast(T('Zugriffstoken widerrufen'));
  } catch (e) {
    toast(e.message);
  }
  done();
}

/* ---------------- Eigenes Konto ---------------- */

// Liefert den Abschnitt oder null, wenn die API abgeschaltet ist und es nichts zu widerrufen gibt
export async function apiTokensSection(rerender) {
  const info = await api('/api/auth/tokens');
  if (!info.enabled && !info.tokens.length) return null;
  const list = h('div', { class: 'sessions' }, info.tokens.map((t) => h('div', { class: 'session api-token' },
    h('div', {}, h('b', {}, t.name), ' ', h('code', {}, `${t.prefix}…`),
      h('div', { class: 'muted small' }, `${SCOPE[t.scope]} · `, expiry(t), ` · ${usage(t)}`)),
    h('button', { type: 'button', class: 'btn small danger', 'aria-label': T`Zugriffstoken „${t.name}“ widerrufen`, onclick: () => revoke('/api/auth/tokens', t, rerender) }, T('Widerrufen')))));
  return h('section', { class: 'sec-block', id: 'api-tokens' }, h('h3', {}, T('Zugriffstokens (API)')),
    h('p', { class: 'muted small' }, T('Mit einem Zugriffstoken greifen eigene Programme und Skripte in deinem Namen auf deine Boards zu. Wird dein Kennwort geändert, werden alle Tokens widerrufen; das Abmelden anderer Geräte lässt sie bestehen.')),
    info.enabled ? null : h('p', { class: 'notice warn' }, T('Die API ist in dieser Installation abgeschaltet. Vorhandene Tokens wirken nicht, du kannst sie aber widerrufen.')),
    info.tokens.length ? list : h('p', { class: 'muted' }, T('Noch keine Zugriffstokens.')),
    info.enabled ? h('button', { type: 'button', class: 'btn small', onclick: () => createToken(info, rerender) }, T('Neues Zugriffstoken …')) : null);
}

// Konten ohne lokales Kennwort, angemeldet über Keycloak oder SAML: Dort noch einmal ausweisen, danach geht es auf der Startseite weiter
export function confirmAtProvider() {
  modal(T('Bitte bestätigen'), h('div', { class: 'form' },
    h('p', {}, T('Bestätige beim Anmeldedienst deiner Organisation, dass du es bist. Danach hast du 15 Minuten Zeit für diese Änderung.')),
    h('div', { class: 'form-actions' }, h('a', { class: 'btn primary', href: '/api/auth/confirm' }, T('Beim Anmeldedienst bestätigen')))));
}

function createToken(info, done) {
  if (info.reauth === 'sso') return confirmAtProvider();
  if (!info.freshLogin) {
    modal(T('Neues Zugriffstoken'), h('p', {}, info.reauth === 'password' ? T('Bitte melde dich dafür ab und mit Anmeldename und Kennwort neu an. Danach hast du 15 Minuten Zeit.') : T('Bitte melde dich ab und neu an. Danach kannst du 15 Minuten lang ein Zugriffstoken anlegen.')));
    return;
  }
  const err = h('div', { class: 'form-error hidden', role: 'alert' });
  const name = h('input', { type: 'text', required: true, maxlength: 60, autocomplete: 'off', placeholder: T('z. B. Skript für den Wochenbericht') });
  const scope = h('select', {}, Object.entries(SCOPE).map(([v, label]) => h('option', { value: v }, label)));
  const days = h('select', {}, DAYS.filter((d) => d <= info.maxDays).map((d) => h('option', { value: d, selected: d === info.defaultDays }, T`${d} Tage`)));
  const password = info.confirm === 'password' ? h('input', { type: 'password', autocomplete: 'current-password', required: true }) : null;
  const form = h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    err.classList.add('hidden');
    let r;
    try {
      r = await api('/api/auth/tokens', { method: 'POST', body: { name: name.value, scope: scope.value, days: Number(days.value), ...(password ? { password: password.value } : {}) } });
    } catch (ex) {
      err.textContent = ex.message;
      err.classList.remove('hidden');
      return;
    }
    m.close();
    showToken(r.token);
    done();
  } },
  h('label', {}, T('Bezeichnung'), name),
  h('div', { class: 'form-row' }, h('label', {}, T('Umfang'), scope), h('label', {}, T('Gültigkeit'), days)),
  h('p', { class: 'muted small' }, T('Das Token hat höchstens deine eigenen Rechte. Wähle nur den Umfang, den das Programm braucht.')),
  password ? h('label', {}, T('Kennwort zur Bestätigung'), password) : null,
  err,
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Anlegen'))));
  const m = modal(T('Neues Zugriffstoken'), form);
}

// Der Klartext kommt nur hier vor: Der Server kennt danach nur noch den Hash
export function showToken(token) {
  const field = h('input', { type: 'text', readonly: true, value: token, class: 'api-token-value', spellcheck: 'false', autocomplete: 'off', 'aria-label': T('Zugriffstoken'), onclick: (e) => e.target.select() });
  const m = onceDialog(T('Dein neues Zugriffstoken'), h('div', { class: 'form' },
    h('p', { class: 'notice warn' }, T('Kopiere das Token jetzt und bewahre es wie ein Kennwort auf. Es wird nur dieses eine Mal angezeigt.')),
    field,
    h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn primary', onclick: async () => {
      try {
        await navigator.clipboard.writeText(token);
        m.keep();
        toast(T('Zugriffstoken kopiert'));
      } catch {
        field.select();
        toast(T('Kopieren nicht möglich – bitte manuell markieren'));
      }
    } }, T('Kopieren')))), T('Das Token wird nur dieses eine Mal angezeigt.'));
}

/* ---------------- Administration ---------------- */

// rerender(Kennung des gespeicherten Formulars): Was in den anderen steht, bleibt
export async function adminApiSection(rerender) {
  const { enabled, tokens } = await api('/api/admin/api-tokens');
  const on = h('input', { type: 'checkbox', checked: enabled, id: 'api-enabled' });
  const form = h('form', { class: 'form admin-form', id: 'api-form', onsubmit: async (e) => {
    e.preventDefault();
    try {
      await api('/api/admin/settings', { method: 'PUT', body: { api: { enabled: on.checked } } });
      toast(T('Einstellungen gespeichert'));
      rerender('api-form');
    } catch (ex) {
      toast(ex.message);
    }
  } },
  h('fieldset', {}, h('legend', {}, T('Öffentliche API')),
    h('label', { class: 'check' }, on, T('API unter /api/v1 mit persönlichen Zugriffstokens erlauben')),
    h('p', { class: 'muted small' }, T('Angemeldete Personen legen dann unter „Sicherheit & Geräte“ eigene Tokens an. Ein Token hat höchstens die Rechte seiner Person und gilt nie für die Administration oder das Konto. Abschalten wirkt sofort, die Tokens bleiben dabei erhalten. Bitte die Datenschutzerklärung ergänzen (Vorlage unter „Rechtliches“).')),
    h('div', { class: 'form-actions start' }, h('button', { type: 'submit', class: 'btn primary' }, T('Speichern')))));
  const table = tokens.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'admin-table', id: 'admin-api-tokens' },
    h('thead', {}, h('tr', {}, [T('Benutzer'), T('Zugriffstoken'), T('Umfang'), T('Gültigkeit'), T('Verwendung')].map((t) => h('th', {}, t)), h('th', {}, h('span', { class: 'sr-only' }, T('Aktionen'))))),
    h('tbody', {}, tokens.map((t) => h('tr', {},
      h('td', {}, h('b', {}, t.user.name), h('div', { class: 'muted small' }, t.user.email)),
      h('td', {}, t.name, h('div', { class: 'muted small' }, h('code', {}, `${t.prefix}…`))),
      h('td', {}, SCOPE[t.scope]),
      h('td', {}, expiry(t)),
      h('td', { class: 'muted small' }, usage(t)),
      h('td', { class: 'actions' }, h('button', { type: 'button', class: 'btn small danger', 'aria-label': T`Zugriffstoken „${t.name}“ widerrufen`, onclick: () => revoke('/api/admin/api-tokens', t, rerender) }, T('Widerrufen')))))))) : h('p', { class: 'muted' }, T('Noch keine Zugriffstokens.'));
  return [h('h2', {}, T('Öffentliche API')), form, h('h3', {}, T('Zugriffstokens aller Personen')), table];
}
