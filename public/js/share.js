// Teilen-Dialog: Link-Freigabe und Mitglieder eines Boards verwalten
import { T, LOCALE } from './i18n.js';
import { existing, h, api, modal, toast, initials, confirmDialog, promptDialog, relTime, ICONS } from './util.js';
import { linkField, qrButton } from './qr-dialog.js';
import { templateLinksSection } from './template-links-ui.js';
import { classSection, loadClass } from './board-class.js';
import { workspaceSection } from './workspaces.js';

const ENDS = T('Gastlinks, Einbettungen und Vorlagenlinks, die ein Mitbesitzer erstellt hat, gelten ohne diese Rolle nicht mehr.');

const LINK_OPTIONS = [
  ['private', T('🔒 Nur eingeladene Personen')],
  ['view', T('👁️ Alle angemeldeten Nutzer mit dem Link können ansehen')],
  ['comment', T('💬 Alle angemeldeten Nutzer mit dem Link können kommentieren')],
  ['edit', T('✏️ Alle angemeldeten Nutzer mit dem Link können bearbeiten')],
];
const ROLE_OPTIONS = [['editor', T('bearbeiten')], ['commenter', T('kommentieren')], ['viewer', T('ansehen')]];
const LINK_LEVELS = LINK_OPTIONS.map(([v]) => v);
const ROLE_TEXT = { owner: T('Mitbesitzer'), editor: T('darf bearbeiten'), contributor: T('darf Notizen beitragen'), commenter: T('darf kommentieren'), viewer: T('darf ansehen') };
// owner: Mitbesitzer anbieten (nur der Besitzer selbst ernennt sie)
const roleSelect = (cur, onchange, owner = false) => h('select', { onchange }, [...(owner ? [['owner', T('Mitbesitzer')]] : []), ...ROLE_OPTIONS].map(([v, l]) => h('option', { value: v, selected: v === cur }, l)));

// Kennwort für einen Link: Zustand, Setzen, Ändern und Entfernen. save(password) schickt es ab, null entfernt es.
// Der Server speichert nur einen Hash, deshalb lässt es sich hier nicht noch einmal anzeigen.
const askPassword = () => promptDialog(T('Kennwort für den Link'), T('Neues Kennwort (mindestens 8 Zeichen). Gib es getrennt vom Link weiter, es wird später nicht mehr angezeigt.'));
function passwordRow({ has, required, save }) {
  const send = async (password, done) => {
    try {
      await save(password);
      toast(done);
    } catch (ex) {
      toast(ex.message, 5000);
    }
  };
  return h('div', { class: 'row wrap link-password' },
    h('span', { class: 'muted small' }, has ? T('🔑 Mit Kennwort geschützt') : T('Ohne Kennwort')),
    h('button', { type: 'button', class: 'btn small', onclick: async () => {
      const password = await askPassword();
      if (password) send(password, T('Kennwort gespeichert. Wer nur über den Link hineinkommt, gibt es beim nächsten Öffnen ein.'));
    } }, has ? T('Kennwort ändern …') : T('Kennwort setzen …')),
    has && !required ? h('button', { type: 'button', class: 'btn small', onclick: async () => {
      if (await confirmDialog(T('Kennwort entfernen'), T('Danach genügt der Link, um das Board zu öffnen.'), T('Entfernen'), true)) send(null, T('Kennwort entfernt'));
    } }, T('Kennwort entfernen')) : null);
}

