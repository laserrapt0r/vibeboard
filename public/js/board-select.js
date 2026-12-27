// Übersicht: mehrere Boards auswählen und gesammelt ordnen. Die Rechte prüft der Server je Board; fehlt eines, ändert er nichts und nennt es.
import { T } from './i18n.js';
import { h, api, modal, toast, confirmDialog, ICONS } from './util.js';
import { menu } from './menu.js';
import { gapsOf, showGaps } from './json-file.js';

const MAX = 100; // wie MAX in lib/board-bulk.js
const MAX_DOWNLOAD = 500 * 1024 * 1024; // mehr hält der Browser beim Packen nicht sicher im Speicher

export const selection = { on: false, ids: new Set() };
let busy = false;

export function setSelecting(on) {
  selection.on = on;
  selection.ids.clear();
}

export function toggleBoard(id, on = !selection.ids.has(id)) {
  if (!on) selection.ids.delete(id);
  else if (selection.ids.size >= MAX) toast(T('Auf einmal lassen sich höchstens 100 Boards auswählen.'), 4000);
  else selection.ids.add(id);
}

const count = (n) => (n === 1 ? T('1 Board') : T`${n} Boards`);

// Welche Boards nicht dabei waren und warum. rest: So viele gingen noch, Antwort true: mit ihnen fortfahren. done: So viele sind schon erledigt
function askRest(refused, names, rest, done = 0) {
  return new Promise((resolve) => {
    const m = modal(rest || done ? T('Nicht für alle Boards möglich') : T('Nicht möglich'), h('div', { class: 'form', id: 'bulk-refused' },
      done ? h('p', { id: 'bulk-done' }, T`Erledigt: ${count(done)}. Das bleibt so.`) : null,
      h('p', {}, rest ? T('Bei diesen Boards geht es nicht. Bisher wurde nichts geändert.') : T('Bei diesen Boards ging es nicht:')),
      h('ul', { class: 'bulk-list' }, refused.map((r) => h('li', {}, h('b', {}, names.get(r.id) || T('Board')), ': ' + T(r.error)))),
      h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, rest ? T('Abbrechen') : T('Schließen')),
        rest ? h('button', { type: 'button', class: 'btn primary', id: 'bulk-rest', onclick: () => {
          resolve(true);
          m.close();
        } }, rest === 1 ? T('Mit dem übrigen Board fortfahren') : T`Mit den übrigen ${rest} Boards fortfahren`) : null)),
    { onClose: () => resolve(false) });
  });
}

