// Einladungslinks eines Teams, für die Team-Verwaltung im Teamdialog
import { T, LOCALE } from './i18n.js';
import { h, append, api, toast, confirmDialog } from './util.js';

const when = (ts) => new Date(ts).toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' });

/** Link aus einem Feld kopieren. Geht das nicht (ohne HTTPS fehlt die Zwischenablage ganz), bleibt er markiert. */
export async function copyLink(field, done = T('Link kopiert')) {
  try {
    await navigator.clipboard.writeText(field.value);
    toast(done);
  } catch {
    field.select();
    toast(T('Kopieren nicht möglich – bitte manuell markieren'), 4000);
  }
}

export function teamLinksSection(teamId, teamName) {
  const box = h('div', { class: 'team-links' });
  let fresh = null; // gerade erzeugter Link, nur jetzt im Klartext bekannt
  const chosen = { days: 7, uses: 25 };

  const render = async () => {
    const { links } = await api(`/api/teams/${teamId}/links`);
    const days = h('select', { 'aria-label': T('Gültigkeit'), onchange: (e) => (chosen.days = Number(e.target.value)) }, [[1, T('1 Tag')], [7, T('7 Tage')], [30, T('30 Tage')], [90, T('90 Tage')]].map(([v, l]) => h('option', { value: v, selected: v === chosen.days }, l)));
    const uses = h('input', { type: 'number', min: 1, max: 500, value: chosen.uses, required: true, oninput: (e) => (chosen.uses = e.target.value), 'aria-label': T('Höchstzahl der Beitritte') });
    box.innerHTML = '';
    const field = fresh && h('input', { type: 'text', readonly: true, value: fresh, class: 'team-link-url', 'aria-label': T('Einladungslink'), onfocus: (e) => e.target.select() });
    append(box,
      h('div', { class: 'label' }, T('Einladungslink')),
      h('p', { class: 'muted small' }, T`Wer ein Konto hat und den Link kennt, kann „${teamName}“ als Mitglied beitreten. Gib ihn nur an Personen weiter, die die Boards des Teams sehen dürfen.`),
      field ? h('div', { class: 'copy-row' }, field, h('button', { type: 'button', class: 'btn', onclick: async () => {
        field.select();
        await copyLink(field);
      } }, T('Kopieren'))) : null,
      field ? h('p', { class: 'muted small' }, T('Der Link wird nur jetzt angezeigt.')) : null,
      h('form', { class: 'invite-row', onsubmit: async (e) => {
        e.preventDefault();
        const r = await api(`/api/teams/${teamId}/links`, { method: 'POST', body: { days: Number(days.value), maxUses: Number(uses.value) } });
        fresh = location.origin + r.path;
        await render();
        box.querySelector('.team-link-url')?.focus();
      } }, h('label', {}, T('Gültigkeit'), days), h('label', {}, T('Beitritte höchstens'), uses), h('button', { type: 'submit', class: 'btn' }, T('Link erstellen'))),
      links.length ? h('div', { class: 'members' }, links.map((l) => h('div', { class: 'member', 'data-link': l.id },
        h('div', { class: 'member-name' },
          h('b', {}, l.valid ? T`gültig bis ${when(l.expiresAt)}` : T('nicht mehr gültig')),
          h('span', { class: 'muted small' }, T`${l.uses} von ${l.maxUses} Beitritten` + (l.createdBy ? ' · ' + T`erstellt von ${l.createdBy}` : ''))),
        h('button', { type: 'button', class: 'btn small', onclick: async () => {
          if (l.valid && !(await confirmDialog(T('Link sperren'), T('Über diesen Link kann danach niemand mehr beitreten. Wer schon beigetreten ist, bleibt im Team.'), T('Sperren'), true))) return;
          await api(`/api/teams/${teamId}/links/${l.id}`, { method: 'DELETE' });
          fresh = null;
          await render();
        } }, l.valid ? T('Sperren') : T('Entfernen'))))) : null);
  };
  render().catch((e) => (box.textContent = e.message));
  // Nach Änderungen im Teamdialog: neuer Name, aktuelle Zahlen. Schlägt das fehl, bleibt der gerade gezeigte Link stehen.
  box.refresh = (name) => {
    teamName = name;
    render().catch(() => {});
  };
  return box;
}