// onClose: z. B. Startseite neu laden, damit Team, Freigabe und Mitglieder sofort stimmen
export async function openShareDialog(boardId, { me, onLeave, onClose } = {}) {
  const root = h('div');
  const m = modal(T('Board teilen'), root, { onClose });
  const url = `${location.origin}/board/${boardId}`;
  // Ohne die Angabe lieber das Häkchen zeigen als eine funktionierende Benachrichtigung verstecken
  const { mailEnabled = true } = await api('/api/config', { quiet: true }).catch(() => ({}));

  // Die Abschnitte laden nacheinander. Kommt währenddessen eine Änderung dazu, beginnt ein neuer Aufbau; der ältere schreibt dann nur noch in seinen
  // eigenen, schon ausgehängten Teil und bringt keine Abschnitte mit altem Stand in den Dialog.
  let round = 0;
  // Was zwischen zwei Einladungen gewählt ist, und die Abschnitte mit Links, die nur einmal zu sehen sind, überstehen den Neuaufbau
  const chosen = { role: null, notify: mailEnabled };
  let extras = null;
  // keep: Freigaben und Links sind unberührt geblieben, etwa nach einer Einladung
  async function render(keep = false) {
    const mine = ++round;
    let info;
    try {
      info = await api(`/api/boards/${boardId}/members`);
    } catch (e) {
      // Nach einer gelungenen Einladung stehen noch Links da, die es nur einmal zu sehen gibt
      if (mine === round) keep ? toast(e.message, 5000) : (root.textContent = e.message);
      return;
    }
    const owner = info.myRole === 'owner';
    const manage = !!info.canManage; // Besitzer oder, wenn er es erlaubt, Bearbeitende
    const cls = owner ? await loadClass(boardId) : null, limits = cls?.now || {}; // Grenzen der Vertraulichkeitsstufe
    if (mine !== round) return;
    const body = h('div', { class: 'form share' });
    root.replaceChildren(body);

    // Link
    body.append(h('div', {}, h('div', { class: 'label' }, T('Link zum Board')), linkField(url, T('Link zum Board'))));

    const access = h('select', { disabled: !owner, onchange: async (e) => {
      try {
        const change = { linkAccess: e.target.value };
        // Verlangt die Installation ein Kennwort, gehört es zur neuen Freigabe gleich dazu
        if (info.linkPasswordRequired && !info.hasLinkPassword && info.linkAccess === 'private' && change.linkAccess !== 'private') {
          change.linkPassword = await askPassword();
          if (!change.linkPassword) {
            access.value = info.linkAccess;
            return;
          }
        }
        await api(`/api/boards/${boardId}`, { method: 'PATCH', body: change });
        info.linkAccess = change.linkAccess;
        if (change.linkPassword) info.hasLinkPassword = true;
        showPassword();
        toast(T('Zugriff geändert'));
      } catch (ex) {
        access.value = info.linkAccess;
        toast(ex.message);
      }
    // Stufen, die die Administration abgeschaltet hat, stehen gar nicht erst zur Wahl
    } }, LINK_OPTIONS.filter(([v]) => !limits.noLinks || v === 'private').filter(([v]) => !info.linkMax || v === info.linkAccess || LINK_LEVELS.indexOf(v) <= LINK_LEVELS.indexOf(info.linkMax)).map(([v, l]) => h('option', { value: v, selected: v === info.linkAccess }, l)));
    const passwordBox = h('div');
    const showPassword = () => {
      passwordBox.hidden = !owner || info.linkAccess === 'private';
      if (passwordBox.hidden) return;
      passwordBox.replaceChildren(passwordRow({ has: info.hasLinkPassword, required: info.linkPasswordRequired, save: async (linkPassword) => {
        await api(`/api/boards/${boardId}`, { method: 'PATCH', body: { linkPassword } });
        info.hasLinkPassword = linkPassword !== null;
        showPassword();
      } }));
    };
    showPassword();
    body.append(h('label', {}, T('Wer hat über den Link Zugriff?'), access),
      info.linkExpireDays ? h('p', { class: 'muted small' }, info.linkExpireDays === 1 ? T('Eine Link-Freigabe endet, wenn sie einen Tag lang niemand nutzt.') : T`Eine Link-Freigabe endet, wenn sie ${info.linkExpireDays} Tage lang niemand nutzt.`) : '',
      limits.noLinks ? h('p', { class: 'muted small' }, T`Die Vertraulichkeitsstufe „${limits.name}“ erlaubt keine Link-Freigabe.`) : '', passwordBox);
    if (cls) body.append(classSection(boardId, cls, () => render()));

    // Einladen: über die genaue E-Mail-Adresse oder aus den eigenen Teams – eine Suche über alle Nutzenden gibt es nicht
    if (manage) {
      const input = h('input', { type: 'email', placeholder: T('E-Mail-Adresse'), autocomplete: 'off', inputmode: 'email' });
      const role = h('select', { 'aria-label': T('Rolle') }, ROLE_OPTIONS.map(([v]) => h('option', { value: v, selected: v === (chosen.role || info.defaultRole) }, ROLE_TEXT[v])));
      const notify = h('input', { type: 'checkbox', checked: chosen.notify });
      role.addEventListener('change', () => (chosen.role = role.value));
      notify.addEventListener('change', () => (chosen.notify = notify.checked));
      const add = async (body) => {
        try {
          const r = await api(`/api/boards/${boardId}/members`, { method: 'POST', body: { ...body, role: role.value, notify: notify.checked } });
          toast(r.already ? T('Diese Person ist bereits Mitglied mit dieser Rolle') : r.roleChanged ? T('Bereits Mitglied – die Rolle wurde geändert') : r.invited ? T('Einladung verschickt – sobald die Person ein Konto hat, ist das Board geteilt') : r.mailed ? T('Eingeladen – E-Mail wurde verschickt') : mailEnabled ? T('Eingeladen – die Person sieht es in ihrer Glocke') : T('Eingeladen – die Person sieht es in ihrer Glocke. Eine E-Mail gibt es ohne Mailserver nicht: Gib den Link selbst weiter.'), mailEnabled ? 4000 : 8000);
          render(true);
        } catch (ex) {
          // Adresse ohne Konto: erst nachfragen, dann zur Registrierung einladen
          if (ex.code === 'not_registered' && !body.inviteUnregistered) {
            if (!mailEnabled) return toast(T('Zu dieser E-Mail-Adresse gibt es noch kein Konto. Ohne Mailserver geht keine Einladung hinaus: Gib den Link selbst weiter.'), 8000);
            if (await confirmDialog(T('Keine registrierte Adresse'), T`${body.email} ist nicht registriert. Soll eine Einladung per E-Mail verschickt werden? Sobald die Person ein Konto hat, ist das Board automatisch mit ihr geteilt.`, T('Einladung verschicken'))) add({ ...body, inviteUnregistered: true });
            return;
          }
          toast(ex.message, 5000);
        }
      };
      const invite = (e) => {
        e.preventDefault();
        if (input.value.trim()) add({ email: input.value.trim() });
      };
      const teamBox = h('div', { class: 'share-candidates' });
      body.append(h('form', { class: 'invite', onsubmit: invite },
        h('div', { class: 'label' }, T('Personen einladen')),
        h('div', { class: 'invite-row' }, input, role, h('button', { type: 'submit', class: 'btn primary' }, T('Einladen'))),
        mailEnabled ? h('label', { class: 'check' }, notify, T('Per E-Mail benachrichtigen')) : h('p', { class: 'muted small' }, T('Es ist kein Mailserver eingerichtet: Eingeladene sehen die Einladung in ihrer Glocke, den Link gibst du selbst weiter.')),
        teamBox));
      // Vorschläge: Personen aus gemeinsamen Teams
      api(`/api/boards/${boardId}/share-candidates`).then(({ candidates }) => {
        if (!candidates.length) return;
        const list = h('div', { class: 'candidate-list' });
        for (const c of candidates) {
          list.append(h('button', { type: 'button', class: 'candidate', title: T`Team: ${c.teams.join(', ')}`, onclick: () => add({ userId: c.id }) },
            h('span', { class: 'avatar xs', style: { background: c.color } }, initials(c.displayName)),
            h('span', { class: 'candidate-name' }, c.displayName, h('span', { class: 'muted small' }, T('Team: ') + c.teams.join(', '))),
            h('span', { class: 'muted small' }, T('+ einladen'))));
        }
        teamBox.append(h('div', { class: 'label' }, T('Aus deinen Teams')), list);
      }).catch(() => {});
    }

    // Offene Zugriffsanfragen; Platz vorab reservieren, damit die Reihenfolge stabil bleibt
    if (manage) {
      const requestBox = h('div');
      body.append(requestBox);
      await requestSection(requestBox, boardId, () => render(true));
    }

    // Mitglieder
    const row = (u, roleLabel, controls) => h('div', { class: 'member' },
      h('span', { class: 'avatar sm', style: { background: u.color } }, initials(u.displayName)),
      h('div', { class: 'member-name' }, h('b', {}, u.displayName + (me && u.id === me.id ? T(' (du)') : '')), u.email ? h('span', { class: 'muted small' }, u.email) : null),
      controls || h('span', { class: 'muted small' }, roleLabel));
    const list = h('div', { class: 'members' });
    if (info.owner) list.append(row(info.owner, T('Besitzer')));
    // Eingeladene Adressen ohne Konto
    for (const p of info.pending || []) {
      list.append(h('div', { class: 'member' },
        h('span', { class: 'avatar sm' }, '✉'),
        h('div', { class: 'member-name' }, h('b', {}, p.email), h('span', { class: 'muted small' }, T`Einladung verschickt · noch nicht registriert · ${relTime(p.createdAt)}`)),
        h('button', { class: 'btn small', onclick: async () => {
          await api(`/api/boards/${boardId}/pending/${p.id}`, { method: 'DELETE' }).catch((e) => toast(e.message));
          render(true);
        } }, T('Zurückziehen'))));
    }
    const picked = new Set(), others = info.members.filter((x) => (!me || x.id !== me.id) && (info.mainOwner || (manage && x.role !== 'owner')));
    for (const mem of info.members) {
      let controls = null;
      const self = me && mem.id === me.id;
      // Mitbesitzer ändert nur der Besitzer selbst
      if (info.mainOwner || (manage && !self && mem.role !== 'owner')) {
        controls = h('div', { class: 'row' },
          roleSelect(mem.role, async (e) => {
            if (e.target.value === 'owner' && !(await confirmDialog(T('Mitbesitzer ernennen'), T`${mem.displayName} verwaltet dann wie du Freigaben, Mitglieder, Team, Gastlinks und Archiv und sieht verborgene Bereiche. Löschen, den Besitz übertragen und Mitbesitzer ernennen kannst weiterhin nur du.`, T('Ernennen')))) {
              e.target.value = mem.role;
              return;
            }
            if (mem.role === 'owner' && e.target.value !== 'owner' && !(await confirmDialog(T('Rolle ändern'), ENDS, T('Rolle ändern')))) {
              e.target.value = mem.role;
              return;
            }
            try {
              await api(`/api/boards/${boardId}/members/${mem.id}`, { method: 'PATCH', body: { role: e.target.value } });
              const was = mem.role;
              mem.role = e.target.value;
              toast(T('Rolle geändert'));
              if (was === 'owner') render(); // Die Links dieser Person haben damit geendet
            } catch (ex) {
              e.target.value = mem.role;
              toast(ex.message);
            }
          }, info.mainOwner),
          h('button', { type: 'button', class: 'btn small', title: T('Entfernen'), onclick: async () => {
            if (mem.role === 'owner' && !(await confirmDialog(T('Mitbesitzer entfernen'), T`${mem.displayName} verliert den Zugriff. Gastlinks, Einbettungen und Vorlagenlinks, die diese Person erstellt hat, gelten danach nicht mehr.`, T('Entfernen'), true))) return;
            try {
              await api(`/api/boards/${boardId}/members/${mem.id}`, { method: 'DELETE' });
              render(mem.role !== 'owner'); // Die Links von Mitbesitzern enden mit ihnen
            } catch (ex) {
              toast(ex.message);
            }
          } }, T('Entfernen')));
      } else if (self) {
        controls = h('button', { type: 'button', class: 'btn small danger', onclick: async () => {
          // Mitbesitzer erfahren Team und Arbeitsbereich auch, ohne dazuzugehören
          const { team, inWorkspace } = await api(`/api/boards/${boardId}`);
          if (!(await confirmDialog(T('Board verlassen'), [team?.mine || inWorkspace ? T('Deine persönliche Einladung endet. Über Team oder Arbeitsbereich bleibt das Board für dich erreichbar, womöglich mit einer anderen Rolle.') : T('Du verlierst den Zugriff auf dieses Board, bis du erneut eingeladen wirst.'), ...(mem.role === 'owner' ? [ENDS] : [])].join(' '), T('Verlassen'), true))) return;
          try {
            await api(`/api/boards/${boardId}/members/${mem.id}`, { method: 'DELETE' });
            m.close();
            onLeave ? onLeave() : (location.href = '/');
          } catch (ex) {
            toast(ex.message);
          }
        } }, T('Board verlassen'));
      }
      const line = row(mem, ROLE_TEXT[mem.role] || mem.role, controls);
      if (others.length > 1 && others.includes(mem)) line.prepend(h('input', { type: 'checkbox', class: 'member-pick', 'data-member': mem.id, 'aria-label': T`${mem.displayName} auswählen`, onchange: (e) => {
        if (e.target.checked) picked.add(mem.id);
        else picked.delete(mem.id);
        paintBar();
      } }));
      list.append(line);
    }
    const memberBar = h('div', { class: 'trash-bar', id: 'member-bar', role: 'group', 'aria-label': T('Ausgewählte Mitglieder') });
    const paintBar = () => {
      const n = picked.size;
      const ends = () => (info.members.some((x) => picked.has(x.id) && x.role === 'owner') ? [ENDS] : []);
      const change = async (change, text) => {
        const keep = !ends().length;
        try {
          await api(`/api/boards/${boardId}/members/bulk`, { method: 'POST', body: { userIds: [...picked], ...change } });
          toast(text);
        } catch (ex) {
          toast(ex.message, 5000);
        }
        render(keep);
      };
      const role = h('select', { disabled: !n, 'aria-label': T('Rolle der ausgewählten Mitglieder') }, h('option', { value: '' }, T('Rolle ändern …')), ROLE_OPTIONS.map(([v, l]) => h('option', { value: v }, l)));
      role.onchange = async () => {
        if (!role.value) return;
        if (ends().length && !(await confirmDialog(T('Rolle ändern'), ENDS, T('Rolle ändern')))) role.value = '';
        else await change({ role: role.value }, T('Rollen geändert'));
      };
      const all = h('input', { type: 'checkbox', checked: n === others.length, 'aria-label': T('Alle auswählen'), onchange: (e) => {
        picked.clear();
        if (e.target.checked) others.slice(0, 200).forEach((x) => picked.add(x.id));
        for (const x of list.querySelectorAll('[data-member]')) x.checked = picked.has(x.dataset.member);
        paintBar();
        memberBar.querySelector('input').focus();
      } });
      all.indeterminate = n > 0 && n < others.length;
      memberBar.replaceChildren(h('label', { class: 'trash-all' }, all, T('Alle auswählen')), h('span', { class: 'muted', role: 'status' }, n ? T`${n} von ${others.length} ausgewählt` : ''), h('span', { class: 'spacer' }), role,
        h('button', { type: 'button', class: 'btn small danger', disabled: !n, onclick: async () => {
          if (await confirmDialog(T('Mitglieder entfernen'), [n === 1 ? T('1 Person verliert den Zugriff als Mitglied dieses Boards.') : T`${n} Personen verlieren den Zugriff als Mitglieder dieses Boards.`, ...ends()].join(' '), T('Entfernen'), true)) await change({ remove: true }, T('Mitglieder entfernt'));
        } }, T('Entfernen')));
    };
    body.append(h('div', {}, h('div', { class: 'label' }, T`Mitglieder (${info.members.length + (info.owner ? 1 : 0)})`), others.length > 1 ? memberBar : '', list));
    if (others.length > 1) paintBar();

    if (owner) {
      await teamSection(body, boardId);
      await workspaceSection(body, boardId, () => render());
      if (mine !== round) return;
      if (!keep) extras = null;
      const key = JSON.stringify([limits.noGuests, limits.noLinks, limits.noCopy, info.linkPasswordRequired]);
      if (keep && extras?.key === key) body.append(extras.box);
      else {
        const box = h('div', { style: { display: 'contents' } });
        body.append(box);
        await linkSections(box, info, limits);
        if (mine === round) extras = { key, box };
      }
      rightsSection(body, boardId, info, limits);
      if (info.mainOwner) ownerSection(body, boardId, info, me, m);
    } else if (['viewer', 'commenter'].includes(info.myRole)) {
      // Wer nur ansehen oder kommentieren darf, bittet hier um mehr Rechte
      const box = h('div', { class: 'share-block' }, h('div', { class: 'label' }, T('Mehr Rechte anfragen')));
      body.append(box);
      box.append(await accessRequestForm(boardId, { current: info.myRole }));
    }

    // Hinweis auf Netzwerkadressen, falls lokal geöffnet
    if (/^(localhost|127\.)/.test(location.hostname)) {
      const lan = (await api('/api/info').catch(() => ({}))).addresses || [];
      if (lan.length) body.append(h('div', { class: 'hint' }, h('b', {}, T('Im lokalen Netzwerk erreichbar unter:')),
        ...lan.map((a) => h('code', {}, `http://${a}:${location.port || 80}/board/${boardId}`))));
    }
  }

  // Gastlinks, Vorlagenlinks, Einbettungen und Anzeigen
  async function linkSections(box, info, limits) {
    if (limits.noGuests) box.append(h('div', { class: 'share-block' }, h('div', { class: 'label' }, T('Gastlinks (ohne Konto)')), h('p', { class: 'muted small' }, T`Die Vertraulichkeitsstufe „${limits.name}“ erlaubt keine Gäste.`)));
    else await guestSection(box, boardId, info.linkPasswordRequired);
    if (!limits.noLinks && !limits.noCopy) await templateLinksSection(box, boardId);
    if (!limits.noLinks && !limits.noGuests) {
      await embedSection(box, boardId);
      await displaySection(box, boardId);
    }
  }

  await render();
  return m;
}

