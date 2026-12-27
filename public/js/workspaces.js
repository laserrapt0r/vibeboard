// Arbeitsbereiche: Übersichtsseite mit Abschnitten und Boards, Mitglieder, Board hineinlegen (Startseite und Teilen-Dialog).
// Rechte prüft der Server; hier fehlt nur, was ohnehin abgelehnt würde. Alles geht ohne Maus: Sortiert wird über Knöpfe und Menüs.
import { T } from './i18n.js';
import { h, api, ICONS, toast, modal, confirmDialog, promptDialog, initials } from './util.js';
import { menu } from './menu.js';
import { keepFocus } from './keep-focus.js';

const ROLE = { viewer: T('Ansehen'), commenter: T('Kommentieren'), editor: T('Bearbeiten'), manager: T('Verwalten') };
const AT_BOARD = { viewer: T('darf ansehen'), commenter: T('darf kommentieren'), editor: T('darf bearbeiten') };
const roleOptions = (cur) => Object.entries(ROLE).map(([v, l]) => h('option', { value: v, selected: v === cur }, l));
export const mayArrange = (w) => ['editor', 'manager'].includes(w.role);
const badge = (m) => (m.team ? h('span', { class: 'nav-icon', html: ICONS.team }) : h('span', { class: 'avatar sm', style: { background: m.color } }, initials(m.name)));

// Fragt nach einem Namen und speichert ihn. Fehlt er oder scheitert save, kommt die Frage mit der Eingabe wieder.
// Ergebnis: Antwort von save (oder true), beim Abbrechen null
export async function askName(title, label, value, save) {
  for (;;) {
    value = await promptDialog(title, label, value);
    if (value === null) return null;
    try {
      if (value.trim()) return (await save(value.trim())) || true;
      toast(T('Bitte gib einen Namen an.'));
    } catch (e) {
      toast(e.message, 5000);
    }
  }
}

/* ---------------- Board hineinlegen ---------------- */

// Zeigt vorher, wer Zugriff bekommt. Der Server nimmt das Board nur an, wenn die Liste dabei noch stimmt. Ergebnis: true, wenn es drin ist.
export function addToWorkspace(wid, board, sectionId = null) {
  return new Promise((resolve) => {
    let done = false;
    const body = h('div', { class: 'form', id: 'ws-preview' });
    const m = modal(T`„${board.name}“ in den Arbeitsbereich legen`, body, { onClose: () => resolve(done) });
    const paint = async () => {
      let p;
      try {
        p = await api(`/api/workspaces/${wid}/boards/${encodeURIComponent(board.id)}/preview`);
      } catch (e) {
        body.replaceChildren(h('p', { role: 'alert' }, e.message));
        return;
      }
      const n = p.people.length + p.more;
      const go = h('button', { class: 'btn primary', id: 'ws-confirm', onclick: async () => {
        go.disabled = true;
        try {
          await api(`/api/workspaces/${wid}/boards`, { method: 'POST', body: { boardId: board.id, sectionId, stand: p.stand } });
          done = true;
          m.close();
          toast(T`Liegt jetzt im Arbeitsbereich „${p.name}“`);
        } catch (e) {
          toast(e.message, 5000);
          if (e.code === 'people_changed') await paint();
          else go.disabled = false;
        }
      } }, T('Zugriff geben und hineinlegen'));
      body.replaceChildren(
        h('p', {}, !n ? T`Im Arbeitsbereich „${p.name}“ ist außer dir noch niemand.` : n === 1 ? T`Über den Arbeitsbereich „${p.name}“ bekommt 1 Person Zugriff auf dieses Board:` : T`Über den Arbeitsbereich „${p.name}“ bekommen ${n} Personen Zugriff auf dieses Board:`),
        h('ul', { class: 'ws-people' }, p.people.map((x) => h('li', {}, h('span', { class: 'avatar sm', style: { background: x.color } }, initials(x.name)), h('b', {}, x.name), h('span', { class: 'muted small' }, AT_BOARD[x.role]))),
          p.more ? h('li', { class: 'muted' }, p.more === 1 ? T('und 1 weitere Person') : T`und ${p.more} weitere Personen`) : null),
        p.from ? h('p', {}, T`Das Board verlässt dafür den Arbeitsbereich „${p.from}“. Dessen Mitglieder verlieren den Zugriff, den sie nur darüber haben.`) : '',
        h('p', { class: 'muted small' }, T('Wer später zu einem der Teams im Arbeitsbereich kommt, bekommt ebenfalls Zugriff. Verwaltende können weitere Personen und Teams aufnehmen und Rollen bis „Bearbeiten“ erhöhen, das erfährst du in der Glocke. Du bleibst Besitzer und kannst das Board jederzeit wieder herausnehmen.')),
        h('div', { class: 'form-actions' }, h('button', { class: 'btn', onclick: () => m.close() }, T('Abbrechen')), go));
      go.focus();
    };
    paint();
  });
}

