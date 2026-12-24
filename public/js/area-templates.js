// Vorlagen für ganze Bereiche und Vorlagenpakete in der Board-Übersicht. Rechte und Grenzen prüft der Server (lib/area-templates.js, lib/template-package.js).
import { T } from './i18n.js';
import { h, api, toast, modal, confirmDialog, personHeader, ICONS, patientFetch } from './util.js';
import { loadCustom } from './gallery.js';
import { download } from './exporter.js';

// Große Ordner brauchen länger als eine Anfrage: nachfragen, bis das Ergebnis da ist. Kurze Aussetzer der Verbindung zählen nicht.
export async function followJob(first, message) {
  toast(message, 60000);
  let r = await first;
  for (let failed = 0; r.running;) {
    toast(message, 60000);
    try {
      r = await api(`/api/folder-copies/${r.job}`, { quiet: true });
      failed = 0;
    } catch (e) {
      if (e.status || e.code || ++failed > 5) throw e;
      await new Promise((next) => setTimeout(next, 2000 * failed));
    }
  }
  return r;
}

export const refusedNames = (r) => r.refused.map((x) => `„${x.name}“`).join(', ');

/* ---------------- Ordner als Vorlage speichern ---------------- */

export function saveAreaDialog(folder, teams) {
  const name = h('input', { type: 'text', id: 'area-name', required: true, maxlength: 80, value: folder.name });
  const icon = h('input', { type: 'text', maxlength: 4, value: '🗂️', style: { width: '64px' } });
  const desc = h('input', { type: 'text', maxlength: 200, placeholder: T('Wofür ist die Vorlage gedacht?') });
  const scope = h('select', { id: 'area-scope' }, h('option', { value: '' }, T('Nur für mich')), teams.filter((t) => t.role !== 'external').map((t) => h('option', { value: t.id }, T`Team „${t.name}“`)));
  const submit = h('button', { type: 'submit', class: 'btn primary' }, T('Vorlage speichern'));
  const err = h('div', { class: 'form-error hidden', role: 'alert' });
  const save = async (skip) => {
    err.classList.add('hidden');
    submit.disabled = true;
    try {
      const r = await followJob(api('/api/area-templates', { method: 'POST', body: { folderId: folder.id, name: name.value.trim(), description: desc.value.trim(), icon: icon.value.trim(), teamId: scope.value || null, skip } }), T('Die Vorlage wird gespeichert …'));
      if (r.refused.length) {
        toast(T('Es wurde nichts gespeichert.'));
        if (await confirmDialog(T('Nicht alle Boards lassen sich kopieren'), T`Diese Boards lassen sich gerade nicht kopieren: ${refusedNames(r)}. Soll die Vorlage ohne sie gespeichert werden?`, T('Ohne sie speichern'))) await save(true);
        return;
      }
      m.close();
      toast(r.copied === 1 ? T('Vorlage mit 1 Board gespeichert. Sie steht unter „Neues Board“ bei den Bereichsvorlagen.') : T`Vorlage mit ${r.copied} Boards gespeichert. Sie steht unter „Neues Board“ bei den Bereichsvorlagen.`, 6000);
    } catch (e) {
      toast(T('Es wurde nichts gespeichert.'));
      err.textContent = e.message;
      err.classList.remove('hidden');
    } finally {
      submit.disabled = false;
    }
  };
  const m = modal(T('Ordner als Vorlage speichern'), h('form', { class: 'form', id: 'area-save', onsubmit: (e) => {
    e.preventDefault();
    save(false);
  } },
  h('p', { class: 'muted' }, T('Übernommen werden alle Boards des Ordners, die du kopieren darfst. Private und verborgene Elemente, Kommentare, Dateianhänge und Angaben zu Personen kommen nicht mit. Links zwischen diesen Boards führen später zu den neuen Boards.')),
  h('div', { class: 'form-row' }, h('label', {}, T('Name'), name), h('label', {}, T('Symbol'), icon)),
  h('label', {}, T('Beschreibung'), desc),
  h('label', {}, T('Sichtbar für'), scope), err,
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), submit)));
  setTimeout(() => name.focus(), 0);
}