// Team: Board für alle Mitglieder eines Teams freigeben (mit einer Rolle für das ganze Team)
async function teamSection(body, boardId) {
  let meta, teams;
  try {
    [meta, { teams }] = await Promise.all([api(`/api/boards/${boardId}`), api('/api/teams')]);
  } catch {
    return;
  }
  const cur = meta.team;
  teams = teams.filter((t) => t.role !== 'external' || t.id === cur?.id); // Externe ordnen einem Team nichts zu
  if (!teams.length && !cur) {
    body.append(h('div', { class: 'share-block' }, h('div', { class: 'label' }, T('Team')), h('p', { class: 'muted small' }, T('Du bist in keinem Team. Teams legst du in der Übersicht links unter „Teams“ an – dann gelten Rechte für alle Mitglieder auf einmal.'))));
    return;
  }
  // Zugeordnetes Team, in dem man selbst nicht (mehr) Mitglied ist, trotzdem anzeigen
  const foreign = cur && !teams.some((t) => t.id === cur.id) ? [h('option', { value: cur.id, selected: true }, T`${cur.name} (du bist kein Mitglied)`)] : [];
  const team = h('select', {}, h('option', { value: '' }, T('– keinem Team zugeordnet –')), foreign, teams.map((t) => h('option', { value: t.id, selected: cur && cur.id === t.id }, t.name)));
  const role = roleSelect(cur ? cur.role : 'editor');
  // Fremdes Team oder dort nur extern: Der Server nimmt nur das Lösen an oder ein eigenes Team
  const note = cur && !cur.steers ? h('p', { class: 'muted small' }, T('Welche Rolle dieses Team hat, können nur seine Mitglieder ändern, Externe nicht. Du kannst die Zuordnung aufheben.')) : null;
  const paint = () => {
    const theirs = !!cur && !cur.steers && team.value === cur.id;
    role.disabled = theirs;
    note?.classList.toggle('hidden', !theirs);
  };
  paint();
  let saved = { team: team.value, role: role.value };
  const save = async () => {
    const sent = { team: team.value, role: role.value };
    try {
      await api(`/api/boards/${boardId}`, { method: 'PATCH', body: { teamId: sent.team || null, teamRole: sent.role } });
      saved = sent;
      toast(sent.team ? T('Board für das Team freigegeben') : T('Team-Zuordnung entfernt'));
    } catch (ex) {
      // Der Dialog zeigt, was gilt. Wurde inzwischen weitergewählt, entscheidet die Antwort darauf.
      if (team.value === sent.team && role.value === sent.role) {
        team.value = saved.team;
        role.value = saved.role;
        paint();
      }
      toast(ex.message);
    }
  };
  team.onchange = () => {
    paint();
    return save();
  };
  role.onchange = () => team.value && save();
  body.append(h('div', { class: 'share-block' }, h('div', { class: 'label' }, T('Team')),
    h('div', { class: 'row' }, team, h('span', { class: 'muted small' }, T('alle Mitglieder dürfen')), role), note));
}