const takeOut = async (wid, board) => {
  if (!(await confirmDialog(T('Aus dem Arbeitsbereich nehmen'), T`Wer „${board.name}“ nur über den Arbeitsbereich öffnen kann, verliert sofort den Zugriff. Das Board selbst bleibt erhalten.`, T('Herausnehmen'), true))) return false;
  try {
    await api(`/api/workspaces/${wid}/boards/${encodeURIComponent(board.id)}`, { method: 'DELETE' });
    toast(T('Aus dem Arbeitsbereich genommen'));
    return true;
  } catch (e) {
    toast(e.message, 5000);
    return false;
  }
};

// Abschnitt im Teilen-Dialog, nur für Besitzer
export async function workspaceSection(body, boardId, reload) {
  let meta, list;
  try {
    [meta, { workspaces: list }] = await Promise.all([api(`/api/boards/${boardId}`), api('/api/workspaces')]);
  } catch {
    return;
  }
  const cur = meta.workspace, board = { id: boardId, name: meta.name };
  const targets = list.filter((w) => mayArrange(w) && w.id !== cur?.id);
  const box = h('div', { class: 'share-block', id: 'share-workspace' }, h('div', { class: 'label' }, T('Arbeitsbereich')));
  body.append(box);
  if (cur) {
    box.append(h('div', { class: 'row wrap' }, h('span', {}, T`Liegt in „${cur.name}“. Alle Mitglieder dort haben Zugriff.`),
      h('button', { type: 'button', class: 'btn small', onclick: async () => (await takeOut(cur.id, board)) && reload() }, T('Herausnehmen'))));
  }
  if (!targets.length) {
    if (!cur) box.append(h('p', { class: 'muted small' }, T('Arbeitsbereiche legst du in der Übersicht links an. Dort gelten Rechte für mehrere Boards auf einmal.')));
    return;
  }
  const pick = h('select', { 'aria-label': T('Arbeitsbereich') }, targets.map((w) => h('option', { value: w.id }, w.name)));
  box.append(h('div', { class: 'row wrap' }, pick, h('button', { type: 'button', class: 'btn small', onclick: async () => (await addToWorkspace(pick.value, board)) && reload() }, T('Ansehen, wer Zugriff bekommt …'))));
}

/* ---------------- Anlegen und bearbeiten ---------------- */

function editDialog(title, cur, save) {
  return new Promise((resolve) => {
    let out = null;
    const name = h('input', { type: 'text', value: cur.name, maxlength: 80, required: true, id: 'ws-name' });
    const text = h('textarea', { rows: 5, maxlength: 2000, id: 'ws-description' });
    text.value = cur.description;
    const m = modal(title, h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      try {
        out = await save({ name: name.value, description: text.value });
        m.close();
      } catch (ex) {
        toast(ex.message, 5000);
      }
    } }, h('label', {}, T('Name'), name), h('label', {}, T('Beschreibung (steht oben auf der Übersichtsseite)'), text),
    h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Speichern')))), { onClose: () => resolve(out) });
    name.focus();
  });
}

