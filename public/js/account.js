// Konto-Dialoge (Profil, Kennwort, Zwei-Faktor, Geräte) und Benutzermenü – genutzt von Übersicht, Board und Administration
import { T, LOCALE } from './i18n.js';
import { h, api, modal, onceDialog, toast, initials, USER_COLORS, logout, relTime, fmtDate, confirmDialog, colorName, personHeader } from './util.js';
import { passwordMeter } from './pwmeter.js';
import { openLink } from './open-link.js';
import { apiTokensSection, confirmAtProvider } from './api-tokens-ui.js';

let minLength = 12;
let webhooks = true;
api('/api/config').then((c) => {
  minLength = c.passwordMinLength || 12;
  webhooks = c.webhooks;
}).catch(() => {});

// Willkommenstext und Hilfe-Adresse der Installation; Gäste bekommen beides nicht
let help = null;
export const brandingReady = api('/api/auth/branding', { quiet: true }).then((b) => {
  help = safeHelp(b.help);
  return { banner: b.banner || '', help };
}).catch(() => ({ banner: '', help: null }));
const safeHelp = (x) => (x && /^https?:\/\//i.test(x.url) ? { url: x.url, label: x.label || T('Hilfe der Organisation') } : null);

export const webhooksEnabled = () => webhooks;

function colorPicker(current, onPick) {
  const sw = h('div', { class: 'swatches' }, USER_COLORS.map((c) => h('button', {
    type: 'button', class: 'swatch' + (c === current ? ' active' : ''), style: { background: c }, title: colorName(c), 'aria-label': colorName(c), 'aria-pressed': String(c === current), 'data-color': c,
    onclick: () => {
      onPick(c);
      sw.querySelectorAll('.swatch').forEach((s) => {
        s.classList.toggle('active', s.dataset.color === c);
        s.setAttribute('aria-pressed', String(s.dataset.color === c));
      });
    },
  })));
  return sw;
}

function errorBox() {
  const box = h('div', { class: 'form-error hidden', role: 'alert' });
  return {
    box,
    show(msg) {
      box.textContent = msg;
      box.classList.remove('hidden');
    },
    hide: () => box.classList.add('hidden'),
  };
}

// Änderungen am Konto bestätigen: Eine offen gelassene Sitzung reicht dafür nicht. after(Ergebnis) läuft, wenn die Abfrage schon zu ist: Schließt es
// den Dialog darunter, kehrt der Fokus dorthin zurück, wo dieser geöffnet wurde.
function askPassword(title, text, fn, after) {
  const err = errorBox();
  const pw = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const f = h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    try {
      const done = await fn(pw.value);
      mm.close();
      after?.(done);
    } catch (ex) {
      err.show(ex.message);
    }
  } }, h('p', {}, text), h('label', {}, T('Kennwort zur Bestätigung'), pw), err.box,
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => mm.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Bestätigen'))));
  const mm = modal(title, f);
  setTimeout(() => pw.focus(), 0);
}

/* ---------------- Profil ---------------- */

const AVATAR_SIDE = 192;

// Gewähltes Bild quadratisch zuschneiden und neu kodieren: Größe, Format und Aufnahmedaten (Ort, Gerät) der Datei verlassen den Rechner nicht
async function avatarBlob(file) {
  let img;
  try {
    img = await createImageBitmap(file);
  } catch {
    throw new Error(T('Dieses Bild kann der Browser nicht lesen.'));
  }
  const side = Math.min(img.width, img.height);
  const canvas = h('canvas', { width: AVATAR_SIDE, height: AVATAR_SIDE });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; // JPEG kennt keine Durchsicht
  ctx.fillRect(0, 0, AVATAR_SIDE, AVATAR_SIDE);
  ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, AVATAR_SIDE, AVATAR_SIDE);
  img.close();
  const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.88));
  if (!blob) throw new Error(T('Dieses Bild kann der Browser nicht lesen.'));
  return blob;
}

