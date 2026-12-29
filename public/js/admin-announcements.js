// Administration: Ankündigungen schreiben, planen, beenden
import { T, LOCALE } from './i18n.js';
import { h, api, toast, modal, confirmDialog } from './util.js';

const API = '/api/admin/announcements';
const LEVEL = { info: T('Hinweis'), warn: T('Wichtig'), urgent: T('Dringend') };
const STATE = { draft: [T('Entwurf'), 'off'], planned: [T('Geplant'), 'warn'], active: [T('Läuft'), 'ok'], ended: [T('Beendet'), 'off'] };
const when = (d) => new Date(d).toLocaleString(LOCALE, { dateStyle: 'medium', timeStyle: 'short' });
// Wert für datetime-local in der Zeitzone des Browsers
const local = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export async function announcementsSection() {
  const box = h('div', { id: 'announcements-admin' });

  function edit(a, teams) {
    const text = h('textarea', { rows: 4, maxlength: 1000, required: true }, a?.text || '');
    const level = h('select', {}, Object.entries(LEVEL).map(([v, l]) => h('option', { value: v, selected: v === (a?.level || 'info') }, l)));
    const label = h('input', { type: 'text', maxlength: 40, value: a?.linkLabel || '' }), url = h('input', { type: 'url', maxlength: 500, placeholder: 'https://', value: a?.linkUrl || '' });
    const from = h('input', { type: 'datetime-local', value: a ? local(new Date(a.startsAt)) : '' });
    const to = h('input', { type: 'datetime-local', required: true, value: local(a ? new Date(a.endsAt) : new Date(Date.now() + 7 * 86400000)) });
    const all = h('input', { type: 'radio', name: 'announce-for', checked: a ? a.forAll : true }), some = h('input', { type: 'radio', name: 'announce-for', checked: a ? !a.forAll : false, disabled: !teams.length });
    const picks = teams.map((t) => h('input', { type: 'checkbox', value: t.id, checked: !!a?.teamIds.includes(t.id) }));
    const list = h('div', { class: 'announce-teams', role: 'group', 'aria-label': T('Teams') }, teams.map((t, i) => h('label', { class: 'check' }, picks[i], t.name)));
    const swap = () => list.classList.toggle('hidden', !some.checked);
    all.onchange = some.onchange = swap;
    swap();
    const err = h('div', { class: 'form-error hidden', role: 'alert' });
    const save = async (draft) => {
      err.classList.add('hidden');
      try {
        const body = { text: text.value, level: level.value, linkLabel: label.value, linkUrl: url.value, startsAt: from.value ? new Date(from.value).toISOString() : null, endsAt: to.value ? new Date(to.value).toISOString() : null,
          forAll: all.checked, teamIds: picks.filter((p) => p.checked).map((p) => p.value), draft };
        await api(a ? `${API}/${a.id}` : API, { method: a ? 'PUT' : 'POST', body });
        m.close();
        toast(draft ? T('Entwurf gespeichert') : T('Ankündigung gespeichert'));
        await load();
      } catch (e) {
        err.textContent = e.message;
        err.classList.remove('hidden');
      }
    };
    const m = modal(a ? T('Ankündigung bearbeiten') : T('Neue Ankündigung'), h('form', { class: 'form', id: 'announce-form', onsubmit: (e) => {
      e.preventDefault();
      return save(false);
    } },
    h('label', {}, T('Text'), text), h('label', {}, T('Wichtigkeit'), level),
    h('div', { class: 'form-row' }, h('label', {}, T('Beginn (leer = sofort)'), from), h('label', {}, T('Ende'), to)),
    h('div', { class: 'form-row' }, h('label', {}, T('Knopf: Beschriftung'), label), h('label', {}, T('Knopf: Adresse'), url)),
    h('label', { class: 'check' }, all, T('Für alle, auch Gäste')), h('label', { class: 'check' }, some, T('Nur für einzelne Teams')), list, err,
    h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')),
      h('button', { type: 'button', class: 'btn', id: 'announce-draft', onclick: () => save(true) }, T('Als Entwurf speichern')), h('button', { type: 'submit', class: 'btn primary' }, T('Veröffentlichen')))));
  }

  const act = async (work) => {
    try {
      await work();
    } catch (e) {
      toast(e.message);
    }
    await load().catch((e) => toast(e.message));
  };

  async function load() {
    const { items, teams } = await api(API), names = new Map(teams.map((t) => [t.id, t.name]));
    const row = (a) => h('tr', {},
      h('td', {}, h('span', { class: `pill ${STATE[a.state][1]}` }, STATE[a.state][0])),
      h('td', {}, h('div', { class: 'announce-text' }, a.text), h('div', { class: 'muted small' }, [LEVEL[a.level], a.linkLabel, a.author].filter(Boolean).join(' · '))),
      h('td', {}, a.forAll ? T('Alle') : a.teamIds.map((t) => names.get(t)).filter(Boolean).join(', ') || h('span', { class: 'muted' }, T('niemand mehr'))),
      h('td', {}, when(a.startsAt), h('br'), when(a.endsAt)),
      h('td', {}, a.seen),
      h('td', { class: 'actions' },
        a.state === 'ended' ? null : h('button', { type: 'button', class: 'btn small', onclick: () => edit(a, teams) }, T('Bearbeiten')),
        a.state === 'active' ? h('button', { type: 'button', class: 'btn small', onclick: () => act(() => api(`${API}/${a.id}/end`, { method: 'POST' })) }, T('Beenden')) : null,
        h('button', { type: 'button', class: 'btn small danger', onclick: async () => {
          if (await confirmDialog(T('Ankündigung löschen'), T('Sie verschwindet sofort bei allen und aus dieser Liste.'), T('Löschen'), true)) await act(() => api(`${API}/${a.id}`, { method: 'DELETE' }));
        } }, T('Löschen'))));
    box.replaceChildren(
      h('p', { class: 'muted' }, T('Ankündigungen erscheinen auf der Übersicht und auf offenen Boards, zum Beispiel vor einem Wartungsfenster. Jede Person kann sie ausblenden; ändert sich der Text, erscheinen sie wieder.')),
      h('p', {}, h('button', { type: 'button', class: 'btn primary', id: 'announce-new', onclick: () => edit(null, teams) }, T('Neue Ankündigung'))),
      items.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'admin-table' },
        h('thead', {}, h('tr', {}, [T('Status'), T('Text'), T('Für wen'), T('Zeitraum'), T('Ausgeblendet von')].map((t) => h('th', {}, t)), h('th', {}, h('span', { class: 'sr-only' }, T('Aktionen'))))),
        h('tbody', {}, items.map(row)))) : h('p', { class: 'muted' }, T('Noch keine Ankündigungen.')));
  }
  await load();
  return box;
}