// Was Bearbeitende verwalten dürfen und wer Inhalte aus dem Board mitnehmen darf
const COPY_OPTIONS = [['all', T('Alle mit Zugriff')], ['editors', T('Nur Bearbeitende')], ['owner', T('Nur Besitzer')]];
function rightsSection(body, boardId, info, limits) {
  const manage = h('input', { type: 'checkbox', checked: info.editorsManage });
  const copy = h('select', {}, COPY_OPTIONS.filter(([v]) => !limits.noCopy || v === 'owner').map(([v, l]) => h('option', { value: v, selected: v === info.copyPolicy }, l)));
  const noAi = info.aiOffered ? h('input', { type: 'checkbox', id: 'board-ai-off', checked: info.aiOff || limits.noAi, disabled: !!limits.noAi }) : null;
  const save = async (change) => {
    try {
      await api(`/api/boards/${boardId}`, { method: 'PATCH', body: change });
      Object.assign(info, change);
      toast(T('Einstellung gespeichert'));
    } catch (ex) {
      manage.checked = info.editorsManage;
      copy.value = info.copyPolicy;
      if (noAi) noAi.checked = info.aiOff;
      toast(ex.message);
    }
  };
  manage.onchange = () => save({ editorsManage: manage.checked });
  copy.onchange = () => save({ copyPolicy: copy.value });
  if (noAi) noAi.onchange = () => save({ aiOff: noAi.checked });
  body.append(h('div', { class: 'share-block share-rights' }, h('div', { class: 'label' }, T('Rechte auf diesem Board')),
    h('label', { class: 'check' }, manage, T('Bearbeitende dürfen Personen einladen, entfernen, ihre Rolle ändern und Zugriffsanfragen beantworten')),
    h('p', { class: 'muted small' }, T('Link-Freigabe, Gastlinks und Team verwalten weiterhin nur Besitzer und Mitbesitzer. Wer nur über den Link bearbeitet, verwaltet niemanden.')),
    h('label', {}, T('Kopieren und Exportieren'), copy),
    limits.noCopy ? h('p', { class: 'muted small' }, T`Die Vertraulichkeitsstufe „${limits.name}“ erlaubt das Kopieren nur Besitzern.`) : '',
    h('p', { class: 'muted small' }, T('Betrifft Exportieren, Drucken, Duplizieren, Vorlagen, das Herunterladen von Dateien und das Kopieren in andere Boards. Das ist kein technischer Kopierschutz: Wer das Board sieht, kann Inhalte zum Beispiel abfotografieren.')),
    noAi ? h('label', { class: 'check' }, noAi, T('KI-Funktionen auf diesem Board abschalten')) : '',
    !noAi ? '' : h('p', { class: 'muted small' }, limits.noAi ? T`Die Vertraulichkeitsstufe „${limits.name}“ erlaubt keine KI-Funktionen.` : T('Sonst dürfen Personen, die bearbeiten und kopieren dürfen, ausgewählte Texte an den KI-Dienst dieser Installation senden, jedes Mal nach Anzeige der Texte. Der Schalter allein schützt nicht sicher: Wer das Board kopieren darf, besitzt die Kopie und kann KI dort wieder zulassen. Schränke dafür auch das Kopieren ein.'))));
}