// Bild wählen oder entfernen. Gespeichert wird erst mit dem Profil: save() schickt nur, was sich geändert hat.
function avatarPicker(me, err) {
  let next, url = null; // undefined: unverändert, null: entfernen, sonst das neue Bild
  const face = h('span', { class: 'avatar lg', style: { background: me.color } }, initials(me.displayName));
  const show = (src) => {
    face.querySelector('img')?.remove();
    if (src) face.append(h('img', { src, alt: '', onerror: (e) => e.target.remove() }));
    drop.classList.toggle('hidden', !src);
  };
  const file = h('input', { type: 'file', accept: 'image/*', class: 'hidden', onchange: async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    err.hide();
    try {
      next = await avatarBlob(f);
      // Als Data-URL: Eine Blob-Adresse müsste jemand wieder freigeben, wenn der Dialog zugeht
      url = await new Promise((done, fail) => {
        const r = new FileReader();
        r.onload = () => done(r.result);
        r.onerror = () => fail(r.error);
        r.readAsDataURL(next);
      });
      show(url);
    } catch (e) {
      err.show(e.message);
    }
  } });
  const drop = h('button', { type: 'button', class: 'btn small hidden', onclick: () => {
    next = null;
    show(null);
  } }, T('Bild entfernen'));
  api('/api/auth/me', { quiet: true }).then((r) => r.avatar && next === undefined && show('/api/auth/me/avatar?v=' + encodeURIComponent(r.avatar))).catch(() => {});
  return {
    face,
    buttons: h('div', { class: 'row wrap' }, file, h('button', { type: 'button', class: 'btn small', onclick: () => file.click() }, T('Bild wählen …')), drop),
    async save() {
      if (next === undefined) return;
      if (next === null) await api('/api/auth/me/avatar', { method: 'DELETE' });
      else {
        const r = await fetch('/api/auth/me/avatar', { method: 'PUT', credentials: 'same-origin', body: next, headers: { 'X-Vibeboard': '1', ...personHeader(), 'Content-Type': 'application/octet-stream' } });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || T('Aktion fehlgeschlagen'));
      }
      next = undefined;
    },
  };
}

/* ---------------- Hell, dunkel, wie das System (scheme.js) ---------------- */

export const schemeNames = () => ({ auto: T('Automatisch (wie das System)'), light: T('Hell'), dark: T('Dunkel') });

let schemeTurn = Promise.resolve();

/** Wahl der Person: sofort anwenden und im Profil speichern. Gäste haben kein Profil, für sie gilt sie in diesem Browser. */
export function chooseScheme(kind, me) {
  globalThis.ColorScheme.set(kind);
  if (!me || me.guest) return Promise.resolve();
  // Nacheinander: Bei schnellem Wechsel steht am Ende die letzte Wahl im Profil
  schemeTurn = schemeTurn.then(async () => {
    try {
      me.colorScheme = (await api('/api/auth/me', { method: 'PATCH', body: { colorScheme: kind } })).user.colorScheme;
    } catch (e) {
      if (globalThis.ColorScheme.kind === kind) globalThis.ColorScheme.set(me.colorScheme || 'auto');
      toast(e.message);
    }
  });
  return schemeTurn;
}

export const schemeItems = (me, done) => Object.entries(schemeNames()).map(([kind, label]) => ({ label, checked: globalThis.ColorScheme.kind === kind, onClick: async () => {
  await chooseScheme(kind, me);
  done?.();
} }));

/** Beim Laden einer Seite: Es gilt, was im Profil steht, auch wenn dieser Browser etwas anderes gemerkt hat. */
export function schemeFrom(me) {
  if (!me || me.guest) return;
  globalThis.ColorScheme.adopt(me);
  if (!me.colorScheme && globalThis.ColorScheme.old) api('/api/auth/me', { method: 'PATCH', quiet: true, body: { colorScheme: 'dark' } }).then(() => globalThis.ColorScheme.set('dark')).catch(() => {}); // Schalter aus der Zeit vor dem Profil
}

/* ---------------- Profil bearbeiten ---------------- */

