// Administration: Regel zum Aufräumen unbenutzter Boards, mit Vorschau. Speichert sich selbst.
import { T, LOCALE } from './i18n.js';
import { h, api, toast, confirmDialog } from './util.js';
import { pagedList } from './admin-list.js';

const API = '/api/admin/settings', PREVIEW = '/api/admin/cleanup/preview';
const LEAST = 30; // wie cleanRule in lib/board-cleanup.js
const day = (t) => new Date(t).toLocaleDateString(LOCALE, { dateStyle: 'medium' });
// Warum ein unbenutztes Board stehen bleibt
const WHY = { kept: T('unter Aufbewahrung'), embed: T('eingebettet'), display: T('läuft auf einem Display'), guestLink: T('hat einen gültigen Gastlink'), templateLink: T('hat einen gültigen Vorlagenlink'),
  synced: T('andere Boards zeigen Inhalte daraus'), owner: T('ohne erreichbaren Besitzer'), open: T('gerade geöffnet') };

/** all: Antwort von GET /api/admin/settings */
export async function cleanupSection(all) {
  const box = h('div', { id: 'cleanup-admin' });
  const [{ teams }, { classes }] = await Promise.all([api('/api/admin/team-domains'), api('/api/admin/board-classes')]);

  function draw({ cleanup: c, stands: { cleanup: stand } }) {
    const err = h('div', { class: 'form-error hidden', role: 'alert' });
    const fail = (m) => {
      err.textContent = m;
      err.classList.toggle('hidden', !m);
    };
    const pick = (options, value, attrs) => h('select', attrs, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l)));
    const days = h('input', { type: 'number', min: 0, max: 3650, required: true, value: c.days, id: 'cleanup-days' });
    const notice = h('input', { type: 'number', min: 7, max: 60, required: true, value: c.noticeDays, id: 'cleanup-notice' });
    const action = pick([['archive', T('Ins Archiv')], ['trash', T('In den Papierkorb')]], c.action, { id: 'cleanup-action' });
    const scope = pick([['all', T('Alle Boards')], ['teams', T('Nur Boards bestimmter Teams')], ['classes', T('Nur Boards mit bestimmter Vertraulichkeitsstufe')]], c.scope, { id: 'cleanup-scope' });
    // Was nicht mehr in der Liste steht, bleibt sichtbar gewählt, statt beim Speichern still zu entfallen
    const choice = (kind, label, list) => {
      const chosen = new Set(c.scope === kind ? c.ids : []), known = new Set(list.map((x) => x.id));
      const items = [...list, ...[...chosen].filter((id) => !known.has(id)).map((id) => ({ id, name: T`Nicht mehr vorhanden (Nr. ${id})` }))];
      const boxes = items.map((x) => h('input', { type: 'checkbox', value: x.id, checked: chosen.has(x.id) }));
      return { ids: () => boxes.filter((b) => b.checked).map((b) => b.value),
        el: h('div', { class: 'announce-teams', id: 'cleanup-' + kind, role: 'group', 'aria-label': label }, items.length ? items.map((x, i) => h('label', { class: 'check' }, boxes[i], x.name)) : h('p', { class: 'muted small' }, T('Noch nichts vorhanden.'))) };
    };
    const picks = { teams: choice('teams', T('Teams'), teams), classes: choice('classes', T('Vertraulichkeitsstufen'), classes) };
    const swap = () => Object.entries(picks).forEach(([kind, p]) => p.el.classList.toggle('hidden', scope.value !== kind));
    scope.onchange = swap;
    swap();
    const rule = () => ({ days: Number(days.value), action: action.value, noticeDays: Number(notice.value), scope: scope.value, ids: picks[scope.value]?.ids() || [] });
    // Angaben, die der Server sonst auf die nächste erlaubte Zahl brächte
    const wrong = (r) => (r.days && r.days < LEAST ? T`Ein Board gilt frühestens nach ${LEAST} Tagen als unbenutzt.` : '');

    // Die Zahl steht außerhalb des ausgeblendeten Kastens: Sonst sagt ein Vorleseprogramm sie nicht an
    const sum = h('p', { id: 'cleanup-sum', role: 'status' }), result = h('div', { class: 'hidden', id: 'cleanup-result' });
    const current = () => !!asked && JSON.stringify(asked) === JSON.stringify(rule()); // Inzwischen kann jemand etwas geändert haben
    let asked = null; // die Regel, zu der die Vorschau gehört
    const counts = (r) => [r.affected === 1 ? T('1 Board würde aufgeräumt.') : T`${r.affected} Boards würden aufgeräumt.`,
      r.spared ? (r.spared === 1 ? T('1 weiteres ist unbenutzt, bleibt aber stehen.') : T`${r.spared} weitere sind unbenutzt, bleiben aber stehen.`) : '',
      r.countedSince ? T`Die letzte Nutzung wird seit dem ${day(r.countedSince)} gezählt.` : ''].filter(Boolean).join(' ');
    const params = (r) => ({ ...r, ids: r.ids.join(',') });
    const list = pagedList(PREVIEW, () => params(asked), (rows) => (rows.length ? h('table', { class: 'admin-table' },
      h('thead', {}, h('tr', {}, [T('Board'), T('Besitzer'), T('Zuletzt benutzt'), T('Folge')].map((t) => h('th', {}, t)))),
      h('tbody', {}, rows.map((b) => h('tr', { 'data-why': b.why || '' }, h('td', {}, b.name), h('td', {}, b.owner || h('span', { class: 'muted' }, T('ohne'))), h('td', {}, day(b.usedAt)),
        h('td', {}, b.why ? h('span', { class: 'muted' }, T`bleibt: ${WHY[b.why] || b.why}`) : asked.action === 'trash' ? T('Papierkorb') : T('Archiv')))))) : h('p', { class: 'muted pad' }, T('Kein Board ist so lange unbenutzt.'))),
    (r) => current() && (sum.textContent = counts(r)));
    result.append(list.el);

    const form = h('form', { class: 'form admin-form', id: 'cleanup-form', 'data-stand': stand, onsubmit: async (e) => {
      e.preventDefault();
      const next = rule();
      fail(wrong(next));
      if (wrong(next)) return;
      const button = form.querySelector('[type=submit]');
      button.disabled = true;
      try {
        if (next.days) {
          const found = await api(`${PREVIEW}?${new URLSearchParams({ ...params(next), limit: 1 })}`);
          const text = [counts(found), T`Zuerst bekommen die Besitzer und Mitbesitzer eine Ankündigung. Verschoben wird frühestens ${next.noticeDays} Tage danach.`,
            next.action === 'trash' ? T`Aus dem Papierkorb werden Boards nach ${all.collab.trashDays} Tagen endgültig gelöscht, mit allen Inhalten.` : '',
            c.days ? T('Bisherige Ankündigungen verfallen, wenn sich die Regel ändert.') : ''].filter(Boolean).join(' ');
          if (!(await confirmDialog(next.action === 'trash' ? T('Unbenutzte Boards in den Papierkorb?') : T('Unbenutzte Boards ins Archiv?'), text, c.days ? T('Speichern') : T('Einschalten'), next.action === 'trash'))) return;
        }
        const saved = await api(API, { method: 'PUT', body: { stands: { cleanup: stand }, cleanup: next } });
        toast(T('Einstellungen gespeichert'));
        // Nur dieses Formular: In den übrigen des Bereichs steht womöglich noch etwas. Ohne neuen Abruf, der nach dem Speichern noch scheitern könnte
        all.cleanup = next;
        Object.assign(all.stands, { cleanup: saved.stands.cleanup });
        draw(all);
        document.getElementById('cleanup-days')?.focus({ preventScroll: true });
      } catch (ex) {
        fail(ex.message);
      } finally {
        button.disabled = false;
      }
    } },
    h('p', { class: 'muted small' }, T('Boards, die lange niemand geöffnet oder geändert hat, kommen ins Archiv oder in den Papierkorb. Vorher bekommen Besitzer und Mitbesitzer eine Ankündigung in der Glocke und per E-Mail. Wer das Board öffnet oder „Behalten“ wählt, beginnt die Frist neu.')),
    h('div', { class: 'form-row' }, h('label', {}, T('Unbenutzt nach so vielen Tagen (0 = aus)'), days), h('label', {}, T('Folge'), action)),
    h('label', {}, T('Tage zwischen Ankündigung und Verschieben (7 bis 60)'), notice),
    h('label', {}, T('Gilt für'), scope), picks.teams.el, picks.classes.el,
    h('p', { class: 'muted small' }, T('Stehen bleibt immer, was unter Aufbewahrung steht, gerade geöffnet ist, eingebettet ist, auf einem Display läuft, einen gültigen Gast- oder Vorlagenlink hat, Inhalte für andere Boards liefert oder keinen erreichbaren Besitzer hat. In den Papierkorb kommt ein Board nur, wenn der Besitzer selbst die Ankündigung nachweislich bekommen hat: Der Mailserver hat seine E-Mail angenommen, oder er hat die Liste „Unbenutzte Boards“ geöffnet. Sonst kommt es ins Archiv.')),
    err,
    h('div', { class: 'form-actions start' }, h('button', { type: 'submit', class: 'btn primary' }, T('Speichern')),
      h('button', { type: 'button', class: 'btn', id: 'cleanup-preview', onclick: async () => {
        if (!form.reportValidity()) return;
        const next = rule();
        const no = next.days ? wrong(next) : T('Gib an, nach wie vielen Tagen ohne Nutzung ein Board als unbenutzt gilt.');
        fail(no);
        if (no) return;
        asked = next;
        await list.load().then(() => current() && result.classList.remove('hidden'), (e) => fail(e.message));
      } }, T('Vorschau'))));
    form.addEventListener('restored', swap);
    // Eine geänderte Regel träfe andere Boards
    for (const type of ['input', 'change']) form.addEventListener(type, () => {
      result.classList.add('hidden');
      sum.textContent = '';
    });
    box.replaceChildren(h('h2', { id: 'cleanup-section' }, T('Unbenutzte Boards aufräumen')), form, sum, result);
  }
  draw(all);
  return box;
}