// Gastlinks: Zugang ohne Konto, befristet, zum Ansehen, Kommentieren oder (falls erlaubt) mit eigenen Notizen
async function guestSection(body, boardId, passwordRequired) {
  let info, maxDays = 30, contributions = false, noteLimit = 50;
  try {
    [info, { features: { guestMaxDays: maxDays = 30, guestContributions: contributions = false, guestNoteLimit: noteLimit = 50 } = {} }] = await Promise.all([api(`/api/boards/${boardId}/guest-links`), api(`/api/boards/${boardId}`)]);
  } catch {
    return;
  }
  const box = h('div', { class: 'share-block' }, h('div', { class: 'label' }, T('Gastlinks (ohne Konto)')));
  body.append(box);
  if (!info.enabled) {
    box.append(h('p', { class: 'muted small' }, T('Der Gastzugang ist in dieser Installation abgeschaltet. Ein Administrator kann ihn unter „Zusammenarbeit“ einschalten.')));
    return;
  }
  const role = h('select', { 'aria-label': T('Rolle') }, contributions ? h('option', { value: 'contributor' }, ROLE_TEXT.contributor) : null, h('option', { value: 'commenter', selected: true }, T('darf kommentieren')), h('option', { value: 'viewer' }, T('darf ansehen')));
  // Nur Laufzeiten bis zur Grenze der Administration anbieten
  const choices = [...new Set([1, 7, 14, 30, maxDays].filter((d) => d <= maxDays))].sort((a, b) => a - b);
  const days = h('select', { 'aria-label': T('Gültigkeit') }, choices.map((d) => h('option', { value: d, selected: d === Math.min(7, maxDays) }, d === 1 ? T('1 Tag') : T`${d} Tage`)));
  const label = h('input', { type: 'text', maxlength: 80, placeholder: T('Bezeichnung, z. B. „Workshop Kunde“') });
  const password = h('input', { type: 'text', 'data-passing': '', maxlength: 200, autocomplete: 'off', spellcheck: 'false', required: passwordRequired, placeholder: passwordRequired ? T('Kennwort (mindestens 8 Zeichen)') : T('Kennwort (optional, mindestens 8 Zeichen)'), 'aria-label': T('Kennwort für den Link') });
  const result = h('div');
  const list = h('div', { class: 'guest-links' });
  const renderList = (links) => {
    list.innerHTML = '';
    for (const l of links.filter((x) => !x.revoked)) {
      list.append(h('div', { class: 'member' },
        h('span', { class: 'avatar sm guest', html: ICONS.guest }),
        h('div', { class: 'member-name' }, h('b', {}, l.label || T('Gastlink')),
          h('span', { class: 'muted small' }, `${ROLE_TEXT[l.role]} · ${l.expired ? T('abgelaufen') : l.resting ? T('ruht') : T('gültig bis ') + new Date(l.expiresAt).toLocaleDateString(LOCALE)}`, l.guests === null ? null : T` · ${l.guests} Gast/Gäste`),
          l.expired ? null : passwordRow({ has: l.hasPassword, required: passwordRequired, save: async (value) => {
            await api(`/api/boards/${boardId}/guest-links/${l.id}`, { method: 'PATCH', body: { password: value } });
            renderList((await api(`/api/boards/${boardId}/guest-links`)).links);
          } })),
        h('button', { type: 'button', class: 'btn small danger', onclick: async () => {
          if (!(await confirmDialog(T('Gastlink sperren'), T('Der Link funktioniert danach nicht mehr, und alle darüber angemeldeten Gäste verlieren sofort den Zugriff.'), T('Sperren'), true))) return;
          try {
            await api(`/api/boards/${boardId}/guest-links/${l.id}`, { method: 'DELETE' });
            renderList((await api(`/api/boards/${boardId}/guest-links`)).links);
          } catch (ex) {
            toast(ex.message);
          }
        } }, T('Sperren'))));
    }
  };
  renderList(info.links);
  box.append(
    ...existing(h('p', { class: 'muted small' }, T('Gäste geben nur ihren Namen an und sehen ausschließlich dieses Board. Der Link läuft automatisch ab; danach werden die Gastzugänge gelöscht.')),
    contributions ? h('p', { class: 'muted small guest-contrib-hint' }, T`„Notizen beitragen“ heißt: Gäste legen bis zu ${noteLimit} eigene Notizen an, ändern nur diese, kommentieren und stimmen ab. Alles andere bleibt für sie unveränderlich.`) : null,
    h('div', { class: 'row wrap' }, role, days, label, password, h('button', { type: 'button', class: 'btn', onclick: async () => {
      try {
        const r = await api(`/api/boards/${boardId}/guest-links`, { method: 'POST', body: { role: role.value, days: Number(days.value), label: label.value, password: password.value || null } });
        const url = `${location.origin}/g/${r.token}`;
        const input = h('input', { type: 'text', value: url, readonly: true, onclick: (e) => e.target.select() });
        result.innerHTML = '';
        result.append(h('div', { class: 'hint' }, h('b', {}, T('Neuer Gastlink – jetzt kopieren, er wird nur einmal angezeigt:')),
          h('div', { class: 'copy-row' }, input, h('button', { type: 'button', class: 'btn', onclick: async () => {
            try {
              await navigator.clipboard.writeText(url);
            } catch {
              input.select();
              document.execCommand('copy');
            }
            toast(T('Gastlink kopiert'));
          } }, T('Kopieren')), qrButton(url, T('Gastlink')))));
        label.value = '';
        password.value = '';
        renderList((await api(`/api/boards/${boardId}/guest-links`)).links);
      } catch (ex) {
        toast(ex.message);
      }
    } }, T('Gastlink erstellen'))),
    result, list));
}