// Ergebnis: Kennung des neuen Arbeitsbereichs oder null
export const newWorkspace = async () => (await editDialog(T('Arbeitsbereich anlegen'), { name: '', description: '' }, (b) => api('/api/workspaces', { method: 'POST', body: b })))?.id || null;

/* ---------------- Mitglieder ---------------- */

function membersDialog(wid, { left, changed }) {
  const body = h('div', { class: 'form share', id: 'ws-members' });
  const m = modal(T('Mitglieder des Arbeitsbereichs'), body, { onClose: changed });
  const act = async (fn) => {
    try {
      await fn();
    } catch (e) {
      toast(e.message, 5000);
    }
    await paint();
  };
  let role0 = 'viewer'; // zuletzt gewählte Rolle, auch für die nächste Person
  const paint = async () => {
    let w, c = { people: [], teams: [] };
    try {
      w = await api('/api/workspaces/' + wid);
      if (w.role === 'manager') c = await api(`/api/workspaces/${wid}/candidates`);
    } catch (e) {
      body.replaceChildren(h('p', { role: 'alert' }, e.message));
      return;
    }
    const url = `/api/workspaces/${wid}/members`, manage = w.role === 'manager';
    const parts = [];
    if (manage) {
      const who = h('select', { 'aria-label': T('Person oder Team'), id: 'ws-who' }, h('option', { value: '' }, T('Per E-Mail-Adresse')),
        c.teams.length ? h('optgroup', { label: T('Deine Teams') }, c.teams.map((t) => h('option', { value: 't' + t.id }, t.name))) : null,
        c.people.length ? h('optgroup', { label: T('Aus deinen Teams') }, c.people.map((p) => h('option', { value: 'u' + p.id }, `${p.name} (${p.teams.join(', ')})`))) : null);
      const mail = h('input', { type: 'email', placeholder: T('E-Mail-Adresse'), 'aria-label': T('E-Mail-Adresse'), autocomplete: 'off', id: 'ws-mail' });
      const role = h('select', { 'aria-label': T('Rolle'), id: 'ws-role' }, roleOptions(role0));
      role.onchange = () => (role0 = role.value);
      who.onchange = () => mail.classList.toggle('hidden', !!who.value);
      parts.push(h('form', { class: 'invite', onsubmit: (e) => {
        e.preventDefault();
        const id = who.value.slice(1), target = !who.value ? { email: mail.value.trim() } : who.value[0] === 't' ? { teamId: id } : { userId: id };
        // Abgelehnt, etwa wegen eines Tippfehlers: Die Eingabe bleibt stehen
        api(url, { method: 'POST', body: { ...target, role: role.value } }).then(() => {
          toast(T('Hinzugefügt'));
          return paint();
        }).catch((ex) => toast(ex.message, 5000));
      } }, h('div', { class: 'label' }, T('Person oder Team hinzufügen')), h('div', { class: 'invite-row' }, who, mail, role, h('button', { type: 'submit', class: 'btn primary' }, T('Hinzufügen'))),
      h('p', { class: 'muted small' }, w.boards.length === 1 ? T('Die Rolle gilt sofort für 1 Board in diesem Arbeitsbereich und für alle, die noch dazukommen.') : T`Die Rolle gilt sofort für ${w.boards.length} Boards in diesem Arbeitsbereich und für alle, die noch dazukommen.`),
      h('p', { class: 'muted small' }, T('„Verwalten“ erlaubt, Mitglieder zu ändern und den Arbeitsbereich zu löschen. An den Boards ergibt es „Bearbeiten“, nie die Rechte eines Besitzers. Hat jemand am Board schon mehr Rechte, bleiben sie. Externe Mitglieder eines Teams bekommen über das Team keinen Zugriff.'))));
    }
    parts.push(h('div', { class: 'members' }, w.members.map((x) => h('div', { class: 'member', 'data-ws-member': x.id }, badge(x),
      h('div', { class: 'member-name' }, h('b', {}, x.name), x.team ? h('span', { class: 'muted small' }, x.size === 1 ? T('Team, 1 Person ohne Externe') : T`Team, ${x.size} Personen ohne Externe`) : null),
      manage ? h('select', { 'aria-label': T`Rolle von ${x.name}`, onchange: (e) => act(async () => {
        await api(`${url}/${x.id}`, { method: 'PATCH', body: { role: e.target.value } });
        toast(T('Rolle geändert'));
      }) }, roleOptions(x.role)) : h('span', { class: 'muted small' }, ROLE[x.role]),
      manage || x.me ? h('button', { class: 'btn small' + (x.me ? ' danger' : ''), 'aria-label': x.me ? null : T`${x.name} entfernen`, onclick: async () => {
        if (x.me) {
          if (!(await confirmDialog(T('Arbeitsbereich verlassen'), T('Du verlierst den Zugriff auf alle Boards, die du nur über diesen Arbeitsbereich öffnen kannst.'), T('Verlassen'), true))) return;
          try {
            await api(`${url}/${x.id}`, { method: 'DELETE' });
            m.close();
            left();
          } catch (e) {
            toast(e.message, 5000);
          }
          return;
        }
        act(async () => {
          await api(`${url}/${x.id}`, { method: 'DELETE' });
          toast(T('Entfernt'));
        });
      } }, x.me ? T('Verlassen') : T('Entfernen')) : null))));
    body.replaceChildren(...parts);
  };
  paint();
}

