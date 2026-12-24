// Administration: Vertraulichkeitsstufen für Boards
import { T } from './i18n.js';
import { h, append, api, toast, modal, confirmDialog } from './util.js';
import { classRules, classTag, dropsRule } from './board-class.js';

const API = '/api/admin/board-classes';
const IMPORTS = T('Aus einer Datei importierte und aus einer Vorlage angelegte Boards erhalten die Standardstufe, auch wenn das Original höher eingestuft war. Mit „Kopieren und Exportieren nur für Besitzer“ bleibt dieser Weg den Besitzern vorbehalten.');
const count = (n) => (n === 1 ? T('1 Board') : T`${n} Boards`);

export async function boardClassesSection(settings) {
  const box = h('div', { class: 'board-classes' });
  const act = async (fn) => {
    try {
      await fn();
    } catch (e) {
      toast(e.message, 6000);
    }
    await load();
  };

  function edit(k) {
    const name = h('input', { type: 'text', value: k?.name || '', maxlength: 40, required: true });
    const color = h('input', { type: 'color', value: k?.color || '#e67700' });
    const check = (key) => h('input', { type: 'checkbox', checked: !!k?.[key], 'data-rule': key });
    const rules = { noLinks: check('noLinks'), noGuests: check('noGuests'), noCopy: check('noCopy'), noAi: check('noAi'), isDefault: check('isDefault') };
    const err = h('div', { class: 'form-error hidden', role: 'alert' });
    const m = modal(k ? T('Vertraulichkeitsstufe bearbeiten') : T('Vertraulichkeitsstufe anlegen'), h('form', { class: 'form class-form', onsubmit: async (e) => {
      e.preventDefault();
      const body = { name: name.value, color: color.value, ...Object.fromEntries(Object.entries(rules).map(([key, el]) => [key, el.checked])) };
      // Neue Grenzen beenden bestehende Freigaben aller Boards dieser Stufe
      if (k?.boards && ['noLinks', 'noGuests', 'noCopy'].some((key) => body[key] && !k[key]) && !(await confirmDialog(T('Grenzen verschärfen'),
        k.boards === 1 ? T('1 Board hat diese Stufe. Freigaben, die den neuen Grenzen widersprechen, enden dort sofort und leben später nicht wieder auf.') : T`${k.boards} Boards haben diese Stufe. Freigaben, die den neuen Grenzen widersprechen, enden dort sofort und leben später nicht wieder auf.`, T('Verschärfen'), true))) return;
      try {
        await api(k ? `${API}/${k.id}` : API, { method: k ? 'PATCH' : 'POST', body });
        m.close();
        toast(T('Gespeichert'));
        load();
      } catch (ex) {
        err.textContent = ex.message;
        err.classList.remove('hidden');
      }
    } },
    h('label', {}, T('Name'), name), h('label', {}, T('Farbe'), color),
    h('label', { class: 'check' }, rules.noLinks, T('Keine Link-Freigaben, Einbettungen und Vorlagenlinks')),
    h('label', { class: 'check' }, rules.noGuests, T('Keine Gäste und keine Einbettungen')),
    h('label', { class: 'check' }, rules.noCopy, T('Kopieren und Exportieren nur für Besitzer, keine Vorlagenlinks')),
    h('label', { class: 'check' }, rules.noAi, T('Keine KI-Funktionen')),
    h('label', { class: 'check' }, rules.isDefault, T('Standard für neue Boards')), h('p', { class: 'muted small' }, IMPORTS), err,
    h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Speichern')))));
  }

  async function remove(k, classes) {
    if (!k.boards) {
      if (await confirmDialog(T('Vertraulichkeitsstufe löschen'), T`„${k.name}“ wird gelöscht.`, T('Löschen'), true)) await act(() => api(`${API}/${k.id}`, { method: 'DELETE' }));
      return;
    }
    const to = h('select', { required: true }, h('option', { value: '' }, T('Bitte wählen …')), classes.filter((x) => x.id !== k.id).map((x) => h('option', { value: x.id }, x.name)), h('option', { value: 'none' }, T('Keine Stufe')));
    const m = modal(T('Vertraulichkeitsstufe löschen'), h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      m.close();
      await act(() => api(`${API}/${k.id}?replace=${encodeURIComponent(to.value)}`, { method: 'DELETE' }));
    } }, h('label', {}, k.boards === 1 ? T('1 Board hat diese Stufe. Es erhält stattdessen:') : T`${k.boards} Boards haben diese Stufe. Sie erhalten stattdessen:`, to),
    h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn danger' }, T('Löschen')))));
  }

  const move = (classes, i, by) => {
    const order = classes.map((k) => k.id);
    [order[i], order[i + by]] = [order[i + by], order[i]];
    return act(() => api(API, { method: 'POST', body: { order } }));
  };

  async function load() {
    const { classes, unclassified } = await api(API);
    // Eine höhere Stufe, die weniger verbietet als eine niedrigere, ist meist ein Versehen
    const odd = classes.flatMap((k, i) => {
      const below = classes.slice(0, i).find((x) => dropsRule(x, k));
      return below ? [T`„${k.name}“ steht als vertraulicher in der Liste als „${below.name}“, verbietet aber weniger. Der Wechsel dorthin zählt als Herabstufen.`] : [];
    });
    const standard = classes.find((k) => k.isDefault);
    const lowering = h('select', { id: 'class-lowering', onchange: () => act(async () => {
      await api('/api/admin/settings', { method: 'PUT', body: { collab: { classLowering: lowering.value } } });
      settings.classLowering = lowering.value;
      toast(T('Einstellungen gespeichert'));
    }) }, [['owner', T('der Besitzer des Boards und die Administration')], ['admins', T('nur die Administration')]].map(([v, l]) => h('option', { value: v, selected: settings.classLowering === v }, l)));
    box.innerHTML = '';
    append(box,
      h('p', { class: 'muted' }, T('Stufen kennzeichnen, wie vertraulich ein Board ist, und setzen auf Wunsch Grenzen durch. Solange es keine gibt, ist die Funktion aus. Besitzer wählen die Stufe im Teilen-Dialog; vibeboard stuft nichts von selbst nach dem Inhalt ein.')),
      h('p', { class: 'muted small' }, T('Die Reihenfolge ist die Rangfolge: Unten steht die vertraulichste Stufe. Beim Hochstufen enden widersprechende Freigaben sofort. Externe Teammitglieder und eingeladene Personen behalten ihren Zugriff.')),
      classes.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'admin-table' },
        h('thead', {}, h('tr', {}, [T('Stufe'), T('Grenzen'), T('Boards'), ''].map((t) => h('th', {}, t)))),
        h('tbody', {}, classes.map((k, i) => h('tr', { 'data-class-row': k.id },
          h('td', {}, classTag(k), k.isDefault ? h('span', { class: 'pill accent' }, T('Standard')) : null),
          h('td', { class: 'small' }, classRules(k).map((r) => h('div', {}, r))),
          h('td', {}, h('a', { href: `#boards/${k.id}` }, count(k.boards))),
          h('td', { class: 'actions' },
            h('button', { type: 'button', class: 'btn small', disabled: !i, 'aria-label': T`„${k.name}“ nach oben`, onclick: () => move(classes, i, -1) }, '↑'), ' ',
            h('button', { type: 'button', class: 'btn small', disabled: i === classes.length - 1, 'aria-label': T`„${k.name}“ nach unten`, onclick: () => move(classes, i, 1) }, '↓'), ' ',
            h('button', { type: 'button', class: 'btn small', onclick: () => edit(k) }, T('Bearbeiten')), ' ',
            h('button', { type: 'button', class: 'btn small danger', onclick: () => remove(k, classes) }, T('Löschen')))))))) : h('p', { class: 'muted' }, T('Noch keine Stufe angelegt.')),
      odd.map((t) => h('p', { class: 'notice warn class-odd' }, t)),
      h('div', { class: 'form-actions start' }, h('button', { type: 'button', class: 'btn primary', id: 'class-new', onclick: () => edit(null) }, T('Stufe anlegen')),
        standard && unclassified ? h('button', { type: 'button', class: 'btn', id: 'class-apply', onclick: async () => {
          if (await confirmDialog(T('Standard anwenden'), T`Alle Boards ohne Stufe (${unclassified}) erhalten „${standard.name}“. Freigaben, die den Grenzen dieser Stufe widersprechen, enden sofort.`, T('Anwenden'), true)) await act(() => api(API, { method: 'POST', body: { applyDefault: true } }));
        } }, T('Standard auf Boards ohne Stufe anwenden')) : null),
      classes.length ? h('p', { class: 'muted small' }, unclassified === 1 ? T('1 Board hat keine Stufe.') : T`${unclassified} Boards haben keine Stufe.`) : null,
      classes.length ? h('label', { class: 'form' }, T('Herabstufen dürfen'), lowering) : null,
      classes.length ? h('p', { class: 'muted small' }, T('Hochstufen dürfen auch Mitbesitzer. Kopien erhalten die Stufe des Originals; wem die Kopie gehört, kann sie nach derselben Regel ändern. Jede Änderung steht im Protokoll.')) : null,
      classes.length ? h('p', { class: 'muted small' }, IMPORTS) : null);
  }
  await load();
  return box;
}