/* ---------------- Bereichsvorlagen verwenden ---------------- */

/** onMade(folderId): Der neue Ordner ist angelegt */
export function openAreaTemplates(onMade) {
  const list = h('div', { class: 'members area-list', id: 'area-list' }, h('p', { class: 'muted' }, T('Wird geladen …')));
  let busy = false;
  const use = async (t) => {
    if (busy) return;
    busy = true;
    try {
      const r = await followJob(api(`/api/area-templates/${t.id}/boards`, { method: 'POST', body: {} }), T('Der Bereich wird angelegt …'));
      m.close();
      await onMade(r.folderId);
      toast(r.copied === 1 ? T('Ordner mit 1 Board angelegt. Es gehört dir.') : T`Ordner mit ${r.copied} Boards angelegt. Sie gehören dir.`, 4000);
    } catch (e) {
      toast(e.message, 6000);
    } finally {
      busy = false;
    }
  };
  const del = async (t) => {
    if (!(await confirmDialog(T('Vorlage löschen'), T`Die Vorlage „${t.name}“ wird gelöscht. Boards, die daraus entstanden sind, bleiben erhalten.`, T('Löschen'), true))) return;
    await api('/api/area-templates/' + t.id, { method: 'DELETE' }).catch((e) => toast(e.message));
    load();
  };
  const row = (t) => h('div', { class: 'member', 'data-area': t.id }, h('span', { class: 'area-icon', 'aria-hidden': 'true' }, t.icon),
    h('div', { class: 'member-name' }, h('b', {}, t.name), t.description ? h('span', { class: 'small' }, t.description) : null,
      h('span', { class: 'muted small' }, [t.boards.length === 1 ? T('1 Board') : T`${t.boards.length} Boards`, t.teamName ? T`Team „${t.teamName}“` : T('Persönliche Vorlage')].join(' · ')),
      h('span', { class: 'muted small area-boards' }, t.boards.join(', '))),
    h('button', { type: 'button', class: 'btn small primary', 'aria-label': T`Boards aus „${t.name}“ anlegen`, onclick: () => use(t) }, T('Anlegen')),
    t.canDelete ? h('button', { type: 'button', class: 'icon-btn small', title: T('Vorlage löschen'), 'aria-label': T`Vorlage „${t.name}“ löschen`, html: ICONS.trash, onclick: () => del(t) }) : null);
  const load = async () => {
    try {
      const { areas } = await api('/api/area-templates');
      list.replaceChildren(...(areas.length ? areas.map(row) : [h('p', { class: 'muted' }, T('Noch keine Bereichsvorlagen. Öffne einen Ordner und wähle im Menü „Ordner“ den Eintrag „Ordner als Vorlage speichern …“.'))]));
    } catch (e) {
      list.textContent = e.message;
    }
  };
  const m = modal(T('Bereich aus Vorlage anlegen'), h('div', { class: 'form' }, h('p', { class: 'muted' }, T('Eine Bereichsvorlage legt mehrere Boards auf einmal an, in einem neuen Ordner. Alle gehören dir.')), list));
  load();
}

/* ---------------- Vorlagenpakete ---------------- */