// Kopierbare Zeile bzw. kopierbarer Text mit Knopf
const copyRow = (field, done) => h('div', { class: 'copy-row' }, field, h('button', { type: 'button', class: 'btn', onclick: async () => {
  try {
    await navigator.clipboard.writeText(field.value);
  } catch {
    field.select();
    document.execCommand('copy');
  }
  toast(done);
} }, T('Kopieren')));

const DISPLAY_BLOCKED = {
  links: T('Die Administration hat Link-Freigaben abgeschaltet. Damit sind auch Displays gesperrt.'),
  password: T('Die Administration verlangt ein Kennwort für Links. Displays haben keines und sind deshalb gesperrt.'),
};

// Das Board auf einem Display ohne Anmeldung zeigen: Code eingeben, laufende Anzeigen trennen
async function displaySection(body, boardId) {
  const url = `/api/boards/${boardId}/displays`;
  let info;
  try {
    info = await api(url);
  } catch {
    return;
  }
  if (info.blocked === 'off') return;
  const box = h('div', { class: 'share-block', id: 'display-share' }, h('div', { class: 'label' }, T('Auf einem Display zeigen')));
  body.append(box);
  const list = h('div', { class: 'guest-links' });
  const reload = async () => paint((await api(url)).displays);
  const paint = (displays) => list.replaceChildren(...displays.map((d) => h('div', { class: 'member' },
    h('div', { class: 'member-name' }, h('b', {}, d.label || T('Display')), h('span', { class: 'muted small' }, T`bis ${new Date(d.expiresAt).toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' })}` + (d.createdBy ? ` · ${d.createdBy}` : ''))),
    h('button', { type: 'button', class: 'btn small danger', onclick: async (e) => {
      e.target.disabled = true;
      try {
        await api(`${url}/${d.id}`, { method: 'DELETE' });
        toast(T('Getrennt. Das Display zeigt das Board nach einigen Sekunden nicht mehr.'));
      } catch (ex) {
        toast(ex.message);
      }
      reload().catch(() => {});
    } }, T('Trennen')))));
  paint(info.displays);
  if (info.blocked) return box.append(h('p', { class: 'muted small' }, DISPLAY_BLOCKED[info.blocked] || ''), list);
  const code = h('input', { type: 'text', maxlength: 20, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'XXXX-XXXX', 'aria-label': T('Code vom Display'), required: true });
  const label = h('input', { type: 'text', maxlength: 80, placeholder: T('Bezeichnung (optional)'), 'aria-label': T('Bezeichnung (optional)') });
  const hours = h('select', { 'aria-label': T('Dauer') }, [1, 4, 8, 24].map((n) => h('option', { value: n, selected: n === 8 }, n === 1 ? T('1 Stunde') : T`${n} Stunden`)));
  const sure = h('input', { type: 'checkbox', required: true, id: 'display-sure' });
  box.append(
    h('p', { class: 'muted small' }, T`Öffne auf dem Gerät ${location.origin + '/display'} und gib hier den Code ein, den es anzeigt. Es zeigt dann dieses Board ohne Anmeldung, nur zum Ansehen und nur, was für alle sichtbar ist: ohne Kommentare, Namen, private und verborgene Inhalte.`),
    h('form', { class: 'display-form', onsubmit: async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('[type=submit]');
      btn.disabled = true;
      try {
        await api(url, { method: 'POST', body: { code: code.value, hours: Number(hours.value), label: label.value } });
        code.value = label.value = '';
        sure.checked = false;
        toast(T('Das Display ist verbunden.'));
        await reload();
      } catch (ex) {
        toast(ex.message, 5000);
      } finally {
        btn.disabled = false;
      }
    } },
    h('div', { class: 'row' }, code, hours, label),
    h('label', { class: 'check small' }, sure, T('Ich sehe den Code selbst auf dem Display vor mir. Codes aus einer Nachricht, einer E-Mail oder einem Anruf gebe ich nicht ein: Damit bekäme jemand anderes dieses Board zu sehen.')),
    h('button', { type: 'submit', class: 'btn' }, T('Display verbinden'))),
    list);
}

const EMBED_BLOCKED = {
  sites: T('Die Administration hat noch keine Seiten zum Einbetten erlaubt.'),
  links: T('Die Administration hat Link-Freigaben abgeschaltet. Damit ruhen auch Einbettungen.'),
  password: T('Die Administration verlangt ein Kennwort für Links. Einbettungen haben keines und ruhen deshalb.'),
};