export function openProfileDialog(me, onSaved) {
  let color = me.color;
  const err = errorBox();
  const display = h('input', { type: 'text', value: me.displayName || '', maxlength: 60, required: true, autocomplete: 'name' });
  // Extern verwaltete Konten: Adresse und Name kommen aus dem Verzeichnis
  const email = h('input', { type: 'email', value: me.email || '', placeholder: 'name@beispiel.de', autocomplete: 'email', disabled: me.external });
  const face = avatarPicker(me, err);
  // Ohne Mailserver lehnt der Server jede neue Adresse ab
  if (!me.external) api('/api/config', { quiet: true }).then((c) => {
    if (c.mailEnabled !== false || email.value !== (me.email || '')) return;
    email.disabled = true;
    if (!me.pendingEmail) status.textContent = T('Ohne Mailserver kann nur ein Administrator die E-Mail-Adresse ändern.');
  }).catch(() => {});
  const bio = h('input', { type: 'text', value: me.bio || '', maxlength: 160 });
  const status = me.external
    ? h('span', { class: 'field-hint' }, T('Wird vom Anmeldedienst deiner Organisation verwaltet.'))
    : me.pendingEmail
    ? h('span', { class: 'field-hint warn', id: 'pending-email' }, T`Änderung auf ${me.pendingEmail} wartet auf Bestätigung – bitte den Link in der E-Mail öffnen.`)
    : h('span', { class: 'field-hint' }, me.emailVerified && me.email ? T('✓ bestätigt. Eine neue Adresse wird erst nach Bestätigung übernommen.') : T('Für Einladungen und „Kennwort vergessen“.'));
  // Eigener Schritt: Speichern allein lässt die offene Änderung stehen
  const withdraw = me.external || !me.pendingEmail ? null : h('button', { type: 'button', class: 'btn small', id: 'withdraw-email', onclick: async () => {
    err.hide();
    try {
      const r = await api('/api/auth/me', { method: 'PATCH', body: { cancelEmailChange: true } });
      // In einem anderen Fenster kann sie inzwischen bestätigt worden sein
      const now = r.user.email || '';
      if (now === (me.email || '')) status.textContent = T('Die Änderung ist zurückgezogen. Es bleibt bei der bisherigen Adresse.');
      else {
        status.textContent = T`Die Änderung war schon bestätigt. Es gilt ${now}.`;
        email.value = now;
      }
      status.setAttribute('role', 'status');
      withdraw.remove();
      email.focus();
      onSaved && onSaved(r.user);
    } catch (ex) {
      err.show(ex.message);
    }
  } }, T('Änderung zurückziehen'));
  const notifyEmail = h('input', { type: 'checkbox', checked: me.notifyEmail !== false });
  const changeMail = h('select', {}, [['hour', T('höchstens stündlich je Board')], ['day', T('höchstens täglich je Board')], ['off', T('nie, nur in der Glocke')]].map(([k, l]) => h('option', { value: k, selected: (me.changeMail || 'day') === k }, l)));
  const notifyTasks = h('input', { type: 'checkbox', checked: me.notifyTasks !== false });
  const dueDays = h('select', {}, [['0', T('am selben Tag')], ['1', T('einen Tag vorher')], ['3', T('drei Tage vorher')], ['7', T('eine Woche vorher')], ['', T('nie')]].map(([k, l]) => h('option', { value: k, selected: String(me.dueDays ?? '') === k }, l)));
  notifyEmail.addEventListener('change', () => (changeMail.disabled = !notifyEmail.checked));
  changeMail.disabled = !notifyEmail.checked;
  const feedPresence = h('input', { type: 'checkbox', id: 'feed-presence', checked: me.feedPresence !== false });
  const shownScheme = globalThis.ColorScheme.kind;
  const scheme = h('select', { id: 'profile-scheme' }, Object.entries(schemeNames()).map(([k, l]) => h('option', { value: k, selected: k === shownScheme }, l)));
  const storage = h('p', { class: 'muted small' });
  const size = (n) => T`${(n / 1048576).toLocaleString(LOCALE, { maximumFractionDigits: 1 })} MB`;
  api('/api/auth/me/storage').then((s) => {
    storage.textContent = s.max ? T`Speicher für Dateien, Anhänge von Kommentaren, Aufzeichnungen und Bereichsvorlagen: ${size(s.used)} von ${size(s.max)} belegt.` : T`Speicher für Dateien, Anhänge von Kommentaren, Aufzeichnungen und Bereichsvorlagen: ${size(s.used)} belegt.`;
  }).catch(() => {});
  const form = h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    err.hide();
    const save = async (password) => {
      // Zuerst das Bild: Wird es abgelehnt, bleibt der Dialog mit allen Angaben offen
      await face.save();
      // Adresse und Erscheinungsbild nur mitschicken, wenn sie jemand geändert hat
      return api('/api/auth/me', { method: 'PATCH', body: { displayName: display.value, bio: bio.value, ...(email.value === (me.email || '') ? {} : { email: email.value }), color, notifyEmail: notifyEmail.checked, notifyTasks: notifyTasks.checked, dueDays: dueDays.value === '' ? null : Number(dueDays.value), changeMail: changeMail.value, feedPresence: feedPresence.checked, ...(scheme.value === shownScheme ? {} : { colorScheme: scheme.value }), password } });
    };
    const saved = (r) => {
      m.close();
      schemeFrom(r.user);
      toast(r.mailed ? T`Gespeichert – bitte bestätige die neue Adresse über den Link an ${email.value}` : T('Profil gespeichert'), r.mailed ? 6000 : 2200);
      onSaved && onSaved(r.user);
    };
    try {
      saved(await save());
    } catch (ex) {
      if (ex.code === 'password_required') return askPassword(T('E-Mail-Adresse ändern'), T`Die neue Adresse ${email.value} gilt, sobald du sie über den Link in der E-Mail bestätigt hast.`, save, saved);
      if (ex.code === 'reauth_sso') return confirmAtProvider();
      err.show(ex.message);
    }
  } },
  h('div', { class: 'profile-head' }, face.face,
    h('div', {}, h('b', {}, me.email || T('Keine E-Mail-Adresse hinterlegt')), h('div', { class: 'muted small' }, me.role === 'admin' ? T('Administrator') : T('Benutzer')), face.buttons)),
  h('label', {}, T('Name'), display, h('span', { class: 'field-hint' }, T('So sehen dich andere. Er muss nicht eindeutig sein.'))),
  h('label', {}, T('Kurzbeschreibung (optional)'), bio, h('span', { class: 'field-hint' }, T('Zum Beispiel deine Aufgabe oder Abteilung. Bild und Beschreibung sehen Konten, die ein Board mit dir teilen und dort mindestens kommentieren dürfen.'))),
  h('label', {}, T('E-Mail-Adresse'), email, status), withdraw,
  h('div', {}, h('div', { class: 'label' }, T('Farbe (Cursor & Avatar)')), colorPicker(color, (c) => (color = c))),
  h('label', {}, T('Erscheinungsbild'), scheme, h('span', { class: 'field-hint' }, T('Gilt auf allen Geräten, auf denen du angemeldet bist.'))),
  h('label', { class: 'check' }, notifyEmail, T('Benachrichtigungen auch per E-Mail erhalten')),
  h('span', { class: 'field-hint' }, T('Zu Beiträgen auf einem Board höchstens eine E-Mail alle zehn Minuten, und nur, wenn du gerade nicht dort bist. In der Glocke erscheinen die Hinweise immer. Teilt jemand ein Board mit dir, kann die Person dir unabhängig davon eine E-Mail schicken.')),
  h('label', { class: 'check' }, notifyTasks, T('Benachrichtigen, wenn mich jemand als zuständig einträgt')),
  h('label', {}, T('An fällige Aufgaben erinnern'), dueDays, h('span', { class: 'field-hint' }, T('Gesammelt einmal am Tag, für Karten, zugewiesene Kommentare und Tabellen mit eingeschalteter Erinnerung.'))),
  h('label', {}, T('E-Mail zu Änderungen an abonnierten Boards'), changeMail, h('span', { class: 'field-hint' }, T('Ein Board abonnierst du dort unter „Aktivität“ oder „Neuigkeiten“.'))),
  h('label', { class: 'check' }, feedPresence, T('Im Aktivitätsfeed mitzählen, wenn ich gerade auf einem Board bin')),
  h('span', { class: 'field-hint' }, T('Der Feed auf der Startseite ist nur da, wenn die Administration ihn einschaltet. Er nennt laufende Sitzungen auf gemeinsamen Boards, aber nie, wann oder wie lange jemand gearbeitet hat.')),
  storage,
  err.box,
  h('div', { class: 'form-actions' },
    h('button', { type: 'button', class: 'btn', onclick: () => { m.close(); openSecurityDialog(me, onSaved); } }, T('Sicherheit …')),
    h('span', { class: 'spacer' }),
    h('button', { type: 'submit', class: 'btn primary' }, T('Speichern'))));
  const m = modal(T('Profil'), form);
}