export async function openPackageExport() {
  let own, areas;
  try {
    own = (await loadCustom()).custom.filter((t) => t.canDelete);
    areas = (await api('/api/area-templates')).areas.filter((t) => t.canDelete);
  } catch (e) {
    return toast(e.message);
  }
  if (!own.length && !areas.length) return toast(T('Du hast noch keine eigenen Vorlagen.'), 4000);
  const boxes = (items, idOf) => items.map((t) => h('label', { class: 'check' }, h('input', { type: 'checkbox', value: idOf(t) }), `${t.icon}  ${t.name}`));
  const single = h('div', { class: 'package-list', id: 'package-templates' }, boxes(own, (t) => t.remoteId)), whole = h('div', { class: 'package-list', id: 'package-areas' }, boxes(areas, (t) => t.id));
  const picked = (box) => [...box.querySelectorAll('input:checked')].map((x) => x.value);
  const err = h('div', { class: 'form-error hidden', role: 'alert' });
  const submit = h('button', { type: 'submit', class: 'btn primary' }, T('Paket herunterladen'));
  const m = modal(T('Vorlagen als Paket ausgeben'), h('form', { class: 'form', id: 'package-export', onsubmit: async (e) => {
    e.preventDefault();
    err.classList.add('hidden');
    submit.disabled = true;
    try {
      const r = await api('/api/templates/package/export', { method: 'POST', raw: true, body: { templates: picked(single), areas: picked(whole) } });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
      download(T('Vorlagen') + '.vibetemplates.json', await r.blob());
      const skipped = Number(r.headers.get('X-Skipped')) || 0;
      m.close();
      toast(!skipped ? T('Paket gespeichert') : skipped === 1 ? T('Paket gespeichert. 1 Element ließ sich nicht übernehmen.') : T`Paket gespeichert. ${skipped} Elemente ließen sich nicht übernehmen.`, 5000);
    } catch (ex) {
      err.textContent = ex.message;
      err.classList.remove('hidden');
    } finally {
      submit.disabled = false;
    }
  } },
  h('p', { class: 'muted' }, T('Die Datei lässt sich in jeder vibeboard-Installation einlesen. Wer angelegt hat, was darin steht, geht nicht mit. Überall, auch in Namen und Beschreibungen, verdeckt werden Links auf diese Installation, Adressen mit internen Endungen wie .local oder .intranet, IP-Adressen, Netzfreigaben und E-Mail-Adressen.')),
  h('p', { class: 'small' }, T('Bitte sieh die Vorlagen vor der Weitergabe durch. Nicht erkennen kann vibeboard Namen von Personen, Telefonnummern, einfache Rechnernamen ohne Endung, interne Seiten unter einer öffentlichen Adresse und alles, was in Bildern steht.')),
  own.length ? h('fieldset', { class: 'plain' }, h('legend', {}, T('Vorlagen')), single) : null,
  areas.length ? h('fieldset', { class: 'plain' }, h('legend', {}, T('Bereichsvorlagen')), whole) : null, err,
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), submit)));
}

export function pickPackage() {
  const input = h('input', { type: 'file', id: 'package-file', accept: '.json,application/json', style: { display: 'none' } });
  input.addEventListener('change', () => {
    input.remove();
    if (input.files[0]) importPackage(input.files[0]);
  });
  input.addEventListener('cancel', () => input.remove());
  document.getElementById('package-file')?.remove();
  document.body.append(input);
  input.click();
}

async function importPackage(file) {
  if (!(await confirmDialog(T('Vorlagenpaket einlesen'), T`Die Vorlagen aus „${file.name}“ werden geprüft und als deine persönlichen Vorlagen gespeichert. Lies nur Dateien ein, deren Herkunft du kennst.`, T('Einlesen')))) return;
  toast(T('Das Paket wird geprüft …'), 60000);
  try {
    const res = await patientFetch('/api/templates/package/import', { method: 'POST', credentials: 'same-origin', body: file, headers: { 'X-Vibeboard': '1', ...personHeader(), 'Content-Type': 'application/octet-stream' } });
    const r = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(r.error || res.statusText);
    toast(T`Eingelesen. Vorlagen: ${r.templates}, Bereichsvorlagen: ${r.areas}.`, 5000);
  } catch (e) {
    toast(e instanceof TypeError ? T('Die Verbindung ist beim Hochladen abgebrochen. Bitte versuche es noch einmal.') : e.message, 7000);
  }
}
