// Administration: Teams, in die Personen mit einer bestimmten E-Mail-Domain von selbst aufgenommen werden
import { T } from './i18n.js';
import { h, append, api, confirmDialog } from './util.js';

export async function teamDomainsSection() {
  const box = h('div', { class: 'team-domains' });
  const render = ({ domains, teams }) => {
    const err = h('div', { class: 'form-error hidden', role: 'alert' });
    const team = h('select', { required: true }, h('option', { value: '' }, T('Team wählen …')), teams.map((t) => h('option', { value: t.id }, t.members === 1 ? T`${t.name} (1 Mitglied)` : T`${t.name} (${t.members} Mitglieder)`)));
    const domain = h('input', { type: 'text', required: true, maxlength: 253, placeholder: 'firma.example', spellcheck: 'false', autocapitalize: 'none' });
    const add = async (allowPublic) => {
      err.classList.add('hidden');
      try {
        render(await api('/api/admin/team-domains', { method: 'POST', body: { teamId: team.value, domain: domain.value, allowPublic } }));
      } catch (e) {
        if (e.code === 'public_domain' && !allowPublic) {
          if (await confirmDialog(T('Öffentlicher E-Mail-Anbieter'), T`Bei ${domain.value.trim()} kann sich jede Person eine Adresse einrichten. Wer sich hier registrieren darf, kommt damit in das Team und sieht dessen Boards.`, T('Trotzdem zuordnen'), true)) await add(true);
          return;
        }
        err.textContent = e.message;
        err.classList.remove('hidden');
      }
    };
    box.innerHTML = '';
    append(box,
      h('p', { class: 'muted' }, T('Wer sich mit einer bestätigten Adresse dieser Domain anmeldet, wird Mitglied des Teams, auch mit einem bestehenden Konto. Unterdomains zählen nicht mit, trage sie einzeln ein.')),
      h('p', { class: 'muted small' }, T('Vergeben wird immer die einfache Mitgliedsrolle. Wer das Team verlässt oder entfernt wird, kommt nicht von selbst zurück. Wer die Adresse wechselt oder wessen Domain du hier löschst, bleibt Mitglied, bis jemand die Person entfernt. Adressen, die du selbst bei einem Konto einträgst, gelten als bestätigt.')),
      h('p', { class: 'muted small' }, T('Als bestätigt gelten auch Adressen aus dem Anmeldedienst und die von Konten aus der Zeit vor Version 3.0.0, die ihre Adresse nie bestätigen mussten. Prüfe solche Konten in der Benutzerverwaltung, bevor du eine Domain zuordnest.')),
      domains.length ? h('table', { class: 'admin-table' }, h('tbody', {}, domains.map((d) => h('tr', {},
        h('td', {}, d.domain, d.publicProvider ? h('span', { class: 'pill warn' }, T('öffentlicher Anbieter')) : null), h('td', {}, d.team),
        h('td', { class: 'actions' }, h('button', { type: 'button', class: 'btn small danger', 'aria-label': T`${d.domain} von „${d.team}“ lösen`, onclick: async () => {
          render(await api(`/api/admin/team-domains/${d.teamId}/${encodeURIComponent(d.domain)}`, { method: 'DELETE' }));
        } }, T('Entfernen'))))))) : h('p', { class: 'muted' }, T('Noch keine Domain zugeordnet.')),
      teams.length ? h('form', { class: 'form admin-form', id: 'team-domain-form', onsubmit: (e) => {
        e.preventDefault();
        return add(false);
      } }, h('label', {}, T('E-Mail-Domain'), domain), h('label', {}, T('Team'), team), err, h('div', { class: 'form-actions start' }, h('button', { type: 'submit', class: 'btn' }, T('Domain zuordnen')))) : h('p', { class: 'muted' }, T('Lege zuerst auf der Startseite ein Team an.')));
  };
  render(await api('/api/admin/team-domains'));
  return box;
}
