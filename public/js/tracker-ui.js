// Board mit Jira oder Azure DevOps verbinden
import { T } from './i18n.js';
import { h, api, toast, modal, relTime } from './util.js';
import { app } from './core.js';

const base = () => `/api/boards/${encodeURIComponent(app.boardId)}/tracker`;
const EXAMPLE = { jira: 'project = VB AND statusCategory != Done', azure: "SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.State] <> 'Closed'" };

async function syncNow() {
  try {
    const r = await api(`${base()}/sync`, { method: 'POST' });
    if (!r.result) return toast(T('Der Abgleich läuft bereits.'));
    const { created, updated, pushed, conflicts, warnings = [] } = r.result;
    const text = T`Abgeglichen: ${created} neu, ${updated} aktualisiert, ${pushed} gesendet${conflicts ? T`, ${conflicts} Konflikte (Ticket gewinnt)` : ''}`;
    if (!warnings.length) return toast(text, 6000);
    const m = modal(T('Hinweise zum Abgleich'), h('div', { class: 'form' }, h('p', {}, text), h('ul', {}, warnings.slice(0, 100).map((w) => h('li', {}, w))),
      h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn primary', onclick: () => m.close() }, T('Schließen')))));
  } catch (e) {
    toast(e.message, 6000);
  }
}

const lastSync = (link) => [
  h('p', { class: 'muted' }, link.lastSync ? T`Zuletzt abgeglichen ${relTime(link.lastSync)}.` : T('Noch nicht abgeglichen.')),
  link.approved ? null : h('p', { class: 'notice warn' }, T('Diese Verknüpfung ruht, bis die Administration sie freigibt.')),
  link.conflicts ? h('p', { class: 'notice warn' }, link.conflicts === 1 ? T('Beim automatischen Abgleich gab es einen Konflikt. Das Ticket hat gewonnen.') : T`Beim automatischen Abgleich gab es ${link.conflicts} Konflikte. Das Ticket hat gewonnen.`) : null,
  link.lastError ? h('p', { class: 'notice warn' }, link.lastError) : null,
];

const linkButtons = (close) => [
  h('button', { type: 'button', class: 'btn danger', onclick: async () => {
    try {
      await api(base(), { method: 'DELETE' });
    } catch (ex) {
      return toast(ex.message);
    }
    close();
    toast(T('Verbindung gelöst. Die Karten bleiben auf dem Board.'));
  } }, T('Verbindung lösen')),
  h('button', { type: 'button', class: 'btn', onclick: () => {
    close();
    syncNow();
  } }, T('Jetzt abgleichen')),
];

// Ohne Administrationsrechte: Stand der Verbindung, abgleichen und lösen
function linkedInfo(link) {
  if (!link) return toast(T('Dieses Board ist nicht verbunden. Verbinden kann es nur die Administration.'), 6000);
  const m = modal(T('Jira / Azure DevOps'), h('div', { class: 'form' },
    h('p', {}, `${link.name} (${link.kind === 'azure' ? 'Azure DevOps' : 'Jira'})`),
    ...lastSync(link),
    h('p', { class: 'muted small' }, T('Abfrage und Projekt legt die Administration fest.')),
    h('div', { class: 'form-actions' }, ...linkButtons(() => m.close()))));
}

app.on('openTracker', async () => {
  let info;
  try {
    info = await api(base());
  } catch (e) {
    return toast(e.message, 5000);
  }
  const { connections, link, canLink } = info;
  if (!canLink) return linkedInfo(link);
  if (!connections.length) return toast(T('Es gibt noch keine Verbindung. Eine Administratorin oder ein Administrator kann sie unter „Anbindungen“ einrichten.'), 6000);
  const conn = h('select', {}, connections.map((c) => h('option', { value: c.id, selected: link && link.connectionId === c.id }, `${c.name} (${c.kind === 'azure' ? 'Azure DevOps' : 'Jira'})`)));
  const query = h('textarea', { rows: 3, spellcheck: 'false', required: true }, link ? link.query : '');
  const project = h('input', { type: 'text', value: link ? link.project : '' });
  const kindOf = () => connections.find((c) => c.id === conn.value)?.kind;
  const hint = h('span', { class: 'field-hint' });
  const paint = () => (hint.textContent = T`Beispiel: ${EXAMPLE[kindOf()]}`);
  conn.addEventListener('change', paint);
  paint();
  const err = h('div', { class: 'form-error hidden', role: 'alert' });
  const form = h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    try {
      await api(base(), { method: 'PUT', body: { connectionId: conn.value, query: query.value, project: project.value } });
      m.close();
      syncNow();
    } catch (ex) {
      err.textContent = ex.message;
      err.classList.remove('hidden');
    }
  } },
  ...(link ? lastSync(link) : []),
  h('label', {}, T('Verbindung'), conn),
  h('label', {}, T('Abfrage (JQL oder WIQL)'), query, hint),
  h('label', {}, T('Projekt (für neue Tickets, bei Azure DevOps immer nötig)'), project),
  h('p', { class: 'muted small' }, T('Der Abgleich läuft alle fünf Minuten: Treffer werden zu Karten, Änderungen gehen in beide Richtungen. Zuständige Personen kommen nur aus dem Ticket. Ändern sich Karte und Ticket gleichzeitig, gewinnt das Ticket.')),
  err,
  h('div', { class: 'form-actions' },
    ...(link ? linkButtons(() => m.close()) : []),
    h('span', { class: 'spacer' }),
    h('button', { type: 'submit', class: 'btn primary' }, T('Speichern und abgleichen'))));
  const m = modal(T('Jira / Azure DevOps'), form);
});

app.on('ctxItems', (items, sel, { one }) => {
  if (!one || one.type !== 'card' || one.ext || app.guest || app.viewOnly) return;
  items.push({ label: T('Als Ticket anlegen'), icon: 'upload', onClick: async () => {
    try {
      const r = await api(`${base()}/issue`, { method: 'POST', body: { elementId: one.id } });
      toast(T`Ticket ${r.id} angelegt`);
    } catch (e) {
      toast(e.message, 6000);
    }
  } });
});
