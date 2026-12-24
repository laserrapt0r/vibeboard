// Administration: Aufbewahrungspflicht für Boards und Personen
import { T, LOCALE } from './i18n.js';
import { h, append, api, toast, modal, confirmDialog, fmtDate } from './util.js';

const API = '/api/admin/holds';
const boardCount = (n) => (n === 1 ? T('1 Board') : T`${n} Boards`);
const size = (n) => T`${(n / 1048576).toLocaleString(LOCALE, { maximumFractionDigits: 1 })} MB`;
const buttons = (...list) => h('div', { class: 'form-actions' }, list);

// Auswahl aus vielen: Suchfeld über einer Liste
function picker(label, items) {
  const list = h('select', { size: 6, 'aria-label': label });
  const show = (q) => list.replaceChildren(...items.filter((x) => x.text.toLowerCase().includes(q)).slice(0, 200).map((x) => h('option', { value: x.id }, x.text)));
  const search = h('input', { type: 'search', placeholder: T('Suchen …'), 'aria-label': T`${label} suchen`, oninput: () => show(search.value.trim().toLowerCase()) });
  show('');
  return { el: h('div', { class: 'form' }, search, list), value: () => list.value };
}

export async function holdsSection() {
  const box = h('div', { class: 'legal-holds' });

  async function start() {
    const [boards, users] = await Promise.all([api('/api/admin/boards'), api('/api/admin/users')]);
    const label = h('input', { type: 'text', maxlength: 200, required: true, placeholder: T('z. B. Aktenzeichen oder Vorgang') });
    const byBoard = h('input', { type: 'radio', name: 'hold-target', value: 'board', checked: true });
    const byUser = h('input', { type: 'radio', name: 'hold-target', value: 'user' });
    const board = picker(T('Board'), boards.map((b) => ({ id: b.id, text: `${b.name} · ${b.owner || '–'}${b.deletedAt ? T(' · im Papierkorb') : ''}` })));
    const user = picker(T('Person'), users.map((u) => ({ id: u.id, text: `${u.displayName} · ${u.email || '–'}` })));
    const err = h('div', { class: 'form-error hidden', role: 'alert' });
    const swap = () => {
      board.el.classList.toggle('hidden', byUser.checked);
      user.el.classList.toggle('hidden', !byUser.checked);
    };
    byBoard.onchange = byUser.onchange = swap;
    swap();
    const m = modal(T('Aufbewahrung beginnen'), h('form', { class: 'form', id: 'hold-form', onsubmit: async (e) => {
      e.preventDefault();
      const target = byUser.checked ? { userId: user.value() } : { boardId: board.value() };
      try {
        if (!Object.values(target)[0]) throw new Error(T('Bitte wähle ein Board oder eine Person.'));
        const r = await api(API, { method: 'POST', body: { label: label.value, ...target } });
        m.close();
        toast(T`Aufbewahrung begonnen: ${boardCount(r.boards)}`);
        load();
      } catch (ex) {
        err.textContent = ex.message;
        err.classList.remove('hidden');
      }
    } },
    h('label', {}, T('Anlass'), label),
    h('label', { class: 'check' }, byBoard, T('Ein Board')),
    h('label', { class: 'check' }, byUser, T('Eine Person: alle Boards, die ihr gehören oder auf denen sie Mitglied ist, auch künftige')), board.el, user.el,
    h('p', { class: 'muted small' }, T('Boards, die eine Person nur über ein Team, einen Arbeitsbereich oder einen Link benutzt, sind nicht erfasst. Stelle sie einzeln unter Aufbewahrung. Die Person wird nicht benachrichtigt.')), err,
    buttons(h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Beginnen')))));
  }

  function exportBoard(hold, b) {
    const ok = h('input', { type: 'checkbox', required: true, id: 'hold-export-ok' });
    const m = modal(T('Board für eine Prüfung exportieren'), h('form', { class: 'form', id: 'hold-export', onsubmit: async (e) => {
      e.preventDefault();
      try {
        const { url } = await api(`${API}/${hold.id}/boards/${encodeURIComponent(b.id)}/export`, { method: 'POST', body: { confirm: ok.checked } });
        m.close();
        const a = h('a', { href: url, download: '' });
        document.body.append(a);
        a.click();
        a.remove();
        toast(T('Der Export läuft. Bei großen Boards dauert er einige Minuten.'), 6000);
      } catch (ex) {
        toast(ex.message, 6000);
      }
    } },
    h('p', {}, T`Du erhältst alle Inhalte von „${b.name}“ als ZIP-Archiv mit Prüfsummen: Elemente, Kommentare, Chat, Notizen, Dateien, Aufzeichnungen, Prüfungen, Versionen, den Stand zu Beginn der Aufbewahrung und alles, was seither gelöscht wurde.`),
    h('p', {}, T('Darin stehen auch private Beiträge einzelner Personen, verborgene Bereiche und Sprechernotizen, die sonst auch die Administration nicht sieht. Beiträge aus anonymem Sammeln und aus dem Inkognito-Modus bleiben ohne Namen.')),
    h('p', { class: 'muted small' }, T('Der Export steht mit deinem Namen im Sicherheitsprotokoll. Wer am Board arbeitet, erfährt davon nichts.')),
    h('label', { class: 'check' }, ok, T('Ich brauche diese Inhalte für die Prüfung und darf sie einsehen')),
    buttons(h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Exportieren')))));
  }

  async function details(id) {
    const d = await api(`${API}/${id}`);
    modal(d.label, h('div', {}, d.boards.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'admin-table' },
      h('thead', {}, h('tr', {}, [T('Board'), T('Besitzer'), T('Zurückgehalten'), ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, d.boards.map((b) => h('tr', { 'data-hold-board': b.id }, h('td', {}, b.name, b.trashed ? h('span', { class: 'pill' }, T('Papierkorb')) : null), h('td', {}, b.owner || '–'),
        h('td', { class: 'small' }, b.kept || b.keptBytes ? T`Gelöschtes: ${b.kept} · ${size(b.keptBytes)}` : '–', b.capturedAt || !d.active ? null : h('div', { class: 'muted' }, T('Stand zu Beginn fehlt noch'))),
        h('td', { class: 'actions' }, d.active ? h('button', { type: 'button', class: 'btn small', onclick: () => exportBoard(d, b) }, T('Exportieren …')) : null)))))) : h('p', { class: 'muted' }, T('Zurzeit ist kein Board erfasst.'))), { wide: true });
  }

  async function end(x, graceDays) {
    if (!(await confirmDialog(T('Aufbewahrung aufheben'), T`„${x.label}“ endet sofort. Danach lassen sich die Boards wieder endgültig löschen. Besitzer können das sofort tun. Was sie nicht löschen, und Zurückgehaltenes, räumt der Server frühestens nach ${graceDays} Tagen auf, sofern keine andere Aufbewahrung gilt.`, T('Aufheben'), true))) return;
    await api(`${API}/${x.id}/end`, { method: 'POST' }).catch((e) => toast(e.message, 6000));
    load();
  }

  async function load() {
    const { holds, usage, graceDays } = await api(API);
    box.replaceChildren();
    append(box,
      h('p', { class: 'muted' }, T('Solange eine Aufbewahrung gilt, wird auf den erfassten Boards nichts endgültig gelöscht: weder Boards im Papierkorb noch Versionen, gelöschte Elemente, Kommentare, Chatnachrichten, Dateien und Aufzeichnungen. Die Arbeit am Board ändert sich nicht. Gelöschtes verschwindet dort wie gewohnt und bleibt nur für einen Export erhalten.')),
      h('p', { class: 'muted small' }, T('Nicht gesichert ist, was schon vorher gelöscht war, sowie jeder Zwischenstand geänderter Inhalte. Davon bleiben der Stand zu Beginn und die Versionen des Boards. Von Notizen zum Board, Sprechernotizen und Dokumenten bleibt eine frühere Fassung, wenn sie geleert oder auf weniger als die Hälfte gekürzt werden, sonst höchstens alle zehn Minuten eine.')),
      h('p', { class: 'muted small' }, T('Wer die Administration innehat, kann mit einer Aufbewahrung jedes Board vollständig lesen. Kontrollieren lässt sich das im Sicherheitsprotokoll.')),
      h('p', { class: usage.large ? 'notice warn' : 'muted small', id: 'hold-usage' }, T`Zurückgehalten insgesamt: ${size(usage.bytes)}.`, usage.large ? ' ' + T('Das ist viel. Prüfe, ob der Speicherplatz der Datenbank reicht und welche Aufbewahrungen noch nötig sind. Von selbst wird nichts verworfen.') : null),
      h('div', { class: 'form-actions start' }, h('button', { type: 'button', class: 'btn primary', id: 'hold-new', onclick: () => start().catch((e) => toast(e.message)) }, T('Aufbewahrung beginnen'))),
      holds.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'admin-table' },
        h('thead', {}, h('tr', {}, [T('Anlass'), T('Gilt für'), T('Beginn'), T('Ende'), ''].map((t) => h('th', {}, t)))),
        h('tbody', {}, holds.map((x) => h('tr', { 'data-hold': x.id, class: x.endedAt ? 'muted' : '' },
          h('td', {}, h('b', {}, x.label)),
          h('td', {}, x.target === 'user' ? T`Person: ${x.name}` : T`Board: ${x.name}`, h('div', { class: 'muted small' }, `${boardCount(x.boards)} · ${size(x.bytes)}`), x.pending ? h('div', { class: 'small' }, T`Stand zu Beginn wird noch festgehalten: ${boardCount(x.pending)}`) : null),
          h('td', { class: 'small' }, fmtDate(x.startedAt), x.by ? h('div', { class: 'muted' }, x.by) : null),
          h('td', { class: 'small' }, x.endedAt ? [fmtDate(x.endedAt), x.endedBy ? h('div', { class: 'muted' }, x.endedBy) : null] : T('läuft')),
          h('td', { class: 'actions' }, h('button', { type: 'button', class: 'btn small', onclick: () => details(x.id).catch((e) => toast(e.message)) }, T('Boards …')), ' ',
            x.endedAt ? null : h('button', { type: 'button', class: 'btn small danger', onclick: () => end(x, graceDays) }, T('Aufheben')))))))) : h('p', { class: 'muted' }, T('Zurzeit gilt keine Aufbewahrung.')));
  }
  await load();
  return box;
}