// Einbettungen: das Board oder ein einzelner Frame zum Ansehen in anderen Seiten
async function embedSection(body, boardId) {
  let info;
  try {
    info = await api(`/api/boards/${boardId}/embeds`);
  } catch {
    return;
  }
  // Abgeschaltet ist der Regelfall: Dann fehlt der Abschnitt einfach
  if (info.blocked === 'off') return;
  const box = h('div', { class: 'share-block', id: 'embed-share' }, h('div', { class: 'label' }, T('In andere Seiten einbetten')));
  body.append(box);
  const list = h('div', { class: 'guest-links' }), result = h('div');
  const reload = async () => paint((await api(`/api/boards/${boardId}/embeds`)).embeds);
  const paint = (embeds) => list.replaceChildren(...embeds.map((e) => {
    const what = !e.frame ? T('Ganzes Board') : e.frame.available ? T`Frame „${e.frame.title || T('ohne Titel')}“` : T('Frame nicht mehr verfügbar');
    const until = e.expired ? T('abgelaufen') : e.resting ? T('ruht') : e.expiresAt ? T`gültig bis ${new Date(e.expiresAt).toLocaleDateString(LOCALE)}` : T('unbefristet');
    return h('div', { class: 'member' },
      h('div', { class: 'member-name' }, h('b', {}, e.label || T('Einbettung')), h('span', { class: 'muted small' }, `${what} · ${until}`)),
      h('button', { type: 'button', class: 'btn small danger', onclick: async () => {
        if (!(await confirmDialog(T('Einbettung widerrufen'), T('Alle Seiten mit dieser Einbettung zeigen das Board danach nicht mehr.'), T('Widerrufen'), true))) return;
        try {
          await api(`/api/boards/${boardId}/embeds/${e.id}`, { method: 'DELETE' });
          await reload();
        } catch (ex) {
          toast(ex.message);
        }
      } }, T('Widerrufen')));
  }));
  paint(info.embeds);
  if (info.blocked) return box.append(h('p', { class: 'muted small' }, EMBED_BLOCKED[info.blocked] || ''), list);
  const frame = h('select', { 'aria-label': T('Umfang') }, h('option', { value: '' }, T('Ganzes Board')), info.frames.map((f) => h('option', { value: f.id }, T`Nur Frame „${f.title || T('ohne Titel')}“`)));
  const days = h('select', { 'aria-label': T('Gültigkeit') }, [7, 30, 90, 365].map((d) => h('option', { value: d, selected: d === 90 }, T`${d} Tage`)), h('option', { value: 0 }, T('unbefristet')));
  const label = h('input', { type: 'text', maxlength: 80, placeholder: T('Bezeichnung, z. B. „Intranet-Startseite“') });
  box.append(
    h('p', { class: 'muted small' }, T('Zeigt das Board auf einer anderen Seite, nur zum Ansehen und ohne Konto. Kommentare, Autoren, Zuständige, Personenspalten, Reaktionen sowie private und verborgene Inhalte bleiben hier. Dateien lassen sich dort nicht öffnen, ihr Name, Typ, ihre Größe und Beschreibung sind aber zu sehen.')),
    h('p', { class: 'muted small' }, T('Zugeschnittene Bilder und Kreise blenden den Rest nur aus: Die Einbettung liefert das ganze Bild mit. Soll er nicht hinaus, setze beim Zuschneiden den Haken „Rest des Bildes entfernen“.')),
    h('p', { class: 'muted small' }, T`Einbetten dürfen nur diese Seiten: ${info.sites.map((s) => s.replace('https://', '')).join(', ')}. Wer die Adresse der Einbettung kennt, kann sie aber auch direkt öffnen: Behandle sie wie eine Veröffentlichung. Was andere später in diesen Bereich legen, ist ebenfalls zu sehen. Wer einen eingebetteten Frame vergrößert oder verschiebt, veröffentlicht auch, was dann darin liegt.`),
    h('div', { class: 'row wrap' }, frame, days, label, h('button', { type: 'button', class: 'btn', onclick: async () => {
      try {
        const r = await api(`/api/boards/${boardId}/embeds`, { method: 'POST', body: { frameId: frame.value || null, days: Number(days.value), label: label.value } });
        const url = `${location.origin}/embed#${r.token}`;
        const code = h('textarea', { class: 'embed-code', rows: 3, readonly: true, 'aria-label': T('Code zum Einbetten'), onclick: (e) => e.target.select() });
        code.value = `<iframe src="${url}" width="800" height="450" style="border:0" loading="lazy" referrerpolicy="no-referrer" title="vibeboard"></iframe>`;
        result.replaceChildren(h('div', { class: 'hint' }, h('b', {}, T('Neue Einbettung – jetzt kopieren, sie wird nur einmal angezeigt:')), copyRow(code, T('Code kopiert'))));
        label.value = '';
        await reload();
      } catch (ex) {
        toast(ex.message);
      }
    } }, T('Einbettung erstellen'))),
    result, list);
}

const REQUEST_ROLES = [['viewer', T('ansehen')], ['commenter', T('kommentieren')], ['editor', T('bearbeiten')]];
const RANK = { viewer: 1, commenter: 2, editor: 3 };

// Offene Zugriffsanfragen: annehmen (Rolle wählbar) oder ablehnen
async function requestSection(box, boardId, rerender) {
  let requests;
  try {
    ({ requests } = await api(`/api/boards/${boardId}/access-requests`));
  } catch {
    return;
  }
  if (!requests.length) return;
  const list = h('div', { class: 'members' });
  for (const q of requests) {
    const role = h('select', { 'aria-label': T`Rolle für ${q.user.displayName}` }, ROLE_OPTIONS.map(([v]) => h('option', { value: v, selected: v === q.role }, ROLE_TEXT[v])));
    const decide = async (action) => {
      try {
        await api(`/api/boards/${boardId}/access-requests/${q.id}`, { method: 'POST', body: { action, role: role.value } });
        toast(action === 'grant' ? T('Anfrage angenommen') : T('Anfrage abgelehnt'));
      } catch (ex) {
        toast(ex.message);
      }
      rerender();
    };
    list.append(h('div', { class: 'member access-request' },
      h('span', { class: 'avatar sm', style: { background: q.user.color } }, initials(q.user.displayName)),
      h('div', { class: 'member-name' }, h('b', {}, q.user.displayName),
        q.user.email ? h('span', { class: 'muted small' }, q.user.email) : null,
        h('span', { class: 'muted small' }, T`möchte: ${ROLE_TEXT[q.role] || q.role} · ${relTime(q.createdAt)}`),
        q.message ? h('span', { class: 'access-request-message' }, `„${q.message}“`) : null),
      h('div', { class: 'row' }, role,
        h('button', { type: 'button', class: 'btn small primary', onclick: () => decide('grant') }, T('Annehmen')),
        h('button', { type: 'button', class: 'btn small', onclick: () => decide('deny') }, T('Ablehnen')))));
  }
  box.append(h('div', { class: 'share-block' }, h('div', { class: 'label' }, requests.length === 1 ? T('1 offene Zugriffsanfrage') : T`${requests.length} offene Zugriffsanfragen`), list));
}