/* ---------------- Kennwort ---------------- */

export function openPasswordDialog() {
  const err = errorBox();
  const cur = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const pw = h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: minLength, maxlength: 256 });
  const pw2 = h('input', { type: 'password', autocomplete: 'new-password', required: true });
  const form = h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    err.hide();
    if (pw.value !== pw2.value) return err.show(T('Die Kennwörter stimmen nicht überein.'));
    try {
      await api('/api/auth/password', { method: 'POST', body: { current: cur.value, password: pw.value } });
      m.close();
      toast(T('Kennwort geändert – andere Geräte wurden abgemeldet'));
    } catch (ex) {
      err.show(ex.message);
    }
  } },
  h('input', { type: 'text', autocomplete: 'username', hidden: true, 'aria-hidden': 'true' }),
  h('label', {}, T('Aktuelles Kennwort'), cur),
  h('label', {}, T('Neues Kennwort'), pw), passwordMeter(pw, minLength),
  h('label', {}, T('Neues Kennwort wiederholen'), pw2),
  err.box,
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Kennwort ändern'))));
  const m = modal(T('Kennwort ändern'), form);
  setTimeout(() => cur.focus(), 0);
}

/* ---------------- Sicherheit: Zwei-Faktor & Geräte ---------------- */

function shortAgent(ua) {
  ua = String(ua || '');
  const browser = /Edg\//.test(ua) ? T('Edge') : /Firefox\//.test(ua) ? T('Firefox') : /Chrome\//.test(ua) ? T('Chrome') : /Safari\//.test(ua) ? T('Safari') : T('Browser');
  const os = /Windows/.test(ua) ? T('Windows') : /Android/.test(ua) ? T('Android') : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? T('Linux') : '';
  return os ? T`${browser} unter ${os}` : browser;
}