// refresh: Übersicht neu laden, redraw: nur neu zeichnen
export function selectBar(shown, { folders, teams, archive, refresh, redraw }) {
  const picked = shown.filter((b) => selection.ids.has(b.id)), n = picked.length;

  const run = async (body, done) => {
    if (busy) return;
    busy = true;
    redraw();
    const names = new Map(picked.map((b) => [b.id, b.name])), send = (partial) => api('/api/boards/bulk', { method: 'POST', body: { ids: picked.map((b) => b.id), ...body, partial } });
    let r = null, known = [];
    try {
      r = await send(false);
      if (r.refused.length && !r.done.length) {
        const rest = n - r.refused.length;
        known = r.refused.map((x) => x.id);
        r = (await askRest(r.refused, names, rest)) ? await send(true) : null;
      }
    } catch (e) {
      r = null;
      toast(e.message, 5000);
    }
    busy = false;
    // Schon bestätigte Ablehnungen nicht noch einmal zeigen, nur neue. Die Übersicht wartet nicht auf das Schließen des Dialogs.
    if (r?.refused.some((x) => !known.includes(x.id))) askRest(r.refused, names, 0, r.done.length);
    else if (r?.refused.length) toast(T`${r.done.length} von ${n} erledigt`, 5000);
    else if (r) toast(done);
    await refresh();
  };

  const tags = () => {
    const add = h('input', { type: 'text', id: 'bulk-tags-add', autocomplete: 'off', placeholder: T('z. B. In Arbeit, Vertraulich') });
    const remove = h('input', { type: 'text', id: 'bulk-tags-remove', autocomplete: 'off' });
    const list = (f) => f.value.split(',').map((t) => t.trim()).filter(Boolean);
    const m = modal(T('Schlagwörter mehrerer Boards'), h('form', { class: 'form', onsubmit: (e) => {
      e.preventDefault();
      if (!list(add).length && !list(remove).length) return;
      m.close();
      run({ action: 'tags', add: list(add), remove: list(remove) }, T('Schlagwörter gespeichert'));
    } },
    h('label', {}, T('Hinzufügen (durch Komma getrennt)'), add), h('label', {}, T('Entfernen (durch Komma getrennt)'), remove),
    h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Speichern')))));
    setTimeout(() => add.focus(), 0);
  };

  const folderItems = () => {
    // Teamordner nur, wenn alle gewählten Boards zu diesem Team gehören
    const team = picked.every((b) => b.team && b.team.id === picked[0].team?.id) ? picked[0].team.id : null;
    const list = folders.filter((f) => !f.teamId || f.teamId === team);
    return [
      ...list.map((f) => ({ label: f.name + (f.teamId ? ` (${T('Team')})` : ''), icon: 'folder', onClick: () => run({ action: 'folder', folderId: f.id }, T`In „${f.name}“ verschoben`) })),
      ...(list.length ? ['-'] : []),
      { label: T('Aus meinen Ordnern nehmen'), icon: 'close', onClick: () => run({ action: 'folder', folderId: null }, T('Aus dem Ordner entfernt')) },
    ];
  };

  // Nichts ist vorausgewählt, was Zugriff gibt oder nimmt. Vor dem Bestätigen steht da, wer danach Zugriff hat.
  const teamDialog = () => {
    const NONE = '-';
    const team = h('select', { id: 'bulk-team', required: true }, h('option', { value: '' }, T('– bitte wählen –')), teams.map((t) => h('option', { value: t.id }, t.name)), h('option', { value: NONE }, T('Zuordnung entfernen')));
    const role = h('select', { id: 'bulk-team-role' }, [['', T('unverändert')], ['editor', T('bearbeiten')], ['commenter', T('kommentieren')], ['viewer', T('ansehen')]].map(([v, l]) => h('option', { value: v }, l)));
    const effect = h('div', { id: 'bulk-team-effect', role: 'status' }), submit = h('button', { type: 'submit', class: 'btn primary' }, T('Zuordnen'));
    const names = (list) => [...new Set(list.map((b) => `„${b.team.name}“`))].join(', ');
    let idle = true;
    const update = () => {
      const t = teams.find((x) => x.id === team.value), others = picked.filter((b) => b.team && b.team.id !== team.value), fresh = t ? picked.filter((b) => b.team?.id !== t.id) : [];
      role.disabled = !t;
      // Boards, die neu zum Team kommen, haben noch keine Rolle, die unverändert bleiben könnte
      role.setCustomValidity(fresh.length && !role.value ? T('Wähle aus, was die Mitglieder des Teams dürfen.') : '');
      submit.textContent = team.value === NONE ? T('Zuordnung entfernen') : T('Zuordnen');
      submit.classList.toggle('danger', team.value === NONE);
      const lines = [];
      if (fresh.length) lines.push(T`Neu mit Zugriff: alle Mitglieder des Teams „${t.name}“, auch wer später dazukommt. Betroffen: ${count(fresh.length)}.`);
      if (t && fresh.length < n && role.value) lines.push(T`Für bisherige Boards des Teams „${t.name}“ gilt die neue Rolle. Betroffen: ${count(n - fresh.length)}.`);
      if (team.value && others.length) lines.push(T`Keinen Zugriff mehr über das Team: die Mitglieder von ${names(others)}. Betroffen: ${count(others.length)}.`);
      idle = !lines.length;
      if (team.value) lines.push(!idle ? T('Zugriff behalten Besitzer, einzeln eingetragene Mitglieder und, wo er eingeschaltet ist, alle mit dem Link.') : T('An den ausgewählten Boards ändert sich nichts.'));
      effect.replaceChildren(...lines.map((l) => h('p', {}, l)));
    };
    team.onchange = role.onchange = update;
    const m = modal(T('Team zuordnen'), h('form', { class: 'form', onsubmit: (e) => {
      e.preventDefault();
      const off = team.value === NONE;
      m.close();
      if (idle) return;
      run({ action: 'team', teamId: off ? null : team.value, teamRole: off ? null : role.value || null }, off ? T('Team-Zuordnung entfernt') : T('Boards für das Team freigegeben'));
    } },
    h('label', {}, T('Team'), team), h('label', {}, T('Alle Mitglieder des Teams dürfen'), role), effect,
    h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), submit)));
    update();
  };

  // Nacheinander, damit der Server immer nur ein Board zusammenstellt
  const download = async () => {
    if (busy) return;
    busy = true;
    redraw();
    const files = [], refused = [], used = new Set(), gaps = {};
    const miss = (more) => Object.entries(more).forEach(([k, v]) => (gaps[k] = (gaps[k] || 0) + v));
    let size = 0;
    for (const [i, b] of picked.entries()) {
      toast(T`Board ${i + 1} von ${n} wird geladen …`, 60000);
      try {
        const board = await api(`/api/boards/${encodeURIComponent(b.id)}/export`), data = JSON.stringify(board);
        if ((size += data.length) > MAX_DOWNLOAD) throw new Error(T('Zusammen ist die Auswahl zu groß, lade weniger Boards auf einmal herunter.'));
        // Namen für jedes Dateisystem, je Archiv einmal
        const base = [...b.name.replace(/[\\/:*?"<>|\p{Cc}\p{Cf}]/gu, '_').replace(/[. ]+$/, '')].slice(0, 80).join('') || 'board';
        let name = base;
        for (let k = 2; used.has(name.toLowerCase()); k++) name = `${base} (${k})`;
        used.add(name.toLowerCase());
        files.push({ name: name + '.vibeboard.json', data });
        miss(gapsOf(board.elements));
        // Sprechernotizen liest nur, wer bearbeitet
        const frames = new Set(board.elements.filter((e) => e.type === 'frame').map((e) => e.id));
        if (frames.size && ['owner', 'editor'].includes(b.role)) {
          await api(`/api/boards/${encodeURIComponent(b.id)}/slide-notes`, { quiet: true })
            .then(({ notes }) => miss({ speakerNotes: notes.filter((x) => x.text && frames.has(x.id)).length }), () => miss({ notesUnknown: 1 }));
        }
      } catch (e) {
        refused.push({ id: b.id, error: e.message });
      }
    }
    try {
      if (!files.length) return toast(T('Es ließ sich kein Board herunterladen.'), 5000);
      const a = h('a', { href: URL.createObjectURL(await (await import('./zip.js')).writeZip(files)), download: 'vibeboard.zip' });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      toast(files.length === 1 ? T('1 Board heruntergeladen') : T`${files.length} Boards heruntergeladen`);
    } catch {
      toast(T('Das Archiv ließ sich nicht zusammenstellen. Bitte versuche es noch einmal.'), 5000);
    } finally {
      busy = false;
      redraw();
      if (files.length) await showGaps(T('Boards heruntergeladen'), T('Die Dateien enthalten alle Elemente, die du siehst, aber nicht:'), gaps);
      if (refused.length) askRest(refused, new Map(picked.map((b) => [b.id, b.name])), 0);
    }
    return undefined;
  };

  const all = h('input', { type: 'checkbox', checked: n > 0 && n === shown.length, 'aria-label': T('Alle auswählen'), 'data-pick': '*', onchange: (e) => {
    selection.ids.clear();
    if (e.target.checked) shown.slice(0, MAX).forEach((b) => selection.ids.add(b.id));
    if (e.target.checked && shown.length > MAX) toast(T('Auf einmal lassen sich höchstens 100 Boards auswählen.'), 4000);
    redraw();
  } });
  all.indeterminate = n > 0 && n < shown.length;
  const off = !n || busy;
  const button = (key, icon, label, onclick, cls = '') => h('button', { type: 'button', class: 'btn small' + cls, 'data-bulk': key, 'data-focus': 'bulk-' + key, disabled: off, onclick }, h('span', { html: ICONS[icon] }), label);
  const favorite = !picked.length || picked.some((b) => !b.favorite);
  return h('div', { class: 'trash-bar', id: 'select-bar', role: 'group', 'aria-label': T('Ausgewählte Boards') },
    h('label', { class: 'trash-all' }, all, T('Alle auswählen')),
    h('span', { class: 'muted', role: 'status' }, n ? T`${n} von ${shown.length} ausgewählt` : ''),
    h('span', { class: 'spacer' }),
    archive ? null : button('favorite', 'star', favorite ? T('Favorit') : T('Kein Favorit'), () => run({ action: 'favorite', on: favorite }, favorite ? T('Zu den Favoriten hinzugefügt') : T('Aus den Favoriten entfernt'))),
    archive ? null : button('tags', 'tag', T('Schlagwörter …'), tags),
    archive ? null : button('folder', 'folder', T('Ordner …'), (e) => menu(e.currentTarget, folderItems(), { placement: 'bottom' })),
    archive ? null : button('team', 'team', T('Team …'), teamDialog),
    button('download', 'download', T('Herunterladen'), download),
    button('archive', archive ? 'restore' : 'archive', archive ? T('Aus dem Archiv zurückholen') : T('Archivieren'), async () => {
      if (archive) return run({ action: 'archive', on: false }, T`Aus dem Archiv zurückgeholt: ${count(n)}`);
      if (await confirmDialog(T('Boards archivieren'), T`Ausgewählt: ${count(n)}. Im Archiv ist ein Board für alle schreibgeschützt, auch für dich. Du kannst es jederzeit zurückholen.`, T('Archivieren'))) run({ action: 'archive', on: true }, T`Archiviert: ${count(n)}`);
    }),
    button('trash', 'trash', T('In den Papierkorb'), async () => {
      if (await confirmDialog(T('Boards löschen'), T`Ausgewählt: ${count(n)}. Im Papierkorb ist ein Board für niemanden mehr erreichbar. Du kannst es dort bis zum Ablauf der Frist wiederherstellen.`, T('In den Papierkorb'), true)) run({ action: 'trash' }, T`Im Papierkorb: ${count(n)}`);
    }, ' danger'));
}