/* ---------------- Übersichtsseite ---------------- */

let round = 0; // nur die Antwort auf den letzten Abruf zählt
let shown = null; // zuletzt gezeichneter Stand, damit das regelmäßige Neuladen nichts unnötig ersetzt

/* box: Bereich der Startseite. ctx.boards: eigene und geteilte Boards der Übersicht, ctx.card: Karte eines Boards, ctx.reload: Übersicht neu
   laden, ctx.leave: Arbeitsbereich ist weg oder nicht mehr zugänglich, ctx.current: Ist dieser Arbeitsbereich noch zu sehen? */
export async function renderWorkspace(box, wid, ctx) {
  const mine = ++round;
  let w;
  try {
    w = await api('/api/workspaces/' + encodeURIComponent(wid), { quiet: true });
  } catch (e) {
    if (mine !== round || !ctx.current()) return;
    if (e.status === 404) {
      box.replaceChildren();
      shown = null;
      toast(e.message);
      ctx.leave();
    } else if (!box.childElementCount || box.querySelector('#ws-error')) {
      // Was schon zu sehen ist, bleibt stehen; das regelmäßige Neuladen versucht es wieder
      shown = null;
      const had = box.contains(document.activeElement);
      const retry = h('button', { class: 'btn', onclick: async () => {
        retry.disabled = true;
        await renderWorkspace(box, wid, ctx.fresh());
      } }, T('Erneut versuchen'));
      box.replaceChildren(h('div', { class: 'dash-empty', id: 'ws-error', role: 'alert' }, h('p', {}, T('Der Arbeitsbereich ließ sich nicht laden.')), e.message ? h('p', { class: 'muted small' }, e.message) : null, retry));
      if (had) retry.focus();
    }
    return;
  }
  if (mine !== round || !ctx.current()) return;
  const byId = new Map(ctx.boards.map((b) => [b.id, b]));
  const state = JSON.stringify([w, w.boards.map((b) => byId.get(b.id))]);
  if (state === shown && box.childElementCount) return;
  shown = state;
  // Nach dem Neuzeichnen steht der Fokus wieder am selben Knopf
  const focused = box.contains(document.activeElement) ? document.activeElement.closest('[data-key]')?.dataset.key : null;
  const url = '/api/workspaces/' + w.id, arrange = mayArrange(w);
  const again = async (key) => {
    await ctx.reload();
    await renderWorkspace(box, wid, ctx.fresh());
    if (key) box.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus();
  };
  const run = async (fn, key, done) => {
    try {
      await fn();
      if (done) toast(done);
    } catch (e) {
      toast(e.message, 5000);
    }
    await again(key);
  };
  const groups = [{ id: null, name: '' }, ...w.sections].map((s) => ({ ...s, boards: w.boards.filter((b) => b.sectionId === s.id) }));
  const save = (list, key, done) => run(() => api(url + '/order', { method: 'PUT', body: { stand: w.stand, sections: list.map((g) => ({ id: g.id, boards: g.boards.map((b) => b.id) })) } }), key, done);
  const swapped = (list, i, j) => {
    const out = [...list];
    [out[i], out[j]] = [out[j], out[i]];
    return out;
  };
  const icon = (key, label, name, onclick, disabled = false) => h('button', { class: 'icon-btn small', 'data-key': key, title: label, 'aria-label': label, html: ICONS[name] || name, disabled, onclick });

  const boardMenu = (g, b, i) => (e) => {
    const key = 'board-' + b.id, put = (boards) => save(groups.map((x) => (x.id === g.id ? { ...x, boards } : x)), key, T('Reihenfolge geändert'));
    const owner = byId.get(b.id)?.role === 'owner';
    menu(e.currentTarget, [
      { header: b.name },
      arrange && i > 0 ? { label: T('Nach vorn'), icon: '←', onClick: () => put(swapped(g.boards, i, i - 1)) } : null,
      arrange && i < g.boards.length - 1 ? { label: T('Nach hinten'), icon: '→', onClick: () => put(swapped(g.boards, i, i + 1)) } : null,
      ...(arrange ? groups.filter((x) => x.id !== g.id).map((x) => ({
        label: x.id ? T`In „${x.name}“ verschieben` : T('Aus dem Abschnitt nehmen'), icon: 'folder',
        onClick: () => save(groups.map((y) => (y.id === g.id ? { ...y, boards: y.boards.filter((z) => z.id !== b.id) } : y.id === x.id ? { ...y, boards: [...y.boards, b] } : y)), key, T('Verschoben')),
      })) : []),
      w.role === 'manager' || owner ? { label: T('Aus dem Arbeitsbereich nehmen …'), icon: 'close', danger: true, onClick: async () => (await takeOut(w.id, b)) && again('title') } : null,
    ].filter(Boolean), { placement: 'bottom' });
  };
  const item = (g, b, i) => {
    const full = byId.get(b.id);
    return h('div', { class: 'ws-board', 'data-ws-board': b.id },
      full ? ctx.card(full) : h('a', { class: 'board-card', href: '/board/' + b.id }, h('div', { class: 'board-info' }, h('div', { class: 'board-name' }, b.name))),
      arrange || full?.role === 'owner' ? h('button', { class: 'btn small', 'data-key': 'board-' + b.id, 'aria-label': T`„${b.name}“ im Arbeitsbereich anordnen`, 'aria-haspopup': 'menu', onclick: boardMenu(g, b, i) }, T('Anordnen')) : null);
  };
  const section = (g, i) => {
    if (!g.id && !g.boards.length) return null;
    const last = groups.length - 1;
    const head = g.id ? h('div', { class: 'dash-section-head' }, h('h3', {}, g.name),
      arrange ? h('div', { class: 'row' },
        icon('up-' + g.id, T`Abschnitt „${g.name}“ nach oben`, '↑', () => save(swapped(groups, i, i - 1), 'up-' + g.id, T('Reihenfolge geändert')), i <= 1),
        icon('down-' + g.id, T`Abschnitt „${g.name}“ nach unten`, '↓', () => save(swapped(groups, i, i + 1), 'down-' + g.id, T('Reihenfolge geändert')), i >= last),
        icon('name-' + g.id, T`Abschnitt „${g.name}“ umbenennen`, 'edit', async () => {
          if (await askName(T('Abschnitt umbenennen'), T('Name'), g.name, (name) => api(`${url}/sections/${g.id}`, { method: 'PATCH', body: { name } }))) await again('name-' + g.id);
        }),
        icon('drop-' + g.id, T`Abschnitt „${g.name}“ löschen`, 'trash', async () => {
          if (await confirmDialog(T('Abschnitt löschen'), T`Der Abschnitt „${g.name}“ entfällt. Seine Boards bleiben im Arbeitsbereich.`, T('Löschen'), true)) run(() => api(`${url}/sections/${g.id}`, { method: 'DELETE' }), 'title');
        })) : null) : null;
    return h('section', { class: 'ws-section', 'data-ws-section': g.id || '', 'aria-label': g.name || T('Ohne Abschnitt') }, head,
      g.boards.length ? h('div', { class: 'dash-boards' }, g.boards.map((b, n) => item(g, b, n))) : h('p', { class: 'muted small' }, T('Noch keine Boards in diesem Abschnitt.')));
  };

  const addBoard = () => {
    const own = ctx.boards.filter((b) => b.role === 'owner' && !b.archived && !w.boards.some((x) => x.id === b.id)).sort((a, b) => b.updatedAt - a.updatedAt);
    if (!own.length) return toast(T('Du hast kein weiteres eigenes Board, das du hineinlegen könntest.'), 5000);
    const pick = h('select', { id: 'ws-pick' }, own.map((b) => h('option', { value: b.id }, b.name)));
    const into = h('select', { id: 'ws-into' }, groups.map((g) => h('option', { value: g.id || '' }, g.name || T('Ohne Abschnitt'))));
    const m = modal(T('Board hinzufügen'), h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      m.close();
      if (await addToWorkspace(w.id, own.find((b) => b.id === pick.value), into.value || null)) again('add-board');
    } }, h('label', {}, T('Eigenes Board'), pick), h('label', {}, T('Abschnitt'), into), h('p', { class: 'muted small' }, T('Hineinlegen kannst du Boards, die dir gehören oder die du mitbesitzt. Vorher siehst du, wer Zugriff bekommt.')),
    h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Weiter')))));
    pick.focus();
  };
  const button = (key, label, name, onclick, cls = '') => h('button', { class: 'btn small ' + cls, 'data-key': key, onclick }, h('span', { html: ICONS[name] }), label);
  const actions = [
    arrange ? button('add-board', T('Board hinzufügen'), 'plus', addBoard, 'primary') : null,
    arrange ? button('add-section', T('Abschnitt anlegen'), 'frame', async () => {
      if (await askName(T('Abschnitt anlegen'), T('Name'), '', (name) => api(url + '/sections', { method: 'POST', body: { name } }))) await again('add-section');
    }) : null,
    button('members', T('Mitglieder'), 'users', () => membersDialog(w.id, { left: () => ctx.reload().then(ctx.leave), changed: () => ctx.current() && again('members') })),
    arrange ? button('edit', T('Bearbeiten'), 'edit', async () => {
      if (await editDialog(T('Arbeitsbereich bearbeiten'), w, (b) => api(url, { method: 'PATCH', body: b }))) again('edit');
    }) : null,
    w.role === 'manager' ? button('delete', T('Löschen'), 'trash', async () => {
      if (!(await confirmDialog(T('Arbeitsbereich löschen'), T`„${w.name}“ wird mit seinen Abschnitten gelöscht. Die Boards bleiben erhalten, aber wer sie nur über den Arbeitsbereich öffnen kann, verliert sofort den Zugriff.`, T('Löschen'), true))) return;
      try {
        await api(url, { method: 'DELETE' });
        shown = null;
        await ctx.reload();
        ctx.leave();
      } catch (e) {
        toast(e.message, 5000);
      }
    }) : null,
  ];
  const parts = groups.map(section).filter(Boolean);
  keepFocus(box, () => box.replaceChildren(
    h('div', { class: 'dash-section-head ws-head' }, h('h2', { id: 'ws-title', tabindex: -1, 'data-key': 'title' }, w.name), h('div', { class: 'row wrap' }, actions)),
    w.description ? h('p', { class: 'ws-description' }, w.description) : '',
    ...(w.boards.length || w.sections.length ? parts : [h('div', { class: 'dash-empty' }, arrange ? T('Noch keine Boards. Lege eigene Boards hinein und ordne sie in Abschnitten.') : T('Noch keine Boards in diesem Arbeitsbereich.'))])));
  if (focused) box.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
}