function showRecoveryCodes(codes) {
  const text = codes.join('\n');
  const m = onceDialog(T('Wiederherstellungscodes'), h('div', { class: 'form' },
    h('p', {}, T('Bewahre diese Codes sicher auf (z. B. ausgedruckt oder im Passwortmanager). Jeder Code funktioniert genau einmal, falls du keinen Zugriff auf deine Authenticator-App hast.')),
    h('pre', { class: 'codes' }, text),
    h('div', { class: 'form-actions' },
      h('button', { type: 'button', class: 'btn', onclick: async () => {
        try {
          await navigator.clipboard.writeText(text);
          m.keep();
          toast(T('Codes kopiert'));
        } catch {
          toast(T('Kopieren nicht möglich – bitte manuell markieren'));
        }
      } }, T('Kopieren')),
      h('button', { type: 'button', class: 'btn primary', onclick: () => m.close() }, T('Codes sind gesichert')))), T('Die Codes werden nur dieses eine Mal angezeigt.'));
}

export async function openSecurityDialog(me, onSaved) {
  const body = h('div', { class: 'form security' });
  const m = modal(T('Sicherheit'), body);

  async function render() {
    const [{ user, recoveryCodesLeft, mfaRequired, mfaForAll, adminResting }, sessions, tokens] = await Promise.all([api('/api/auth/me'), api('/api/auth/sessions'), apiTokensSection(render)]);
    body.innerHTML = '';

    // Zwei-Faktor
    const mfaBox = h('section', { class: 'sec-block' }, h('h3', {}, T('Zwei-Faktor-Anmeldung')));
    if (user.external && user.mfa) {
      mfaBox.append(h('p', {}, h('span', { class: 'pill ok' }, T('Aktiv')), T(' Dein Kennwort wird beim Anmeldedienst deiner Organisation verwaltet. Zurücksetzen kann den zweiten Faktor die Administration.')));
    } else if (user.mfa) {
      mfaBox.append(
        h('p', {}, h('span', { class: 'pill ok' }, T('Aktiv')), recoveryCodesLeft === 1 ? T(' Bei der Anmeldung wird zusätzlich ein Code aus deiner Authenticator-App abgefragt. Noch 1 Wiederherstellungscode übrig.') : T` Bei der Anmeldung wird zusätzlich ein Code aus deiner Authenticator-App abgefragt. Noch ${recoveryCodesLeft} Wiederherstellungscodes übrig.`),
        h('div', { class: 'row wrap' },
          h('button', { type: 'button', class: 'btn small', onclick: () => askPassword(T('Neue Wiederherstellungscodes'), T('Die bisherigen Codes werden ungültig.'), async (password) => {
            const r = await api('/api/auth/2fa/recovery-codes', { method: 'POST', body: { password } });
            showRecoveryCodes(r.recoveryCodes);
            render();
          }) }, T('Neue Wiederherstellungscodes')),
          h('button', { type: 'button', class: 'btn small danger', onclick: () => askPassword(T('Zwei-Faktor-Anmeldung ausschalten'), mfaForAll ? T('Achtung: Die Zwei-Faktor-Anmeldung ist vorgeschrieben. Ohne sie kannst du vibeboard erst weiter benutzen, wenn du sie neu eingerichtet hast.') : mfaRequired ? T('Achtung: Für Administratoren ist die Zwei-Faktor-Anmeldung vorgeschrieben – ohne sie ruhen deine Administratorrechte.') : T('Dein Konto ist danach nur noch durch das Kennwort geschützt.'), async (password) => {
            await api('/api/auth/2fa/disable', { method: 'POST', body: { password } });
            toast(T('Zwei-Faktor-Anmeldung ausgeschaltet'));
            render();
          }) }, T('Ausschalten'))));
    } else {
      mfaBox.append(
        h('p', {}, mfaRequired ? h('b', {}, T('Für Administratoren vorgeschrieben. ')) : null, adminResting ? T('Deine Administratorrechte ruhen, bis du sie eingerichtet hast. ') : null,
          T('Schützt dein Konto zusätzlich mit einem Code aus einer Authenticator-App (z. B. Aegis, FreeOTP, 2FAS, Google oder Microsoft Authenticator).')),
        h('button', { type: 'button', class: 'btn primary small', onclick: () => (user.external ? setupMfa(render) : askPassword(T('Zwei-Faktor-Anmeldung einrichten'), T('Danach zeigen wir dir den QR-Code für deine Authenticator-App.'), (password) => setupMfa(render, password))) }, T('Einrichten')));
    }
    body.append(mfaBox);

    // Geräte
    const list = h('div', { class: 'sessions' }, sessions.map((s) => h('div', { class: 'session' },
      h('div', {}, h('b', {}, shortAgent(s.userAgent)), s.current ? h('span', { class: 'pill accent' }, T('dieses Gerät')) : null,
        h('div', { class: 'muted small', title: T`angemeldet ${fmtDate(s.createdAt)}` }, T`zuletzt aktiv ${relTime(new Date(s.lastSeenAt).getTime())}${s.ip ? ' · ' + s.ip : ''}`)),
      s.current ? null : h('button', { type: 'button', class: 'btn small', onclick: async () => {
        await api('/api/auth/sessions/' + s.id, { method: 'DELETE' });
        toast(T('Gerät abgemeldet'));
        render();
      } }, T('Abmelden')))));
    body.append(h('section', { class: 'sec-block' }, h('h3', {}, T('Angemeldete Geräte')), list,
      sessions.length > 1 ? h('button', { type: 'button', class: 'btn small', onclick: async () => {
        if (!(await confirmDialog(T('Andere Geräte abmelden'), T('Alle anderen Sitzungen werden beendet.'), T('Abmelden')))) return;
        await api('/api/auth/sessions/revoke-others', { method: 'POST' });
        toast(T('Andere Geräte abgemeldet'));
        render();
      } }, T('Alle anderen Geräte abmelden')) : null));

    if (tokens) body.append(tokens);

    if (!user.external) body.append(h('section', { class: 'sec-block' }, h('h3', {}, T('Kennwort')),
      h('button', { type: 'button', class: 'btn small', onclick: () => openPasswordDialog() }, T('Kennwort ändern'))));
    onSaved && onSaved(user);
  }

  async function setupMfa(done, password) {
    let data;
    try {
      data = await api('/api/auth/2fa/setup', { method: 'POST', body: { password } });
    } catch (ex) {
      if (ex.code === 'reauth_sso') return confirmAtProvider();
      if (password !== undefined) throw ex; // zeigt die Kennwortabfrage selbst an
      return toast(ex.message);
    }
    const err = errorBox();
    const qr = h('div', { class: 'qr' });
    qr.innerHTML = data.qr; // vom Server erzeugtes SVG, enthält nur Rechtecke
    const code = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', required: true, maxlength: 6, pattern: '[0-9]{6}', placeholder: '123456' });
    const f = h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      try {
        const r = await api('/api/auth/2fa/enable', { method: 'POST', body: { code: code.value } });
        mm.close();
        toast(T('Zwei-Faktor-Anmeldung aktiviert'));
        showRecoveryCodes(r.recoveryCodes);
        done();
      } catch (ex) {
        err.show(ex.message);
        code.select();
      }
    } },
    h('p', {}, T('1. Scanne den QR-Code mit deiner Authenticator-App.')), qr,
    h('details', {}, h('summary', {}, T('QR-Code lässt sich nicht scannen?')),
      h('p', { class: 'small' }, T('Gib diesen Schlüssel manuell ein (zeitbasiert, 6 Ziffern, 30 Sekunden):')),
      h('code', { class: 'secret' }, data.secret.replace(/(.{4})/g, '$1 ').trim()),
      h('p', { class: 'small' }, h('a', { href: data.otpauth }, T('Direkt in der App öffnen (auf dem Smartphone)')))),
    h('label', {}, T('2. Code aus der App eingeben'), code), err.box,
    h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => mm.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Aktivieren'))));
    const mm = modal(T('Zwei-Faktor-Anmeldung einrichten'), f);
    setTimeout(() => code.focus(), 0);
  }

  try {
    await render();
  } catch (ex) {
    m.close();
    toast(ex.message);
  }
}

