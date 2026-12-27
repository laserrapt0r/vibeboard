// Dateien aus Nextcloud und WebDAV: eigenes Konto verbinden, Ordner ansehen, eine Datei als Kopie auf das Board legen. Alles läuft über den eigenen
// Server (lib/cloud-files.js): Der Browser spricht nie mit der Cloud und bekommt nie Zugangsdaten zu sehen.
import { T } from './i18n.js';
import { api, h, ICONS, modal, confirmDialog, toast, fmtDate } from './util.js';
import { app, insertImageFile } from './core.js';
import { fileSize } from './render.js';
import { openLink } from './open-link.js';

const CHECK_MS = 3000;

app.on('openCloudFiles', async (at = null) => {
  if (app.viewOnly || !app.features?.cloudFiles) return;
  const status = h('p', { class: 'muted', role: 'status' });
  const pick = h('select', { 'aria-label': T('Server') });
  const head = h('div', { class: 'row wrap cloud-head' }), area = h('div', { class: 'cloud-area' });
  const box = h('div', { class: 'form cloud-files' }, head, status, area);
  const m = modal(T('Datei aus Nextcloud oder WebDAV'), box, { wide: true });
  const open = () => box.isConnected;
  const url = (s, rest = '') => `/api/cloud/${encodeURIComponent(s.id)}${rest}`;
  let servers = [], now = null, run = 0, busy = false;

  const failed = (e) => {
    status.textContent = e.message;
    if (e.code === 'cloud_reconnect' && now) {
      now.connected = false;
      show(e.message);
    }
  };

  async function take(path) {
    if (busy) return;
    busy = true;
    status.textContent = T('Die Datei wird geladen und geprüft …');
    try {
      const r = await api(`/api/boards/${encodeURIComponent(app.boardId)}/cloud-import`, { method: 'POST', body: { server: now.id, path } });
      if (open()) m.close();
      if (r.kind === 'file') app.emit('fileStored', r, at);
      else if (app.viewOnly) toast(T('Das Bild liegt nicht auf dem Board: Das Bearbeiten ist gerade gesperrt.'), 7000);
      else await insertImageFile(new File([Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0))], r.name, { type: 'image/' + r.type }), at);
    } catch (e) {
      if (open()) failed(e);
      else toast(e.message, 6000);
    } finally {
      busy = false;
    }
  }

  async function folder(path) {
    const mine = ++run;
    status.textContent = T('Ordner wird geladen …');
    let r;
    try {
      r = await api(url(now, '/list'), { method: 'POST', body: { path } });
    } catch (e) {
      if (mine === run && open()) failed(e);
      return;
    }
    if (mine !== run || !open()) return;
    const list = r.entries.sort((a, b) => b.folder - a.folder || a.name.localeCompare(b.name, undefined, { numeric: true }));
    status.textContent = [r.more ? T('Der Ordner enthält sehr viele Dateien, gezeigt wird nur ein Teil.') : list.length || r.skipped ? '' : T('Dieser Ordner ist leer.'),
      r.skipped === 1 ? T('Ein Eintrag lässt sich nicht anzeigen: Sein Name ist hier nicht erlaubt oder die Angabe des Servers unbrauchbar.') : r.skipped ? T`${r.skipped} Einträge lassen sich nicht anzeigen: Ihre Namen sind hier nicht erlaubt oder die Angaben des Servers unbrauchbar.` : ''].filter(Boolean).join(' ');
    const crumbs = h('nav', { class: 'cloud-path', 'aria-label': T('Pfad') }, [now.name, ...path].flatMap((name, i) => [
      i ? h('span', { 'aria-hidden': 'true' }, '/') : null,
      i === path.length ? h('b', { 'aria-current': 'page' }, name) : h('button', { type: 'button', class: 'btn small', onclick: () => folder(path.slice(0, i)) }, name),
    ]));
    const rows = h('ul', { class: 'cloud-list' }, list.map((f) => h('li', {}, h('button', { type: 'button', class: 'cloud-row', onclick: () => (f.folder ? folder([...path, f.name]) : take([...path, f.name])) },
      h('span', { class: 'cloud-icon', 'aria-hidden': 'true', html: f.folder ? ICONS.folder : ICONS.file }), h('span', { class: 'cloud-name' }, f.name),
      h('span', { class: 'muted small' }, f.folder ? T('Ordner') : [f.size === null ? '' : fileSize(f.size), f.modified ? fmtDate(f.modified) : ''].filter(Boolean).join(' · '))))));
    area.replaceChildren(crumbs, rows);
    if (path.length) rows.querySelector('button')?.focus();
  }

  // Bei Nextcloud im Browser anmelden: Die Seite öffnet die Person selbst, danach fragt der Server nach
  async function signIn() {
    const mine = ++run, server = now;
    try {
      const { url: page } = await api(url(server, '/login'), { method: 'POST', body: {} });
      if (mine !== run || !open()) return;
      status.textContent = T('Warten auf die Anmeldung …');
      area.replaceChildren(h('p', {}, T('Melde dich auf der Seite deiner Nextcloud an und erlaube dort den Zugriff. Dieses Fenster geht danach von selbst weiter.')),
        h('div', { class: 'form-actions start' }, h('button', { type: 'button', class: 'btn primary', id: 'cloud-open', onclick: () => openLink(page) }, T('Anmeldeseite öffnen')), h('button', { type: 'button', class: 'btn', onclick: () => show() }, T('Abbrechen'))));
      area.querySelector('#cloud-open').focus();
      let failed = 0;
      while (mine === run && open()) {
        await new Promise((r) => setTimeout(r, CHECK_MS));
        if (mine !== run || !open()) return;
        const { connected } = await api(url(server, '/login/check'), { method: 'POST', body: {}, quiet: true }).then((r) => {
          failed = 0;
          return r;
        }, (e) => {
          // Kurze Störung: Die Anmeldung läuft bei der Nextcloud weiter, also noch einmal fragen
          if (e.code === 'auth' || (e.status && e.status !== 429 && e.status < 500) || ++failed > 5) throw e;
          return {};
        });
        if (connected && mine === run) return void await load();
      }
    } catch (e) {
      if (mine === run && open()) show(e.message, true);
    }
  }

  function connectForm(manual) {
    const login = h('input', { type: 'text', required: true, maxlength: 255, autocomplete: 'off', spellcheck: 'false' });
    const password = h('input', { type: 'password', required: true, maxlength: 500, autocomplete: 'off' });
    const form = h('form', { class: 'form', id: 'cloud-connect', onsubmit: async (e) => {
      e.preventDefault();
      const mine = ++run;
      status.textContent = T('Verbindung wird geprüft …');
      try {
        await api(url(now, '/connect'), { method: 'POST', body: { login: login.value, password: password.value } });
        if (open() && mine === run) await load();
      } catch (ex) {
        if (open() && mine === run) status.textContent = ex.message;
      }
    } },
    h('label', {}, T('Benutzername'), login),
    h('label', {}, now.kind === 'nextcloud' ? T('App-Kennwort') : T('Kennwort (wenn möglich ein eigenes für Anwendungen)'), password, now.kind === 'nextcloud' ? h('span', { class: 'field-hint' }, T('Zu erstellen in deiner Nextcloud unter Einstellungen → Sicherheit. Nimm nicht dein eigentliches Kennwort.')) : null),
    h('div', { class: 'form-actions start' }, h('button', { type: 'submit', class: 'btn primary' }, T('Verbinden'))));
    if (now.kind !== 'nextcloud') return [form];
    return [h('div', { class: 'form-actions start' }, h('button', { type: 'button', class: 'btn primary', id: 'cloud-signin', onclick: signIn }, T('Bei Nextcloud anmelden'))),
      h('details', { open: manual }, h('summary', {}, T('Stattdessen ein App-Kennwort eingeben')), form)];
  }

  function show(message = '', manual = false) {
    run++;
    status.textContent = message;
    head.replaceChildren(...(servers.length > 1 ? [pick] : [h('b', {}, now.name)]), h('span', { class: 'spacer' }), ...(now.connected ? [h('span', { class: 'muted small' }, T`Verbunden als ${now.login}`), h('button', { type: 'button', class: 'btn small', id: 'cloud-disconnect', onclick: async () => {
      const server = now;
      if (!(await confirmDialog(T('Verbindung trennen'), T('Die gespeicherten Zugangsdaten werden gelöscht. Dateien, die schon auf Boards liegen, bleiben. Ein selbst eingegebenes App-Kennwort gilt weiter, bis du es dort löschst.'), T('Trennen'), true))) return;
      await api(url(server), { method: 'DELETE' }).catch((e) => toast(e.message));
      if (open()) await load();
    } }, T('Trennen'))] : []));
    if (now.connected) return void folder([]);
    area.replaceChildren(h('p', {}, T('Verbinde dein eigenes Konto, um Dateien daraus auszuwählen. Die Zugangsdaten werden verschlüsselt gespeichert und nur für das Lesen deiner Dateien benutzt. Andere Personen sehen weder dein Konto noch deine Ordner.')), ...connectForm(manual));
    return undefined;
  }

  async function load() {
    const mine = ++run;
    status.textContent = T('Lädt …');
    try {
      ({ servers } = await api('/api/cloud'));
    } catch (e) {
      status.textContent = e.message;
      return;
    }
    if (mine !== run || !open()) return;
    if (!servers.length) {
      status.textContent = T('Die Administration hat noch keinen Server eingetragen.');
      return;
    }
    const wanted = now?.id;
    now = servers.find((s) => s.id === wanted) || servers.find((s) => s.connected) || servers[0];
    pick.replaceChildren(...servers.map((s) => h('option', { value: s.id, selected: s === now }, s.name)));
    show();
  }
  pick.addEventListener('change', () => {
    now = servers.find((s) => s.id === pick.value);
    show();
  });
  await load();
});