// Besitz übertragen: an ein Mitglied oder an jemanden aus einem gemeinsamen Team. Der bisherige Besitzer bleibt mit „Bearbeiten“.
function ownerSection(body, boardId, info, me, dialog) {
  const select = h('select', { 'aria-label': T('Neuer Besitzer') }, h('option', { value: '' }, T('– Person wählen –')));
  const members = info.members.filter((u) => !me || u.id !== me.id);
  if (members.length) select.append(h('optgroup', { label: T('Mitglieder') }, members.map((u) => h('option', { value: u.id }, u.email ? `${u.displayName} (${u.email})` : u.displayName))));
  const button = h('button', { type: 'button', class: 'btn', disabled: true }, T('Übertragen …'));
  select.onchange = () => (button.disabled = !select.value);
  button.onclick = async () => {
    const name = select.selectedOptions[0]?.textContent || '';
    if (!select.value || !(await confirmDialog(T('Besitz übertragen'), T`${name} wird Besitzer dieses Boards und verwaltet danach Freigaben, Team und Gastlinks. Du bleibst mit der Rolle „Bearbeiten“ Mitglied und kannst das nicht selbst rückgängig machen.`, T('Übertragen'), true))) return;
    try {
      await api(`/api/boards/${boardId}/owner`, { method: 'POST', body: { userId: select.value } });
      toast(T('Besitz übertragen'));
      dialog.close();
    } catch (ex) {
      toast(ex.message, 5000);
    }
  };
  body.append(h('div', { class: 'share-block' }, h('div', { class: 'label' }, T('Besitz übertragen')),
    h('p', { class: 'muted small' }, T('Zur Wahl stehen Mitglieder des Boards und Personen aus deinen Teams.')),
    h('div', { class: 'row' }, select, button)));
  // Personen aus gemeinsamen Teams, die noch nicht Mitglied sind
  api(`/api/boards/${boardId}/share-candidates`, { quiet: true }).then(({ candidates }) => {
    if (candidates.length) select.append(h('optgroup', { label: T('Aus deinen Teams') }, candidates.map((c) => h('option', { value: c.id }, `${c.displayName} (${c.teams.join(', ')})`))));
  }).catch(() => {});
}

// Zugriff bzw. mehr Rechte anfragen: auf der Seite „Kein Zugriff“ und im Board für Ansehen/Kommentieren.
// current: eigene Rolle (null ohne Zugriff). Liefert das Formular oder einen Hinweis.
export async function accessRequestForm(boardId, { current = null } = {}) {
  const box = h('div', { class: 'access-request-form' });
  let state;
  try {
    state = await api(`/api/boards/${boardId}/access-request`, { quiet: true });
  } catch {
    return box;
  }
  const show = () => {
    box.innerHTML = '';
    if (!state.enabled) {
      box.append(h('p', { class: 'muted small' }, T('Zugriffsanfragen sind in dieser Installation abgeschaltet. Bitte die Besitzerin oder den Besitzer direkt.')));
      return;
    }
    if (state.pending) {
      box.append(h('p', { role: 'status' }, T`Deine Anfrage (${ROLE_TEXT[state.pending.role] || state.pending.role}) ist gestellt · ${relTime(state.pending.createdAt)}. Du wirst benachrichtigt, sobald sie entschieden ist.`),
        h('button', { type: 'button', class: 'btn small', onclick: async () => {
          try {
            await api(`/api/boards/${boardId}/access-request`, { method: 'DELETE' });
            state.pending = null;
            show();
          } catch (ex) {
            toast(ex.message);
          }
        } }, T('Anfrage zurückziehen')));
      return;
    }
    const options = REQUEST_ROLES.filter(([v]) => !current || RANK[v] > (RANK[current] || 0));
    if (!options.length) return;
    // Ohne Zugriff zunächst Ansehen, mit Zugriff gleich die höchste Stufe
    const preset = current ? options[options.length - 1][0] : 'viewer';
    const role = h('select', {}, options.map(([v, l]) => h('option', { value: v, selected: v === preset }, l)));
    const message = h('textarea', { rows: 3, maxlength: 500, placeholder: T('Nachricht an den Besitzer (optional)') });
    const status = h('p', { class: 'muted small', role: 'status' });
    const send = h('button', { type: 'submit', class: 'btn primary' }, current ? T('Mehr Rechte anfragen') : T('Zugriff anfragen'));
    box.append(h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      send.disabled = true;
      try {
        await api(`/api/boards/${boardId}/access-request`, { method: 'POST', body: { role: role.value, message: message.value } });
        state.pending = { role: role.value, createdAt: Date.now() };
        show();
        toast(T('Anfrage verschickt'));
      } catch (ex) {
        status.textContent = ex.message;
        send.disabled = false;
      }
    } },
    h('label', {}, T('Gewünschtes Recht'), role),
    h('label', {}, T('Nachricht'), message),
    h('p', { class: 'muted small' }, T('Der Besitzer sieht mit der Anfrage deinen Namen und deine E-Mail-Adresse. Verwalten auch Bearbeitende die Teilnehmenden, sehen sie deinen Namen und die Nachricht.')),
    status,
    h('div', { class: 'form-actions start' }, send)));
  };
  show();
  return box;
}

// Kennwort eines geschützten Links eingeben; done läuft nach dem Freischalten
export function linkPasswordForm(boardId, done) {
  const input = h('input', { type: 'password', required: true, maxlength: 200, autocomplete: 'off' });
  const err = h('div', { class: 'form-error hidden', role: 'alert' });
  const send = h('button', { type: 'submit', class: 'btn primary' }, T('Board öffnen'));
  const form = h('form', { class: 'form link-password-form', onsubmit: async (e) => {
    e.preventDefault();
    err.classList.add('hidden');
    send.disabled = true;
    try {
      await api(`/api/boards/${boardId}/unlock`, { method: 'POST', body: { password: input.value } });
      done();
    } catch (ex) {
      err.textContent = ex.message;
      err.classList.remove('hidden');
      send.disabled = false;
      input.select();
    }
  } }, h('label', {}, T('Kennwort'), input), err, h('div', { class: 'form-actions start' }, send));
  setTimeout(() => input.focus(), 0);
  return form;
}

// Im Board: Der Link gibt mehr Rechte als die eigene Rolle, verlangt aber ein Kennwort. Der Server verbindet danach mit der neuen Rolle.
export function openLinkPasswordDialog(boardId) {
  const m = modal(T('Kennwort für den Link'), linkPasswordForm(boardId, () => m.close()));
}

// Im Board: Dialog „Mehr Rechte anfragen“
export async function openAccessRequestDialog(boardId, current) {
  modal(T('Mehr Rechte anfragen'), await accessRequestForm(boardId, { current }));
}