// Menüeinträge für das Benutzermenü
export function accountMenuItems(me, onSaved) {
  // Gäste haben kein Profil – nur Abmelden (Gastzugang beenden)
  if (me.guest) {
    return [
      { header: T`${me.displayName} (Gast)` },
      { label: T`Gastzugang gültig bis ${new Date(me.guestExpiresAt).toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' })}`, disabled: true },
      '-',
      { label: T('Gastzugang beenden'), icon: 'close', onClick: logout },
    ];
  }
  return [
    { header: me.displayName + (me.email ? ` · ${me.email}` : '') },
    { label: T('Profil bearbeiten'), icon: 'users', onClick: () => openProfileDialog(me, onSaved) },
    { label: T('Sicherheit & Geräte'), icon: 'lock', onClick: () => openSecurityDialog(me, onSaved) },
    { label: T('Chat-Anbindung (Webhooks)'), icon: 'bell', disabled: !webhooks, hint: webhooks ? null : T('abgeschaltet'), onClick: () => import('./webhooks-ui.js').then((m) => m.openWebhooks()) },
    // nur, wenn der Browser die Installation anbietet (siehe pwa.js)
    globalThis.vibeboardInstall ? { label: T('App installieren'), icon: 'install', onClick: () => globalThis.vibeboardInstall() } : null,
    { label: T('Alle Boards'), icon: 'home', onClick: () => (location.href = '/') },
    help ? { label: help.label, icon: 'help', onClick: () => openLink(help.url) } : null,
    me.role === 'admin' ? { label: T('Administration'), icon: 'settings', onClick: () => (location.href = '/admin') } : null,
    '-',
    { label: T('Abmelden'), icon: 'close', onClick: logout },
  ].filter(Boolean);
}
