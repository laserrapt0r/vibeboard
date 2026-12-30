// Board-Übersicht (Startseite)
import { openFolderDialog } from './board-folder.js';
import { archiveBoard, countTags, openBoardTags, setFavorite, unarchiveBoard } from './board-organize.js';
import { T, LOCALE } from './i18n.js';
import { h, api, ICONS, toast, modal, promptDialog, confirmDialog, initials, relTime, loadPref, savePref, readableOn, design, designReady, localDate } from './util.js';
import { TEMPLATES } from './templates.js';
import { templateGallery, loadCustom, byRecent, loadTemplate, markTemplateUsed, fillPreview } from './gallery.js';
import { menu } from './menu.js';
import { followJob, refusedNames, saveAreaDialog, openAreaTemplates, openPackageExport, pickPackage } from './area-templates.js';
import { openShareDialog } from './share.js';
import { openProfileDialog, schemeItems, schemeFrom, accountMenuItems, webhooksEnabled, brandingReady } from './account.js';
import { teamLinksSection } from './team-links.js';
import { sha256 } from './sha256.js';
import { legalFooter } from './footer.js';
import { selection, selectBar, setSelecting, toggleBoard } from './board-select.js';
import { openBoardInfo, statusTag } from './board-info.js';
import { STATUS } from './board-status.js';
import { classTag } from './board-class.js';
import { loadFeed } from './feed.js';
import { askName, newWorkspace, renderWorkspace } from './workspaces.js';
import { showGaps } from './json-file.js';
import { keepFocus } from './keep-focus.js';
import { loadUnused, drawUnused, unusedCount, unusedKnown } from './unused-boards.js';
import { openLink } from './open-link.js';
import { showAnnouncements } from './announcements.js';
import './card-status.js';
import { bellButton, refresh as refreshBell } from './notifications.js';

const { DONE: DONE_RE } = globalThis.CardStatus;

let data = { owned: [], shared: [], teams: [], workspaces: [], folderList: [] };
let loaded = false; // vorher ist nicht bekannt, welche Teams und Ordner es gibt
const trouble = {}; // warum Boards, Aufgaben oder Papierkorb noch nie ankamen. Danach gilt bei Fehlern der letzte Stand weiter.
const pending = (what, retry) => h('div', { class: 'dash-empty', 'data-pending': what }, trouble[what]
  ? [h('p', {}, trouble[what]), h('button', { class: 'btn', 'data-focus': 'retry:' + what, onclick: () => retry() }, T('Erneut versuchen'))] : T('Wird geladen …'));
// Ansicht: start | tasks | all | favorites | mine | shared | archive | trash | unused | folder (id) | team (id, optional mit Ordner im Team) | workspace (id)
const linkedWorkspace = () => location.hash.match(/^#arbeitsbereich-(\d{1,18})$/)?.[1];
// Adressen, die eine Ansicht öffnen. Die Meldungen zum Aufräumen verweisen darauf.
const LINKED = { '#aufgaben': 'tasks', '#einladungen': 'start', '#archiv': 'archive', '#papierkorb': 'trash', '#unbenutzt': 'unused' };
const HASH = { tasks: '/#aufgaben', unused: '/#unbenutzt' };
let view = linkedWorkspace() ? { kind: 'workspace', id: linkedWorkspace() } : LINKED[location.hash] ? { kind: LINKED[location.hash] } : loadPref('dashView', { kind: 'start' });
const BOARD_VIEWS = new Set(['all', 'favorites', 'mine', 'shared', 'archive', 'folder', 'team']);
const tagFilter = new Set(); // gewählte Schlagwörter (klein geschrieben), gilt über alle Board-Ansichten hinweg
let statusFilter = ''; // '' alle, 'none' ohne Status, sonst der Status
let classFilter = ''; // '' alle, 'none' ohne Stufe, sonst die Kennung der Vertraulichkeitsstufe
let prefs = null; // Darstellung und Sortierung, am Konto gespeichert
let me = null;
let canCreateTeam = true;

// Mehrere Abrufe können sich überholen: Ein älterer ersetzt nie, was ein neuerer schon brachte
let asked = 0, shown = 0;
async function load(quiet) {
  const mine = ++asked;
  try {
    const got = await api('/api/boards', { quiet });
    if (mine < shown) return;
    shown = mine;
    data = got;
    loaded = true;
    // Nur beim ersten Laden: Eine gerade getroffene Wahl überschreibt das regelmäßige Neuladen sonst mit dem alten Stand
    if (!prefs) {
      prefs = data.prefs;
      document.getElementById('dash-sort').value = prefs.sort;
    }
  } catch (e) {
    trouble.boards = T('Boards konnten nicht geladen werden: ') + e.message;
    toast(trouble.boards);
  }
  render();
}

/* Meine Aufgaben: Karten aller zugänglichen Boards, die mir zugewiesen sind */
const PRIO = { critical: ['⏫', T('Kritisch'), '#e03131'], high: ['▲', T('Hoch'), '#f08c00'], medium: ['■', T('Mittel'), '#1971c2'], low: ['▼', T('Niedrig'), '#868e96'] };
let tasks = [], tasksKnown = false;
let tasksCut = {}; // welche Liste der Server gekürzt hat: { open, done }
let reviews = []; // Prüfungen, die auf mich warten

async function loadTasks(quiet) {
  try {
    ({ tasks, reviews, cut: tasksCut = {} } = await api('/api/tasks', { quiet }));
    tasksKnown = true;
  } catch (e) {
    trouble.tasks = e.message;
  }
  render();
}

const todayStr = () => localDate();
const openTasks = () => tasks.filter((t) => !DONE_RE.test(t.status));
const isOverdue = (t) => t.due && t.due < todayStr();
const overdueTasks = () => openTasks().filter(isOverdue);
const countOpen = (fits = () => true) => globalThis.CardStatus.countOf(openTasks(), fits, tasksCut.open);
let taskFilter = loadPref('dashTaskFilter', 'open');

function taskItem(t) {
  const overdue = t.due && t.due < todayStr() && !DONE_RE.test(t.status);
  const p = PRIO[t.priority];
  return h('a', { class: 'my-task', 'data-focus': `task:${t.boardId}:${t.id}`, href: `/board/${encodeURIComponent(t.boardId)}#el=${encodeURIComponent(t.id)}` },
    h('span', { class: 'task-color', style: { background: t.color } }),
    h('span', { class: 'task-main' },
      h('span', { class: 'task-title' }, t.comment ? '💬 ' : '', t.key ? h('span', { class: 'muted' }, t.key + ' ') : null, t.title || T('Ohne Titel')),
      h('span', { class: 'task-meta' },
        h('span', {}, '🗂 ' + t.boardName),
        t.comment ? h('span', {}, T`Kommentar${t.by ? T(' · zugewiesen von ') + t.by : ''}`) : null,
        t.status ? h('span', {}, t.status) : null,
        p ? h('span', { style: { color: p[2] } }, `${p[0]} ${p[1]}`) : null,
        t.due ? h('span', { class: overdue ? 'overdue' : '' }, '📅 ' + new Date(t.due + 'T00:00').toLocaleDateString(LOCALE)) : null,
        t.points !== '' ? h('span', {}, T`${t.points} SP`) : null)));
}

function reviewItem(r) {
  const overdue = r.due && r.due < todayStr();
  return h('a', { class: 'my-task', 'data-focus': `review:${r.boardId}:${r.elementId}`, href: `/board/${encodeURIComponent(r.boardId)}#review=${encodeURIComponent(r.elementId)}` },
    h('span', { class: 'task-color', style: { background: '#f59f00' } }),
    h('span', { class: 'task-main' },
      h('span', { class: 'task-title' }, r.title || T('Ohne Titel')),
      h('span', { class: 'task-meta' },
        h('span', {}, '🗂 ' + r.boardName),
        r.by ? h('span', {}, T`vorgelegt von ${r.by}`) : null,
        r.due ? h('span', { class: overdue ? 'overdue' : '' }, '📅 ' + new Date(r.due + 'T00:00').toLocaleDateString(LOCALE)) : null)));
}

const TASK_STEP = 200;
let taskLimit = TASK_STEP;

const renderTasks = () => keepFocus(document.getElementById('dash-tasks-view'), drawTasks);
function drawTasks() {
  const open = openTasks(), overdue = overdueTasks();
  document.getElementById('dash-tasks-count').textContent = !tasksKnown ? '' : T`${countOpen()} offen${overdue.length ? T` · ${countOpen(isOverdue)} überfällig` : ''}`;
  const seg = document.getElementById('dash-tasks-filter');
  seg.innerHTML = '';
  for (const [k, l] of [['open', T('Offen')], ['overdue', T('Überfällig')], ['done', T('Erledigt')], ['all', T('Alle')]]) {
    seg.append(h('button', { class: 'btn small' + (taskFilter === k ? ' active' : ''), 'data-focus': 'filter:' + k, 'aria-pressed': String(taskFilter === k), onclick: () => {
      taskFilter = k;
      taskLimit = TASK_STEP;
      savePref('dashTaskFilter', k);
      renderTasks();
    } }, l));
  }
  const pick = { open, overdue, done: tasks.filter((t) => DONE_RE.test(t.status)), all: tasks }[taskFilter] || open;
  const list = [...pick].sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.title.localeCompare(b.title));
  const box = document.getElementById('dash-tasks');
  box.innerHTML = '';
  if (!tasksKnown) return box.append(pending('tasks', loadTasks));
  if (reviews.length) {
    box.append(h('section', { id: 'dash-reviews', class: 'my-task-group' }, h('h3', {}, T('Zu prüfen')), reviews.map(reviewItem)));
  }
  if (!list.length && !(reviews.length && !tasks.length)) {
    box.append(h('div', { class: 'dash-empty' }, !tasks.length
      ? T('Dir ist noch nichts zugewiesen. Hier erscheinen Karten mit deinem Namen als Zuständigkeit und Kommentare, die dir zugewiesen wurden – aus allen Boards.')
      : taskFilter === 'open' ? T('Keine offenen Aufgaben – alles erledigt. 🎉') : T('Keine Aufgaben für diesen Filter.')));
  }
  if (tasksCut.open && (['open', 'all'].includes(taskFilter) || (taskFilter === 'overdue' && overdue.length === open.length))) box.append(h('p', { class: 'muted' }, T('Dir sind mehr als 500 offene Aufgaben zugewiesen. Hier stehen die 500, die zuerst fällig sind.')));
  if (tasksCut.done && ['done', 'all'].includes(taskFilter)) box.append(h('p', { class: 'muted' }, T('Von den erledigten Aufgaben stehen hier nur die 500 mit der spätesten Fälligkeit.')));
  for (const t of list.slice(0, taskLimit)) box.append(taskItem(t));
  const from = taskLimit;
  if (list.length > from) {
    box.append(h('button', { class: 'btn', id: 'dash-tasks-more', 'data-focus': 'more-tasks', onclick: () => {
      taskLimit += TASK_STEP;
      renderTasks();
      box.querySelectorAll(':scope > .my-task')[from]?.focus({ preventScroll: true });
    } }, T`Weitere anzeigen (${list.length - from})`));
  }
}

// Vorschaubild gleich beim Anlegen erzeugen – sonst entstünde es erst im Board (und nicht, wenn man sofort zurückgeht).
// Höchstens drei Sekunden warten, damit das Öffnen des Boards nicht spürbar verzögert wird.
async function uploadThumb(id, elements) {
  if (!elements.length) return;
  try {
    const { thumbnail } = await import('./exporter.js');
    const url = await Promise.race([thumbnail(elements), new Promise((r) => setTimeout(() => r(null), 3000))]);
    if (url) await api(`/api/boards/${id}/thumb`, { method: 'PUT', body: url, quiet: true });
  } catch {
    /* ohne Vorschaubild weiter – das Board erzeugt es beim Öffnen */
  }
}

async function createFromTemplate(t) {
  const name = await promptDialog(T('Neues Board'), T('Name des Boards'), t.id === 'blank' ? T('Unbenanntes Board') : t.name);
  if (name === null) return;
  try {
    const elements = (await loadTemplate(t)).build();
    const b = await api('/api/boards', { method: 'POST', body: { name: name.trim() || t.name, elements } });
    await Promise.all([uploadThumb(b.id, elements), markTemplateUsed(t)]);
    if (b.skipped?.tooLarge) await showGaps(T('Neues Board'), T('Das Board ist angelegt. Das fehlt darin:'), { tooLarge: b.skipped.tooLarge });
    // Das Board bietet den passenden Ablauf an, sobald es geladen ist (siehe retro.js)
    try {
      if (t.offer) sessionStorage.setItem('vibeboard.offer.' + b.id, JSON.stringify(t.offer));
    } catch {
      /* Speicher gesperrt – dann eben ohne Angebot */
    }
    location.href = '/board/' + b.id;
  } catch (e) {
    toast(e.message);
  }
}

const QUICK_TEMPLATES = ['blank', 'brainstorm', 'kanban', 'retro-ssc', 'mindmap', 'bmc', 'swot', 'flowchart', 'journey'];
let templateState = { custom: [], recent: [] };

// Schnellauswahl: leeres Board, zuletzt verwendete Vorlagen, dann die häufigen – immer gleich viele Einträge
function quickTemplates() {
  // Vorgabe der Administration: nur zentrale und eigene Vorlagen
  const hide = design().hideBuiltin;
  const all = [...templateState.custom, ...(hide ? TEMPLATES.filter((t) => t.id === 'blank') : TEMPLATES)];
  const known = (id) => all.find((t) => t.id === id);
  const ids = [...new Set(['blank', ...templateState.recent.filter(known), ...(hide ? templateState.custom.map((t) => t.id) : QUICK_TEMPLATES)])];
  return byRecent(ids.slice(0, QUICK_TEMPLATES.length).map(known).filter(Boolean), templateState.recent);
}

function openAllTemplates() {
  const m = modal(T('Neues Board aus Vorlage'), templateGallery((t) => {
    m.close();
    createFromTemplate(t);
  }), { wide: true });
}

// „+ Neues Board“: leeres Board, häufige Vorlagen, alle Vorlagen
function newBoardMenu(anchor) {
  menu(anchor, [
    { header: T('Neues Board') },
    ...quickTemplates().map((t) => ({ label: `${t.icon}  ${t.name}`, onClick: () => createFromTemplate(t) })),
    '-',
    { label: T('Alle Vorlagen …'), icon: 'template', onClick: openAllTemplates },
    { label: T('Bereich aus Vorlage …'), icon: 'folder', onClick: () => openAreaTemplates(async (id) => {
      await load();
      setView({ kind: 'folder', id });
    }) },
    '-',
    { label: T('Vorlagenpaket einlesen …'), icon: 'upload', onClick: pickPackage },
    { label: T('Vorlagen als Paket ausgeben …'), icon: 'download', onClick: openPackageExport },
  ], { placement: 'bottom' });
}

let tplCollapsed = loadPref('dashTplCollapsed', false);

/* Einladungen in Teams: annehmen oder ablehnen */
let invitations = [];
const TEAM_ROLE = { member: T('Mitglied'), admin: T('Verwaltung'), external: T('Extern') };
const teamRoleOptions = (cur) => Object.entries(TEAM_ROLE).map(([v, l]) => h('option', { value: v, selected: v === cur }, l));

async function loadInvitations(quiet) {
  try {
    invitations = (await api('/api/team-invitations', { quiet })).invitations;
  } catch {
    /* der letzte Stand gilt weiter, die nächste Auffrischung folgt von selbst */
  }
  renderInvitations();
  renderNav();
}

const renderInvitations = () => keepFocus(document.getElementById('dash-invites'), drawInvitations);
function drawInvitations() {
  const box = document.getElementById('dash-invites');
  box.innerHTML = '';
  for (const i of invitations) {
    const answer = async (accept) => {
      try {
        await api(`/api/team-invitations/${i.teamId}/${accept ? 'accept' : 'decline'}`, { method: 'POST' });
        toast(accept ? T`Du bist jetzt im Team „${i.teamName}“` : T('Einladung abgelehnt'));
        invitations = invitations.filter((x) => x.teamId !== i.teamId); // erledigt, auch wenn der Abruf danach scheitert
        await loadInvitations();
        await load();
        refreshBell();
        if (accept) setView({ kind: 'team', id: i.teamId });
      } catch (e) {
        toast(e.message);
        loadInvitations();
      }
    };
    box.append(h('div', { class: 'invite-card', role: 'group', 'aria-label': T`Einladung in ${i.teamName}` },
      h('span', { class: 'nav-icon', html: ICONS.team }),
      h('span', { class: 'invite-text' }, h('b', {}, i.by || T('Jemand')), T` lädt dich in das Team „${i.teamName}“ ein`, h('span', { class: 'muted small' }, T` · als ${TEAM_ROLE[i.role] || TEAM_ROLE.member} · ${relTime(i.createdAt)}`)),
      h('button', { class: 'btn small primary', 'data-focus': 'accept:' + i.teamId, onclick: () => answer(true) }, T('Annehmen')),
      h('button', { class: 'btn small', 'data-focus': 'decline:' + i.teamId, onclick: () => answer(false) }, T('Ablehnen'))));
  }
}

const renderTemplates = () => keepFocus(document.getElementById('dash-templates'), drawTemplates);
function drawTemplates() {
  const box = document.getElementById('dash-templates');
  const toggle = document.getElementById('dash-tpl-toggle');
  toggle.textContent = tplCollapsed ? T('Ausklappen') : T('Einklappen');
  box.classList.toggle('hidden', tplCollapsed);
  box.innerHTML = '';
  if (tplCollapsed) return;
  for (const t of quickTemplates()) {
    const prev = h('div', { class: 'tpl-prev' });
    fillPreview(prev, t);
    box.append(h('button', { class: 'tpl-card', 'data-focus': 'tpl:' + t.id, title: t.description, onclick: () => createFromTemplate(t) }, prev, h('div', { class: 'tpl-info' }, h('div', { class: 'tpl-name' }, `${t.icon}  ${t.name}`))));
  }
}

const ROLE_LABEL = { owner: T('Besitzer'), editor: T('Bearbeiten'), commenter: T('Kommentieren'), viewer: T('Ansehen') };

// Archivierte Boards erscheinen nur unter „Archiv“
const active = (list) => list.filter((b) => !b.archived);
const allBoards = () => active([...data.owned, ...data.shared]);
const archivedBoards = () => [...data.owned, ...data.shared].filter((b) => b.archived);
const favoriteBoards = () => allBoards().filter((b) => b.favorite);
const inTeam = (b, id) => b.team && b.team.id === id && (b.team.member || b.role === 'owner');
const teamById = (id) => data.teams.find((t) => t.id === id);
// Externe sehen die Ordner eines Teams, ordnen dort aber nichts
const mayOrder = (teamId) => !teamId || teamById(teamId)?.role !== 'external';
const myFolders = () => data.folderList.filter((f) => mayOrder(f.teamId));
const folderById = (id) => data.folderList.find((f) => f.id === id);

function sortList(list) {
  const q = document.getElementById('dash-search').value.trim().toLowerCase();
  const sort = document.getElementById('dash-sort').value;
  return list
    .filter((b) => !statusFilter || (b.status || 'none') === statusFilter)
    .filter((b) => !classFilter || (b.class?.id || 'none') === classFilter)
    .filter((b) => [...tagFilter].every((key) => b.tags.some((t) => t.toLowerCase() === key)))
    .filter((b) => !q || b.name.toLowerCase().includes(q) || b.description.toLowerCase().includes(q) || b.tags.some((t) => t.toLowerCase().includes(q)) || (b.owner && b.owner.displayName.toLowerCase().includes(q)))
    .sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name, LOCALE) : sort === 'created' ? b.createdAt - a.createdAt : sort === 'visited' ? (b.visitedAt || 0) - (a.visitedAt || 0) || b.updatedAt - a.updatedAt : b.updatedAt - a.updatedAt));
}

// Stern an der Karte: Zustand auch über die Beschriftung und die gefüllte Form, nicht nur über die Farbe
function favoriteButton(b) {
  const star = h('button', { class: 'icon-btn small board-star', 'data-star': b.id, 'data-focus': 'star:' + b.id, 'aria-pressed': String(b.favorite), 'aria-label': T`„${b.name}“ als Favorit`, title: b.favorite ? T('Aus Favoriten entfernen') : T('Zu Favoriten hinzufügen'), html: ICONS.star });
  star.onclick = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const on = !b.favorite;
    if (!(await setFavorite(b.id, on))) return;
    b.favorite = on;
    render();
    // Neu gezeichnet: Der Fokus bleibt am Stern, in „Favoriten“ gibt es die Karte evtl. nicht mehr
    ([...document.querySelectorAll('[data-star]')].find((x) => x.dataset.star === b.id && x.offsetParent) || document.getElementById('dash-main')).focus({ preventScroll: true });
  };
  return star;
}

const elementsText = (n) => (n === 1 ? T('1 Element') : T`${n} Elemente`);

function card(b, { pick = false } = {}) {
  const shared = !b.mainOwner;
  const thumb = h('div', { class: 'board-thumb' });
  if (b.hasThumb) thumb.append(h('img', { src: `/api/boards/${b.id}/thumb?t=${b.updatedAt}`, alt: '', loading: 'lazy' }));
  else thumb.append(h('div', { class: 'board-thumb-empty' }, '🗒️'));
  const more = h('button', { class: 'icon-btn small', 'data-focus': 'more:' + b.id, title: T('Aktionen'), html: ICONS.more });
  more.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    boardMenu(more, b);
  };
  const badges = [];
  const status = statusTag(b.status);
  if (status) badges.push(status);
  if (b.class) badges.push(classTag(b.class));
  if (b.archived) badges.push(h('span', { class: 'tag', title: T('Dieses Board ist archiviert und schreibgeschützt.') }, T('Archiviert')));
  // Team nur anzeigen, wenn man selbst dazugehört (oder das Board besitzt)
  if (b.team && (b.team.member || b.role === 'owner')) badges.push(h('span', { class: 'tag', title: T`Team „${b.team.name}“ (${ROLE_LABEL[b.team.role]})` }, '👥 ' + b.team.name));
  if (b.workspace && view.kind !== 'workspace') badges.push(h('span', { class: 'tag', title: T`Arbeitsbereich „${b.workspace.name}“` }, '🗂 ' + b.workspace.name));
  if (b.linkAccess !== 'private') badges.push(h('span', { class: 'tag', title: T('Per Link freigegeben') }, '🔗'));
  if (b.memberCount) badges.push(h('span', { class: 'tag', title: b.memberCount === 1 ? T('1 Mitglied') : T`${b.memberCount} Mitglieder` }, '👤 ' + b.memberCount));
  for (const fid of b.folders || []) {
    const f = folderById(fid);
    if (f && !(view.kind === 'folder' && view.id === fid)) badges.push(h('span', { class: 'tag', title: T('Ordner') }, '📁 ' + f.name));
  }
  for (const t of b.tags) badges.push(h('span', { class: 'tag board-tag', title: T`Schlagwort „${t}“` }, t));
  const picked = pick && selection.ids.has(b.id);
  const toggle = (on) => {
    toggleBoard(b.id, on);
    renderBoards();
  };
  const box = pick ? h('input', { type: 'checkbox', class: 'trash-pick', checked: picked, 'data-pick': b.id, 'aria-label': T`„${b.name}“ auswählen`, onclick: (e) => e.stopPropagation(), onchange: (e) => toggle(e.target.checked) }) : null;
  const times = `${T('erstellt')} ${relTime(b.createdAt)}${b.visitedAt ? ` · ${T('besucht')} ${relTime(b.visitedAt)}` : ''}`;
  return h('a', { class: 'board-card' + (b.archived ? ' archived' : '') + (picked ? ' picked' : ''), 'data-focus': 'card:' + b.id, href: '/board/' + b.id, onclick: pick ? (e) => {
    e.preventDefault();
    toggle();
  } : null }, box, thumb,
    h('div', { class: 'board-info' },
      h('div', { class: 'board-name' }, b.icon ? h('span', { class: 'board-icon' }, b.icon + ' ') : null, b.name),
      b.description ? h('div', { class: 'board-desc', title: b.description }, b.description) : null,
      h('div', { class: 'board-meta' },
        shared && b.owner ? T`von ${b.owner.displayName} · ${b.role === 'owner' ? T('Mitbesitzer') : ROLE_LABEL[b.role]} · ` : '',
        `${relTime(b.updatedAt)} · ${elementsText(b.elementCount)}`,
        b.online ? h('span', { class: 'online' }, T` · ${b.online} online`) : null,
        h('span', { class: 'board-times' }, ' · ' + times)),
      badges.length ? h('div', { class: 'board-tags' }, badges) : null),
    pick ? null : favoriteButton(b), pick ? null : more);
}

/* ---------------- Navigation: Alle, Meine, Geteilt, Ordner, Teams ---------------- */

const address = (v) => HASH[v.kind] || (v.kind === 'workspace' ? '/#arbeitsbereich-' + v.id : '/');
function setView(v) {
  view = v;
  // Sonst stünden unter der neuen Auswahl weiter die Suchergebnisse
  const search = document.getElementById('dash-search');
  if (search.value && !BOARD_VIEWS.has(v.kind)) {
    search.value = '';
    searchContents();
  }
  selection.ids.clear();
  if (v.kind !== 'unused') savePref('dashView', v); // nur vorübergehend da
  history.replaceState({ view }, '', address(v));
  render();
  scrollTo({ top: 0 });
  if (v.kind === 'unused') refreshUnused();
}

// Rechts erscheint nur, was links gewählt ist (beim Suchen immer die Board-Liste)
function render() {
  document.getElementById('dash-skeleton')?.remove();
  const searching = !!document.getElementById('dash-search').value.trim();
  const kind = searching && !BOARD_VIEWS.has(view.kind) ? 'all' : view.kind;
  document.getElementById('dash-start').classList.toggle('hidden', kind !== 'start');
  document.getElementById('dash-tasks-view').classList.toggle('hidden', kind !== 'tasks');
  document.getElementById('dash-boards-view').classList.toggle('hidden', !BOARD_VIEWS.has(kind));
  document.getElementById('dash-trash-view').classList.toggle('hidden', kind !== 'trash');
  document.getElementById('dash-unused-view').classList.toggle('hidden', kind !== 'unused');
  document.getElementById('dash-workspace-view').classList.toggle('hidden', kind !== 'workspace');
  if (kind === 'start') renderStart();
  if (kind === 'tasks') renderTasks();
  if (kind === 'trash') renderTrash();
  if (kind === 'unused') renderUnused();
  if (kind === 'workspace') {
    const box = document.getElementById('dash-workspace-view');
    if (loaded) showWorkspace(view.id);
    else keepFocus(box, () => box.replaceChildren(pending('boards', load)));
  }
  renderBoards();
}

/* ---------------- Arbeitsbereiche, siehe workspaces.js ---------------- */

function showWorkspace(id) {
  const box = document.getElementById('dash-workspace-view');
  const current = () => view.kind === 'workspace' && view.id === id;
  if (box.dataset.id !== String(id)) box.replaceChildren(); // nie die Boards des vorigen unter neuer Auswahl zeigen
  box.dataset.id = id;
  const ctx = () => ({ boards: [...data.owned, ...data.shared], card, reload: () => load(true), leave: () => current() && setView({ kind: 'start' }), current, fresh: ctx });
  return renderWorkspace(box, id, ctx());
}

/* ---------------- Papierkorb ---------------- */

let trash = { days: 30, boards: [] }, trashKnown = false;
const dropTrash = (ids) => (trash = { ...trash, boards: trash.boards.filter((b) => !ids.includes(b.id)) }); // erledigt, auch wenn der Abruf danach scheitert
const trashSel = new Set();
let trashBusy = false;
// Liegt es in einem Arbeitsbereich, haben dessen Mitglieder wieder Zugriff
const restoredText = (name, r) => (r?.workspace ? T`„${name}“ wiederhergestellt. Es liegt im Arbeitsbereich „${r.workspace}“, dessen Mitglieder haben wieder Zugriff.` : T`„${name}“ wiederhergestellt`);

async function loadTrash(quiet) {
  try {
    trash = await api('/api/trash', { quiet });
    trashKnown = true;
  } catch (e) {
    trouble.trash = e.message;
  }
  renderNav();
  if (view.kind === 'trash') renderTrash();
}

/* ---------------- Zum Aufräumen vorgemerkte Boards, siehe unused-boards.js ---------------- */

async function refreshUnused(quiet) {
  // Beim Suchen stehen die Treffer an ihrer Stelle
  const opened = view.kind === 'unused' && !document.getElementById('dash-search').value.trim() && document.visibilityState === 'visible';
  try {
    await loadUnused(opened, quiet);
  } catch (e) {
    trouble.unused = e.message;
  }
  renderNav();
  if (view.kind === 'unused') renderUnused();
}
const renderUnused = () => {
  const box = document.getElementById('dash-unused');
  keepFocus(box, () => (unusedKnown() ? drawUnused(box, { redraw: renderUnused, reload: refreshUnused }) : box.replaceChildren(pending('unused', refreshUnused))));
};

// Auswahl im Papierkorb: Aktionen laufen je Board über dieselben Routen wie einzeln (Rechte, Protokoll)
function trashBar() {
  const n = trashSel.size, total = trash.boards.length;
  const all = h('input', { type: 'checkbox', checked: n === total, 'data-focus': 'trash-all', 'aria-label': T('Alle auswählen'), onchange: (e) => {
    trashSel.clear();
    if (e.target.checked) trash.boards.forEach((b) => trashSel.add(b.id));
    renderTrash();
  } });
  all.indeterminate = n > 0 && n < total;
  return h('div', { class: 'trash-bar', id: 'trash-bar' },
    h('label', { class: 'trash-all' }, all, T('Alle auswählen')),
    h('span', { class: 'muted', role: 'status' }, n ? T`${n} von ${total} ausgewählt` : ''),
    h('span', { class: 'spacer' }),
    h('button', { class: 'btn small', disabled: !n || trashBusy, 'data-focus': 'trash-restore', onclick: () => trashBulk('restore') }, h('span', { html: ICONS.restore }), T('Wiederherstellen')),
    h('button', { class: 'btn small danger', disabled: !n || trashBusy, 'data-focus': 'trash-delete', onclick: () => trashBulk('delete') }, T('Endgültig löschen')));
}

async function trashBulk(action) {
  const list = trash.boards.filter((b) => trashSel.has(b.id));
  if (!list.length || trashBusy) return;
  const remove = action === 'delete';
  if (remove) {
    const text = list.length === 1
      ? T`„${list[0].name}“ wird mit allen Inhalten, Versionen, Dateien und Aufzeichnungen endgültig gelöscht. Das lässt sich nicht rückgängig machen.`
      : T`${list.length} Boards werden mit allen Inhalten, Versionen, Dateien und Aufzeichnungen endgültig gelöscht. Das lässt sich nicht rückgängig machen.`;
    if (!(await confirmDialog(T('Endgültig löschen'), text, T('Endgültig löschen'), true))) return;
  }
  trashBusy = true;
  renderTrash();
  const gone = [];
  let done = 0, kept = '', back = null, shared = 0;
  // Nacheinander: Endgültiges Löschen räumt Dateien auf, das soll den Server nicht auf einmal treffen
  for (const b of list) {
    try {
      if (remove) await api(`/api/trash/${b.id}`, { method: 'DELETE' });
      else {
        back = await api(`/api/trash/${b.id}/restore`, { method: 'POST' });
        if (back.workspace) shared++;
      }
      trashSel.delete(b.id);
      gone.push(b.id);
      done++;
    } catch (e) {
      // Zählt unten als nicht erledigt und bleibt ausgewählt
      if (e.code === 'board_kept') kept = e.message;
    }
  }
  trashBusy = false;
  if (done < list.length && kept) toast(list.length === 1 ? kept : T`${done} von ${list.length} erledigt. Die übrigen lassen sich zurzeit nicht endgültig löschen. Bitte wende dich an die Administration.`, 8000);
  else if (done < list.length) toast(T`${done} von ${list.length} erledigt, bei den übrigen gab es einen Fehler`, 6000);
  else if (done === 1) toast(remove ? T('Endgültig gelöscht') : restoredText(list[0].name, back), shared ? 8000 : undefined);
  else toast(remove ? T`${done} Boards endgültig gelöscht` : T`${done} Boards wiederhergestellt` + (shared ? ' ' + T('Wer über einen Arbeitsbereich Zugriff darauf hatte, hat ihn wieder.') : ''), shared ? 8000 : undefined);
  dropTrash(gone);
  await loadTrash();
  // Der Knopf ist mit der Auswahl gesperrt und verliert den Fokus
  if (document.activeElement === document.body) document.getElementById('dash-main').focus({ preventScroll: true });
  if (!remove) load();
}

const renderTrash = () => keepFocus(document.getElementById('dash-trash-view'), drawTrash);
function drawTrash() {
  const box = document.getElementById('dash-trash');
  const known = new Set(trash.boards.map((b) => b.id));
  for (const id of [...trashSel]) if (!known.has(id)) trashSel.delete(id);
  document.getElementById('trash-bar')?.remove();
  document.getElementById('dash-trash-info').textContent = !trashKnown ? '' : T`Gelöschte Boards bleiben ${trash.days} Tage im Papierkorb und werden danach endgültig entfernt. Nur du siehst deine gelöschten Boards.`;
  box.innerHTML = '';
  if (!trashKnown) return box.append(pending('trash', loadTrash));
  if (!trash.boards.length) {
    box.append(h('div', { class: 'dash-empty' }, T('Der Papierkorb ist leer.')));
    return;
  }
  box.before(trashBar());
  for (const b of trash.boards) {
    // Ohne Frist (null) bleibt das Board, bis die Administration es freigibt
    const days = b.purgeAt === null ? null : Math.max(0, Math.ceil((b.purgeAt - Date.now()) / 86400000));
    const thumb = h('div', { class: 'board-thumb' });
    if (b.hasThumb) thumb.append(h('img', { src: `/api/trash/${b.id}/thumb?t=${b.deletedAt}`, alt: '', loading: 'lazy' }));
    else thumb.append(h('div', { class: 'board-thumb-empty' }, '🗑️'));
    const picked = trashSel.has(b.id);
    const pick = h('input', { type: 'checkbox', class: 'trash-pick', checked: picked, 'data-focus': 'trash:' + b.id, 'aria-label': T`„${b.name}“ auswählen`, onchange: (e) => {
      if (e.target.checked) trashSel.add(b.id);
      else trashSel.delete(b.id);
      renderTrash();
    } });
    box.append(h('div', { class: 'board-card trashed' + (picked ? ' picked' : '') }, pick, thumb,
      h('div', { class: 'board-info' },
        h('div', { class: 'board-name' }, b.name),
        h('div', { class: 'board-meta' }, [T`gelöscht ${relTime(b.deletedAt)}`, elementsText(b.elementCount), days === null ? T('bleibt bis auf Weiteres im Papierkorb') : T`Tage übrig: ${days}`].join(' · ')),
        h('div', { class: 'row', style: { marginTop: '8px' } },
          h('button', { class: 'btn small primary', 'data-focus': 'restore:' + b.id, onclick: async () => {
            try {
              const r = await api(`/api/trash/${b.id}/restore`, { method: 'POST' });
              toast(restoredText(b.name, r), r.workspace ? 8000 : undefined);
              dropTrash([b.id]);
              await loadTrash();
              load();
            } catch (e) {
              toast(e.message);
            }
          } }, h('span', { html: ICONS.restore }), T('Wiederherstellen')),
          h('button', { class: 'btn small danger', 'data-focus': 'purge:' + b.id, onclick: async () => {
            if (!(await confirmDialog(T('Endgültig löschen'), T`„${b.name}“ wird mit allen Inhalten, Versionen, Dateien und Aufzeichnungen endgültig gelöscht. Das lässt sich nicht rückgängig machen.`, T('Endgültig löschen'), true))) return;
            try {
              await api(`/api/trash/${b.id}`, { method: 'DELETE' });
              toast(T('Endgültig gelöscht'));
              dropTrash([b.id]);
              loadTrash();
            } catch (e) {
              toast(e.message);
            }
          } }, T('Endgültig löschen'))))));
  }
}

// Start: einklappbare Vorlagenleiste, Hinweis auf fällige Aufgaben, zuletzt bearbeitete Boards
const renderStart = () => keepFocus(document.getElementById('dash-start'), drawStart);
function drawStart() {
  const due = document.getElementById('dash-due');
  due.innerHTML = '';
  const overdue = overdueTasks().length;
  const weekStr = localDate(new Date(Date.now() + 7 * 86400000));
  // Die Liste ist nach Fälligkeit gekürzt: Reicht sie nicht über die Woche hinaus, können weitere folgen
  const week = openTasks().filter((t) => t.due && t.due <= weekStr), near = week.filter((t) => !isOverdue(t)).length;
  const soon = tasksCut.open && near && week.length === openTasks().length ? `${near}+` : near;
  if (overdue || soon) {
    due.append(h('button', { class: 'due-hint' + (overdue ? ' overdue' : ''), 'data-focus': 'due', onclick: () => setView({ kind: 'tasks' }) },
      h('span', { class: 'nav-icon', html: ICONS.tasks }),
      h('span', {}, [overdue === 1 ? T('1 überfällige Aufgabe') : overdue ? T`${countOpen(isOverdue)} überfällige Aufgaben` : '', soon ? T`${soon} in den nächsten 7 Tagen fällig` : ''].filter(Boolean).join(' · ')),
      h('span', { class: 'muted' }, T('Meine Aufgaben →'))));
  }
  const recent = document.getElementById('dash-recent');
  recent.innerHTML = '';
  const list = [...allBoards()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 8);
  if (!loaded) recent.append(pending('boards', load));
  else if (list.length) list.forEach((b) => recent.append(card(b)));
  else recent.append(h('div', { class: 'dash-empty' }, T('Noch keine Boards – wähle oben eine Vorlage oder links „Neues Board“.')));
}


const renderNav = () => keepFocus(document.getElementById('dash-nav'), drawNav);
function drawNav() {
  const nav = document.getElementById('dash-nav');
  nav.innerHTML = '';
  const item = (label, v, count, icon, cls = '') => {
    const on = view.kind === v.kind && view.id === v.id;
    return h('button', {
      class: 'dash-nav-item' + (on ? ' active' : ''), 'data-focus': `nav:${v.kind}:${v.id || ''}`, 'aria-current': on ? 'page' : null, onclick: () => setView(v),
    }, icon ? h('span', { class: 'nav-icon', html: ICONS[icon] }) : null, h('span', { class: 'nav-label' }, label), count != null ? h('span', { class: 'nav-count ' + cls }, count) : null);
  };
  const n = (count) => (loaded ? count : null); // vorher unbekannt, nicht 0
  const add = h('button', { class: 'btn primary dash-new', 'data-focus': 'new' }, h('span', { html: ICONS.plus }), T('Neues Board'));
  add.onclick = () => newBoardMenu(add);
  const overdue = overdueTasks().length;
  nav.append(
    add,
    item(T('Startseite'), { kind: 'start' }, null, 'home'),
    item(T('Meine Aufgaben'), { kind: 'tasks' }, overdue ? countOpen(isOverdue) : tasksCut.open ? `${openTasks().length + reviews.length}+` : openTasks().length + reviews.length || null, 'tasks', overdue ? 'alert' : ''),
    h('div', { class: 'dash-nav-head' }, h('span', {}, T('Boards'))),
    item(T('Alle Boards'), { kind: 'all' }, n(allBoards().length), 'template'),
    item(T('Favoriten'), { kind: 'favorites' }, favoriteBoards().length || null, 'star'),
    item(T('Meine Boards'), { kind: 'mine' }, n(active(data.owned).length), 'users'),
    item(T('Mit mir geteilt'), { kind: 'shared' }, n(active(data.shared).length), 'share'));
  const personal = data.folderList.filter((f) => !f.teamId);
  nav.append(h('div', { class: 'dash-nav-head' }, h('span', {}, T('Ordner')), h('button', { class: 'icon-btn small', 'data-focus': 'new-folder', title: T('Neuer Ordner'), html: ICONS.plus, onclick: () => newFolder(null) })));
  if (!personal.length) nav.append(h('div', { class: 'dash-nav-hint' }, T('Eigene Ordner – nur für dich sichtbar.')));
  for (const f of personal) nav.append(item(f.name, { kind: 'folder', id: f.id }, allBoards().filter((b) => b.folders.includes(f.id)).length, 'folder'));
  nav.append(h('div', { class: 'dash-nav-head' }, h('span', {}, T('Teams')), canCreateTeam ? h('button', { class: 'icon-btn small', 'data-focus': 'new-team', title: T('Team erstellen'), html: ICONS.plus, onclick: newTeam }) : null));
  if (invitations.length) nav.append(h('button', { class: 'dash-nav-item invite-link', 'data-focus': 'nav-invites', onclick: () => setView({ kind: 'start' }) }, h('span', { class: 'nav-icon', html: ICONS.bell }), h('span', { class: 'nav-label' }, T('Einladungen')), h('span', { class: 'nav-count alert' }, invitations.length)));
  if (!data.teams.length) nav.append(h('div', { class: 'dash-nav-hint' }, T('Teams teilen Boards mit allen Mitgliedern auf einmal.')));
  for (const t of data.teams) nav.append(item(t.name, { kind: 'team', id: t.id }, allBoards().filter((b) => inTeam(b, t.id)).length, 'team'));
  nav.append(h('div', { class: 'dash-nav-head' }, h('span', {}, T('Arbeitsbereiche')), canCreateTeam ? h('button', { class: 'icon-btn small', 'data-focus': 'new-workspace', title: T('Arbeitsbereich anlegen'), html: ICONS.plus, onclick: async () => {
    const id = await newWorkspace();
    if (!id) return;
    await load();
    setView({ kind: 'workspace', id });
  } }) : null));
  if (!data.workspaces.length) nav.append(h('div', { class: 'dash-nav-hint' }, T('Mehrere Boards mit eigener Übersicht und gemeinsamen Rechten.')));
  for (const w of data.workspaces) nav.append(item(w.name, { kind: 'workspace', id: w.id }, w.boards, 'layers'));
  nav.append(h('div', { class: 'dash-nav-sep' }));
  if (unusedCount() || view.kind === 'unused') nav.append(item(T('Unbenutzte Boards'), { kind: 'unused' }, unusedCount() || null, 'timer', 'alert'));
  nav.append(item(T('Archiv'), { kind: 'archive' }, archivedBoards().length || null, 'archive'), item(T('Papierkorb'), { kind: 'trash' }, trash.boards.length || null, 'trash'));
}

const renderBoards = () => keepFocus(document.getElementById('dash-boards-view'), drawBoards);
function drawBoards() {
  if (!loaded) {
    renderNav();
    document.getElementById('dash-boards').replaceChildren(pending('boards', load));
    return;
  }
  // Ansicht existiert nicht mehr (Ordner gelöscht, Team verlassen)
  if ((view.kind === 'folder' && !folderById(view.id)) || (view.kind === 'team' && !teamById(view.id))) {
    view = { kind: 'all' };
    return render();
  }
  // Gewählter Ordner im Team gelöscht (auch von anderen) → zurück auf „Alle“
  if (view.kind === 'team' && view.folder && view.folder !== '-' && !folderById(view.folder)) view = { ...view, folder: null };
  renderNav();
  const title = document.getElementById('dash-title');
  const actions = document.getElementById('dash-view-actions');
  const fbar = document.getElementById('dash-folderbar');
  actions.innerHTML = '';
  fbar.innerHTML = '';
  fbar.classList.add('hidden');
  let list = allBoards();
  let empty = T('Noch keine Boards – lege links über „Neues Board“ eines an.');
  if (view.kind === 'mine') {
    title.textContent = T('Meine Boards');
    list = active(data.owned);
  } else if (view.kind === 'shared') {
    title.textContent = T('Mit mir geteilt');
    list = active(data.shared);
    empty = T('Noch keine geteilten Boards. Boards, zu denen du eingeladen wirst oder die ein Team mit dir teilt, erscheinen hier.');
  } else if (view.kind === 'favorites') {
    title.textContent = T('Favoriten');
    list = favoriteBoards();
    empty = T('Noch keine Favoriten. Der Stern an einem Board legt es hier ab – nur für dich sichtbar.');
  } else if (view.kind === 'archive') {
    title.textContent = T('Archiv');
    list = archivedBoards();
    empty = T('Das Archiv ist leer. Abgeschlossene Boards legst du über „…“ → „Archivieren“ hier ab; sie bleiben lesbar.');
  } else if (view.kind === 'folder') {
    const f = folderById(view.id);
    title.textContent = '📁 ' + f.name;
    list = list.filter((b) => b.folders.includes(f.id));
    empty = T('Dieser Ordner ist leer. Über „…“ an einem Board → „In Ordner verschieben“ legst du Boards hinein.');
    actions.append(folderActions(f));
  } else if (view.kind === 'team') {
    const t = teamById(view.id);
    title.textContent = '👥 ' + t.name;
    list = list.filter((b) => inTeam(b, t.id));
    empty = T('Noch keine Boards in diesem Team. Ordne ein Board über „Teilen“ → „Team“ zu.');
    actions.append(
      h('button', { class: 'btn small', 'data-focus': 'team-members', onclick: () => openTeamDialog(t.id) }, h('span', { html: ICONS.team }), T('Mitglieder')),
      ...(mayOrder(t.id) ? [h('button', { class: 'btn small', 'data-focus': 'team-folder', onclick: () => newFolder(t.id) }, h('span', { html: ICONS.folder }), T('Ordner anlegen'))] : []));
    // Ordner im Team als Filter
    const tf = data.folderList.filter((f) => f.teamId === t.id);
    if (tf.length) {
      fbar.classList.remove('hidden');
      const chip = (label, fid, n) => h('button', { class: 'chip' + ((view.folder || null) === fid ? ' active' : ''), 'data-focus': 'folder:' + (fid || ''), 'aria-pressed': String((view.folder || null) === fid), onclick: () => setView({ ...view, folder: fid }) }, label, h('span', { class: 'muted' }, ` ${n}`));
      fbar.append(chip(T('Alle'), null, list.length));
      for (const f of tf) {
        const c = chip('📁 ' + f.name, f.id, list.filter((b) => b.folders.includes(f.id)).length);
        c.oncontextmenu = (e) => {
          e.preventDefault();
          menu(c, folderMenuItems(f));
        };
        fbar.append(c);
      }
      fbar.append(chip(T('Ohne Ordner'), '-', list.filter((b) => !b.folders.some((x) => tf.some((f) => f.id === x))).length));
      if (view.folder === '-') {
        list = list.filter((b) => !b.folders.some((x) => tf.some((f) => f.id === x)));
        empty = T('Alle Boards dieses Teams liegen in Ordnern.');
      } else if (view.folder) {
        list = list.filter((b) => b.folders.includes(view.folder));
        empty = T('Dieser Ordner ist leer. Über „…“ an einem Board → „In Ordner verschieben“ legst du Boards hinein.');
      }
      const cur = view.folder && view.folder !== '-' && folderById(view.folder);
      if (cur) actions.append(folderActions(cur));
    }
  } else title.textContent = BOARD_VIEWS.has(view.kind) ? T('Alle Boards') : T('Suchergebnisse');
  renderTagFilter(list);
  renderStatusFilter(list);
  renderClassFilter(list);
  const box = document.getElementById('dash-boards'), bar = document.getElementById('dash-selectbar');
  const focused = document.activeElement?.dataset.pick;
  box.innerHTML = '';
  box.classList.toggle('list', prefs?.layout === 'list');
  const sorted = sortList(list);
  // Gefiltertes und Gelöschtes ist nicht mehr zu sehen, also auch nicht mehr gewählt
  const seen = new Set(sorted.map((b) => b.id));
  for (const id of [...selection.ids]) if (!seen.has(id)) selection.ids.delete(id);
  document.getElementById('dash-select').setAttribute('aria-pressed', String(selection.on));
  document.getElementById('dash-select').textContent = selection.on ? T('Auswahl beenden') : T('Auswählen');
  bar.replaceChildren(...(selection.on && sorted.length ? [selectBar(sorted, { folders: myFolders(), teams: data.teams.filter((t) => t.role !== 'external'), archive: view.kind === 'archive', redraw: renderBoards, refresh: async () => {
    await load();
    loadTasks(true);
    loadTrash(true);
  } })] : []));
  renderLayout();
  if (sorted.length) sorted.forEach((b) => box.append(card(b, { pick: selection.on })));
  else box.append(h('div', { class: 'dash-empty' }, list.length ? T('Keine passenden Boards.') : empty));
  if (focused) [...document.querySelectorAll('#dash-boards-view [data-pick]')].find((x) => x.dataset.pick === focused)?.focus({ preventScroll: true });
}

function savePrefs(change) {
  prefs = { ...prefs, ...change };
  renderBoards();
  api('/api/me/dashboard', { method: 'PUT', body: change, quiet: true }).catch((e) => toast(e.message));
}

function renderLayout() {
  const box = document.getElementById('dash-layout'), cur = prefs?.layout || 'cards', focused = box.contains(document.activeElement) ? document.activeElement.dataset.layout : null;
  box.replaceChildren(...[['cards', 'grid', T('Karten')], ['list', 'list', T('Liste')]].map(([v, icon, label]) => h('button', {
    class: 'btn small' + (v === cur ? ' active' : ''), 'data-layout': v, 'aria-pressed': String(v === cur), title: label, 'aria-label': label, html: ICONS[icon], onclick: () => savePrefs({ layout: v }),
  })));
  if (focused) box.querySelector(`[data-layout="${focused}"]`)?.focus({ preventScroll: true });
}

// Nur zu sehen, wenn ein Board der Ansicht einen Status hat oder gerade danach gefiltert wird
function renderStatusFilter(list) {
  const select = document.getElementById('dash-status');
  select.classList.toggle('hidden', !statusFilter && !list.some((b) => b.status));
  if (document.activeElement === select) return; // sonst klappt die offene Liste beim Neuladen zu
  select.replaceChildren(...[['', T('Jeder Status')], ...Object.entries(STATUS).map(([v, [label]]) => [v, label]), ['none', T('Kein Status')]].map(([v, l]) => h('option', { value: v, selected: v === statusFilter }, l)));
}

// Nur zu sehen, wenn die Administration Vertraulichkeitsstufen angelegt hat
function renderClassFilter(list) {
  const select = document.getElementById('dash-class'), classes = data.classes || [];
  if (classFilter && classFilter !== 'none' && !classes.some((k) => k.id === classFilter)) classFilter = '';
  select.classList.toggle('hidden', !classes.length || (!classFilter && !list.some((b) => b.class)));
  if (document.activeElement === select) return;
  select.replaceChildren(...[['', T('Jede Vertraulichkeitsstufe')], ...classes.map((k) => [k.id, k.name]), ['none', T('Keine Stufe')]].map(([v, l]) => h('option', { value: v, selected: v === classFilter }, l)));
}

/* ---------------- Suche in Board-Inhalten ---------------- */

const HIT_TYPES = {
  sticky: T('Notiz'), text: T('Text'), shape: T('Form'), connector: T('Verbindung'), frame: T('Frame'), card: T('Karte'), table: T('Tabelle'),
  code: T('Code'), image: T('Bild'), file: T('Datei'), comment: T('Kommentar'), chart: T('Diagramm'), scale: T('Zustimmungsskala'), synced: T('Synchronisierte Kopie'),
};
const searchValue = () => document.getElementById('dash-search').value.trim();
let hits = { q: '', state: 'idle', boards: [], more: false };
let hitTimer = null;

function searchContents() {
  clearTimeout(hitTimer);
  const q = searchValue();
  if (q === hits.q) return;
  // Bisherige Treffer bleiben bis zur Antwort stehen, sonst springt die Seite bei jedem Buchstaben
  hits = { ...hits, q, state: q.length < 2 ? 'idle' : 'busy', ...(q.length < 2 ? { boards: [], more: false } : {}) };
  renderHits();
  if (hits.state === 'idle') return;
  hitTimer = setTimeout(async () => {
    let next;
    try {
      next = { state: 'done', ...(await api('/api/search?q=' + encodeURIComponent(q), { quiet: true })) };
    } catch (e) {
      next = { state: 'failed', error: e.message, boards: [], more: false };
    }
    if (hits.q !== q) return; // inzwischen weitergetippt
    hits = { q, ...next };
    renderHits();
  }, 300);
}

// Suchwörter im Ausschnitt hervorheben
function marked(text) {
  const list = [...new Set(hits.q.toLowerCase().split(/\s+/).filter(Boolean))].sort((a, b) => b.length - a.length);
  const re = new RegExp(`(${list.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return text.split(re).map((part, i) => (i % 2 ? h('mark', {}, part) : part));
}

function renderHits() {
  document.getElementById('dash-hits').classList.toggle('hidden', hits.state === 'idle');
  const n = hits.boards.length;
  document.getElementById('dash-hits-state').textContent = hits.state === 'busy' ? T('Suche läuft …') : hits.state === 'failed' ? hits.error
    : !n ? T('Keine Treffer in Notizen, Texten und Kommentaren.') : hits.more ? T('Viele Treffer – gezeigt werden die zuletzt bearbeiteten Boards.') : n === 1 ? T('Treffer in 1 Board') : T`Treffer in ${n} Boards`;
  document.getElementById('dash-hits-list').replaceChildren(...hits.boards.map((b) => {
    const rest = b.total - b.items.length;
    return h('div', { 'data-hits': b.id },
      h('h3', {}, h('a', { href: '/board/' + b.id }, b.name), b.archived ? h('span', { class: 'tag' }, T('Archiviert')) : null),
      b.items.map((i) => h('a', { class: 'dash-hit', href: `/board/${b.id}#el=${encodeURIComponent(i.id)}` },
        h('span', { class: 'tag' }, i.mind ? T('Mindmap-Knoten') : HIT_TYPES[i.type] || T('Element')), h('span', { class: 'dash-hit-text' }, marked(i.text)))),
      rest > 0 ? h('p', { class: 'muted small' }, rest === 1 ? T('1 weiterer Treffer – mit Strg+F im Board') : T`${rest} weitere Treffer – mit Strg+F im Board`) : null);
  }));
}

// Schlagwörter der gezeigten Ansicht als Filter. Mehrere gewählte müssen alle passen; gewählte bleiben sichtbar, auch wenn die Ansicht keines hat.
function renderTagFilter(list) {
  const bar = document.getElementById('dash-tagbar');
  const focused = bar.contains(document.activeElement) ? document.activeElement.dataset.tag : undefined;
  const tags = countTags(list);
  for (const key of tagFilter) if (!tags.some((t) => t.key === key)) tags.push({ key, label: countTags([...data.owned, ...data.shared]).find((t) => t.key === key)?.label || key, n: 0 });
  bar.classList.toggle('hidden', !tags.length);
  bar.replaceChildren(h('span', { class: 'muted small' }, T('Schlagwörter:')),
    ...tags.map((t) => h('button', { class: 'chip' + (tagFilter.has(t.key) ? ' active' : ''), 'data-tag': t.key, 'aria-pressed': String(tagFilter.has(t.key)), onclick: () => {
      if (!tagFilter.delete(t.key)) tagFilter.add(t.key);
      renderBoards();
    } }, tagFilter.has(t.key) ? '✓ ' : '', t.label, h('span', { class: 'muted' }, ` ${t.n}`))),
    ...(tagFilter.size ? [h('button', { class: 'btn small', 'data-tag': '', onclick: () => {
      tagFilter.clear();
      renderBoards();
    } }, T('Filter aufheben'))] : []));
  if (focused !== undefined) ([...bar.querySelectorAll('[data-tag]')].find((x) => x.dataset.tag === focused) || bar.querySelector('button'))?.focus({ preventScroll: true });
}

async function duplicateFolder(f, skip = false) {
  try {
    const r = await followJob(api(`/api/folders/${f.id}/duplicate`, { method: 'POST', body: { skip } }), T('Der Ordner wird kopiert …'));
    if (r.refused.length) {
      toast(T('Es wurde nichts kopiert.'));
      const names = refusedNames(r);
      if (await confirmDialog(T('Nicht alle Boards lassen sich kopieren'), T`Diese Boards lassen sich gerade nicht kopieren: ${names}. Soll der Ordner ohne sie kopiert werden?`, T('Ohne sie kopieren'))) await duplicateFolder(f, true);
      return;
    }
    await load();
    setView({ kind: 'folder', id: r.folderId });
    toast(r.copied === 1 ? T('Ordner mit 1 Board kopiert. Die Kopie gehört dir.') : T`Ordner mit ${r.copied} Boards kopiert. Die Kopien gehören dir.`, 4000);
  } catch (e) {
    toast(e.message, 6000);
    load();
  }
}

function folderMenuItems(f) {
  const mine = mayOrder(f.teamId);
  return [
    { header: f.name },
    !mine ? null : { label: T('Umbenennen'), icon: 'edit', onClick: async () => {
      await askName(T('Ordner umbenennen'), T('Name'), f.name, (name) => api(`/api/folders/${f.id}`, { method: 'PATCH', body: { name } }));
      load();
    } },
    { label: T('Ordner mit Boards duplizieren'), icon: 'copy', onClick: () => duplicateFolder(f) },
    { label: T('Ordner als Vorlage speichern …'), icon: 'template', onClick: () => saveAreaDialog(f, data.teams) },
    !mine ? null : { label: T('Ordner löschen'), icon: 'trash', danger: true, onClick: async () => {
      if (!(await confirmDialog(T('Ordner löschen'), T`Der Ordner „${f.name}“ wird gelöscht. Die Boards darin bleiben erhalten.`, T('Löschen'), true))) return;
      await api(`/api/folders/${f.id}`, { method: 'DELETE' }).catch((e) => toast(e.message));
      load();
    } },
  ];
}

function folderActions(f) {
  const b = h('button', { class: 'btn small', 'data-focus': 'folder-actions', title: T('Ordner bearbeiten') }, h('span', { html: ICONS.more }), T('Ordner'));
  b.onclick = () => menu(b, folderMenuItems(f), { placement: 'bottom' });
  return b;
}

async function newFolder(teamId) {
  const r = await askName(teamId ? T('Ordner im Team anlegen') : T('Neuer Ordner'), teamId ? T('Name (für alle im Team sichtbar)') : T('Name (nur für dich sichtbar)'), '',
    (name) => api('/api/folders', { method: 'POST', body: { name, teamId } }));
  if (!r) return;
  await load();
  setView(teamId ? { kind: 'team', id: teamId, folder: r.id } : { kind: 'folder', id: r.id });
}

async function newTeam() {
  const r = await askName(T('Team erstellen'), T('Name des Teams'), '', (name) => api('/api/teams', { method: 'POST', body: { name } }));
  if (!r) return;
  await load();
  setView({ kind: 'team', id: r.id });
  openTeamDialog(r.id);
}

const moveToFolder = (b) => openFolderDialog(b, myFolders(), load);

/* ---------------- Team verwalten ---------------- */

async function openTeamDialog(id) {
  const body = h('div', { class: 'form share' });
  const m = modal(T('Team'), body);
  // Übersteht den Neuaufbau nach jeder Aktion: angefangene Eingaben, die gewählte Rolle und der nur einmal gezeigte Link
  const draft = { name: null, email: '', role: 'member', links: null };
  const render = async () => {
    let t;
    try {
      t = await api('/api/teams/' + id);
    } catch (e) {
      body.textContent = e.message;
      return;
    }
    const heading = () => body.closest('.modal')?.querySelector('h2')?.replaceChildren(T`Team „${t.name}“`);
    heading();
    const admin = t.myRole === 'admin';
    body.innerHTML = '';
    if (admin) {
      const name = h('input', { type: 'text', value: draft.name ?? t.name, maxlength: 80, oninput: (e) => (draft.name = e.target.value) });
      body.append(h('label', {}, T('Name'), h('div', { class: 'copy-row' }, name, h('button', { class: 'btn', onclick: async () => {
        await api('/api/teams/' + id, { method: 'PATCH', body: { name: name.value } });
        toast(T('Gespeichert'));
        t.name = name.value.trim();
        draft.name = null;
        heading();
        draft.links?.refresh(t.name);
        load();
      } }, T('Speichern')))));
      // Einladen über die E-Mail-Adresse – Mitglied wird die Person erst, wenn sie annimmt
      const input = h('input', { type: 'email', placeholder: T('E-Mail-Adresse'), autocomplete: 'off', inputmode: 'email', required: true, value: draft.email, oninput: (e) => (draft.email = e.target.value) });
      const role = h('select', { 'aria-label': T('Rolle'), onchange: (e) => (draft.role = e.target.value) }, teamRoleOptions(draft.role));
      body.append(h('form', { class: 'invite', onsubmit: async (e) => {
        e.preventDefault();
        const send = async (inviteUnregistered) => {
          const email = input.value.trim();
          try {
            const r = await api(`/api/teams/${id}/invitations`, { method: 'POST', body: { email, role: role.value, inviteUnregistered } });
            toast(r.invited ? T('Einladung verschickt – sobald die Person ein Konto hat, kann sie dem Team beitreten') : T('Einladung verschickt – die Person muss sie noch annehmen'), 4000);
            if (draft.email.trim() === email) draft.email = ''; // sonst steht dort schon die nächste Adresse
            render();
          } catch (ex) {
            if (ex.code === 'not_registered' && !inviteUnregistered) {
              const { mailEnabled = true } = await api('/api/config', { quiet: true }).catch(() => ({}));
              if (!mailEnabled) return toast(T('Zu dieser E-Mail-Adresse gibt es noch kein Konto. Ohne Mailserver geht keine Einladung hinaus: Die Person braucht zuerst ein Konto.'), 8000);
              if (await confirmDialog(T('Keine registrierte Adresse'), T`${email} ist nicht registriert. Soll eine Einladung per E-Mail verschickt werden? Sobald die Person ein Konto hat, kann sie dem Team beitreten.`, T('Einladung verschicken'))) await send(true);
              return;
            }
            toast(ex.message, 5000);
          }
        };
        return send(false);
      } }, h('div', { class: 'label' }, T('Person einladen')), h('div', { class: 'invite-row' }, input, role, h('button', { type: 'submit', class: 'btn primary' }, T('Einladen'))),
      h('p', { class: 'muted small' }, T('Die Person bekommt eine Benachrichtigung und tritt dem Team erst bei, wenn sie die Einladung annimmt.')),
      h('p', { class: 'muted small', id: 'team-external-hint' }, T('Externe öffnen die Boards des Teams wie Mitglieder, sehen aber andere Externe weder in Mitgliederlisten noch in Vorschlägen und laden auf Teamboards niemanden ein. Wer gleichzeitig auf einem Board arbeitet oder dort etwas beiträgt, bleibt für alle sichtbar.'))));
      if (t.invitations.length || t.pending.length) {
        const inv = h('div', { class: 'members' });
        for (const p of t.pending) {
          inv.append(h('div', { class: 'member' },
            h('span', { class: 'avatar sm' }, '✉'),
            h('div', { class: 'member-name' }, h('b', {}, p.email), h('span', { class: 'muted small' }, T`noch nicht registriert · eingeladen ${relTime(p.createdAt)}` + (p.role === 'external' ? ` · ${TEAM_ROLE.external}` : ''))),
            h('button', { class: 'btn small', onclick: async () => {
              await api(`/api/teams/${id}/pending/${p.id}`, { method: 'DELETE' }).catch((e) => toast(e.message));
              render();
            } }, T('Zurückziehen'))));
        }
        for (const u of t.invitations) {
          inv.append(h('div', { class: 'member' },
            h('span', { class: 'avatar sm', style: { background: u.color } }, initials(u.displayName)),
            h('div', { class: 'member-name' }, h('b', {}, u.displayName), h('span', { class: 'muted small' }, T`${u.email} · eingeladen ${relTime(u.createdAt)} als ${TEAM_ROLE[u.role] || TEAM_ROLE.member}`)),
            h('button', { class: 'btn small', onclick: async () => {
              await api(`/api/teams/${id}/invitations/${u.id}`, { method: 'DELETE' }).catch((e) => toast(e.message));
              render();
            } }, T('Zurückziehen'))));
        }
        body.append(h('div', {}, h('div', { class: 'label' }, T`Offene Einladungen (${t.invitations.length + t.pending.length})`), inv));
      }
    }
    if (admin && t.links) {
      if (draft.links) draft.links.refresh(t.name);
      else draft.links = teamLinksSection(id, t.name);
      body.append(draft.links);
    }
    if (admin && t.domains.length) body.append(h('p', { class: 'muted small' }, T`Personen mit einer bestätigten Adresse dieser Domains werden bei der Anmeldung von selbst Mitglied: ${t.domains.join(', ')}. Das legt die Administration fest.`));
    const list = h('div', { class: 'members' });
    for (const u of t.members) {
      const self = me && u.id === me.id;
      const controls = h('div', { class: 'row' },
        admin ? h('select', { 'aria-label': T`Rolle von ${u.displayName}`, onchange: async (e) => {
          try {
            await api(`/api/teams/${id}/members/${u.id}`, { method: 'PATCH', body: { role: e.target.value } });
            toast(T('Rolle geändert'));
            render();
            load();
          } catch (ex) {
            toast(ex.message);
            render();
          }
        } }, teamRoleOptions(u.role))
          : h('span', { class: 'muted small' }, TEAM_ROLE[u.role] || TEAM_ROLE.member),
        admin || self ? h('button', { class: 'btn small' + (self ? ' danger' : ''), onclick: async () => {
          if (self && !(await confirmDialog(T('Team verlassen'), T`Du verlierst den Zugriff auf die Boards des Teams „${t.name}“.`, T('Verlassen'), true))) return;
          try {
            await api(`/api/teams/${id}/members/${u.id}`, { method: 'DELETE' });
            if (self) {
              m.close();
              view = { kind: 'all' };
            } else render();
            load();
          } catch (ex) {
            toast(ex.message);
          }
        } }, self ? T('Verlassen') : T('Entfernen')) : null);
      list.append(h('div', { class: 'member' },
        h('span', { class: 'avatar sm', style: { background: u.color } }, initials(u.displayName)),
        h('div', { class: 'member-name' }, h('b', {}, u.displayName + (self ? T(' (du)') : '')), u.email ? h('span', { class: 'muted small' }, u.email) : null),
        controls));
    }
    body.append(h('div', {}, h('div', { class: 'label' }, T`Mitglieder (${t.members.length})`), list));
    body.append(h('p', { class: 'muted small' }, T('Boards ordnest du über „Teilen“ → „Team“ zu. Dort legst du auch fest, ob das Team bearbeiten, kommentieren oder nur ansehen darf.')));
    if (admin) {
      body.append(h('div', { class: 'form-actions' }, h('button', { class: 'btn', disabled: !webhooksEnabled(), title: webhooksEnabled() ? null : T('abgeschaltet'), onclick: () => import('./webhooks-ui.js').then((mod) => mod.openWebhooks({ teamId: id, teamName: t.name })) }, T('Chat-Anbindung …')), h('span', { class: 'spacer' }), h('button', { class: 'btn danger', onclick: async () => {
        if (!(await confirmDialog(T('Team löschen'), T`Das Team „${t.name}“ wird gelöscht. Die Boards bleiben bei ihren Besitzern erhalten, sind aber nicht mehr für das Team freigegeben.`, T('Löschen'), true))) return;
        try {
          await api('/api/teams/' + id, { method: 'DELETE' });
          m.close();
          view = { kind: 'all' };
          load();
        } catch (ex) {
          toast(ex.message);
        }
      } }, T('Team löschen'))));
    }
  };
  await render();
}

// Mit dem Archiv ändern sich auch die eigenen Aufgaben
const refresh = () => {
  load();
  loadTasks(true);
};

function boardMenu(anchor, b) {
  const owner = b.role === 'owner';
  const edit = ['owner', 'editor'].includes(b.role) && !b.archived;
  const stays = !!(b.team?.member || (b.workspace && !owner)); // auch ohne eigene Einladung
  menu(anchor, [
    { label: T('Öffnen'), icon: 'fit', onClick: () => (location.href = '/board/' + b.id) },
    { label: owner ? T('Teilen & Team …') : T('Teilen …'), icon: 'share', onClick: () => openShareDialog(b.id, { me, onLeave: load, onClose: load }) },
    { label: T('In Ordner verschieben …'), icon: 'folder', onClick: () => moveToFolder(b) },
    edit ? { label: T('Umbenennen'), icon: 'edit', onClick: async () => {
      if (await askName(T('Board umbenennen'), T('Name'), b.name, (name) => api('/api/boards/' + b.id, { method: 'PATCH', body: { name } }))) load();
    } } : null,
    edit ? { label: T('Schlagwörter des Boards …'), icon: 'tag', onClick: () => openBoardTags(b, { onSaved: () => load() }) } : null,
    edit ? { label: T('Beschreibung und Status …'), icon: 'edit', onClick: () => openBoardInfo(b, { onSaved: () => load() }) } : null,
    !b.canCopy ? null : { label: T('Duplizieren'), icon: 'copy', onClick: async () => {
      try {
        await api(`/api/boards/${b.id}/duplicate`, { method: 'POST' });
        toast(T('Board dupliziert – die Kopie gehört dir'));
        load();
      } catch (e) {
        toast(e.message);
      }
    } },
    { label: T('Link kopieren'), icon: 'link', onClick: async () => {
      try {
        await navigator.clipboard.writeText(location.origin + '/board/' + b.id);
        toast(T('Link kopiert'));
      } catch {
        toast(location.origin + '/board/' + b.id, 5000);
      }
    } },
    '-',
    owner ? (b.archived ? { label: T('Aus dem Archiv zurückholen'), icon: 'restore', onClick: async () => (await unarchiveBoard(b.id)) && refresh() }
      : { label: T('Archivieren …'), icon: 'archive', onClick: async () => (await archiveBoard(b.id, b.name)) && refresh() }) : null,
    b.mainOwner ? { label: T('In den Papierkorb'), icon: 'trash', danger: true, onClick: async () => {
      if (await confirmDialog(T('Board löschen'), T`„${b.name}“ kommt in den Papierkorb und ist für alle Mitglieder nicht mehr erreichbar. Du kannst es dort wiederherstellen, bis es nach Ablauf der Frist endgültig gelöscht wird.`, T('In den Papierkorb'), true)) {
        try {
          await api('/api/boards/' + b.id, { method: 'DELETE' });
          toast(T('Board liegt im Papierkorb'), 5000, { label: T('Rückgängig'), onClick: async () => {
            const r = await api(`/api/trash/${b.id}/restore`, { method: 'POST' }).catch((e) => toast(e.message));
            if (r?.workspace) toast(restoredText(b.name, r), 8000);
            load();
            loadTrash(true);
          } });
          load();
          loadTrash(true);
        } catch (e) {
          toast(e.message);
        }
      }
    } } : b.member || !stays ? { label: b.member ? T('Board verlassen …') : T('Aus meiner Liste entfernen'), icon: 'close', danger: true, onClick: async () => {
      // Mitglieder verlieren dabei den Zugriff – nur nach Rückfrage
      if (b.member && !(await confirmDialog(T('Board verlassen'), stays ? T('Deine persönliche Einladung endet. Über Team oder Arbeitsbereich bleibt das Board für dich erreichbar, womöglich mit einer anderen Rolle.') : T`Du verlierst den Zugriff auf „${b.name}“, bis du erneut eingeladen wirst.`, T('Verlassen'), true))) return;
      try {
        await api(`/api/boards/${b.id}/members/${me.id}`, { method: 'DELETE' });
        load();
      } catch (e) {
        toast(e.message);
      }
    } } : null,
  ], { placement: 'bottom' });
}

// Ohne Mailserver ließe sich eine neue Adresse nicht bestätigen: Dann trägt sie nur die Administration ein
let mailOff = false;
api('/api/config', { quiet: true }).then((c) => {
  mailOff = c.mailEnabled === false;
  if (mailOff && me) renderUser();
}).catch(() => {});

function renderUser() {
  const b = document.getElementById('dash-user');
  b.textContent = initials(me.displayName);
  b.style.background = me.color;
  b.style.color = readableOn(me.color);
  b.title = me.displayName + T(' – Konto');
  document.getElementById('dash-admin').classList.toggle('hidden', me.role !== 'admin');
  // Ältere Konten ohne E-Mail-Adresse: Anmeldung künftig nur noch per E-Mail
  const hint = document.getElementById('dash-account-hint');
  hint.innerHTML = '';
  if (!me.email && !me.pendingEmail) {
    hint.append(h('div', { class: 'invite-card warn', role: 'status' },
      h('span', { class: 'invite-text' }, h('b', {}, mailOff ? T('Dein Konto hat keine E-Mail-Adresse. ') : T('Bitte hinterlege eine E-Mail-Adresse. ')), T('Die Anmeldung ist künftig nur noch mit E-Mail-Adresse möglich; ohne Adresse kannst du außerdem nicht zu Teams oder Boards eingeladen werden.'), mailOff ? ' ' + T('Ohne Mailserver kann sie nur ein Administrator eintragen.') : ''),
      mailOff ? null : h('button', { class: 'btn small primary', onclick: () => openProfileDialog(me, (u) => {
        me = u;
        renderUser();
      }) }, T('Jetzt ergänzen'))));
  }
}

// Willkommenstext der Administration. Ausgeblendet bleibt er, bis sich der Text ändert.
function renderBanner(text) {
  const box = document.getElementById('dash-banner'), mark = sha256(text).slice(0, 16);
  if (!text || loadPref('bannerSeen', '') === mark) return;
  box.replaceChildren(h('div', { class: 'dash-welcome', role: 'note' }, h('p', {}, text),
    h('button', { class: 'icon-btn small', title: T('Ausblenden'), html: ICONS.close, onclick: () => {
      savePref('bannerSeen', mark);
      box.replaceChildren();
    } })));
}

document.getElementById('dash-search').addEventListener('input', () => {
  // Statt der Ansicht stehen die Treffer da. Ohne ihre Adresse führt ein erneuter Aufruf wieder zu ihr
  history.replaceState({ view }, '', searchValue() && !BOARD_VIEWS.has(view.kind) ? '/' : address(view));
  render();
  searchContents();
});
// Beim Zurückblättern stellt der Browser das Suchwort wieder her, ohne ein Ereignis am Feld auszulösen
window.addEventListener('pageshow', () => setTimeout(() => {
  if (!searchValue()) return;
  render();
  searchContents();
}));
document.getElementById('dash-tpl-toggle').addEventListener('click', () => {
  tplCollapsed = !tplCollapsed;
  savePref('dashTplCollapsed', tplCollapsed);
  renderTemplates();
});
document.getElementById('dash-show-all').addEventListener('click', () => setView({ kind: 'all' }));
document.getElementById('dash-sort').addEventListener('change', (e) => savePrefs({ sort: e.target.value }));
document.getElementById('dash-status').addEventListener('change', (e) => {
  statusFilter = e.target.value;
  renderBoards();
});
document.getElementById('dash-class').addEventListener('change', (e) => {
  classFilter = e.target.value;
  renderBoards();
});
document.getElementById('dash-select').addEventListener('click', () => {
  setSelecting(!selection.on);
  renderBoards();
});
document.getElementById('dash-user').addEventListener('click', (e) => menu(e.currentTarget, accountMenuItems(me, (u) => {
  me = u;
  renderUser();
}), { placement: 'bottom' }));
document.getElementById('dash-admin').innerHTML = ICONS.settings;
document.getElementById('dash-dark').innerHTML = ICONS.moon;
document.getElementById('dash-dark').addEventListener('click', (e) => menu(e.currentTarget, schemeItems(me), { placement: 'bottom' }));
document.getElementById('dash-all-templates').addEventListener('click', openAllTemplates);
// Jede Ansicht steht auch am Eintrag im Verlauf des Browsers: „Zurück“ von einem Verweis (#unbenutzt, #archiv) führt so wieder zu ihr
history.replaceState({ view }, '', location.href);
window.addEventListener('hashchange', () => {
  const kind = LINKED[location.hash], invited = location.hash === '#einladungen';
  if (kind) {
    document.getElementById('dash-search').value = ''; // Ein Suchwort stünde vor dem, wohin der Verweis führt
    searchContents();
    setView({ kind });
    // Was dorthin kam, kann neuer sein als der letzte Abruf
    if (kind === 'trash') loadTrash(true);
    if (kind === 'archive') load(true);
  }
  if (linkedWorkspace()) setView({ kind: 'workspace', id: linkedWorkspace() });
  if (!location.hash && history.state?.view) setView(history.state.view);
  if (invited) loadInvitations();
});

// Zurück vom Bestätigen beim Anmeldedienst (GET /api/auth/confirm)
const CONFIRMED = {
  ok: T('Bestätigt. Du hast jetzt 15 Minuten Zeit, zum Beispiel unter „Sicherheit & Geräte“.'),
  stale: T('Der Anmeldedienst teilt nicht mit, dass du dich gerade neu ausgewiesen hast. Bitte versuche es noch einmal oder wende dich an deine IT.'),
  other: T('Beim Anmeldedienst ist ein anderes Konto angemeldet als hier.'),
  failed: T('Die Bestätigung beim Anmeldedienst ist fehlgeschlagen. Bitte versuche es noch einmal.'),
};
const confirmResult = new URLSearchParams(location.search).get('confirm');
if (confirmResult !== null) {
  history.replaceState(history.state, '', location.pathname + location.hash);
  if (Object.hasOwn(CONFIRMED, confirmResult)) toast(CONFIRMED[confirmResult], 9000);
}

const importInput = h('input', { type: 'file', accept: '.json,application/json,.drawio,.pptx,.vsdx', style: { display: 'none' } });
document.body.append(importInput);
document.getElementById('dash-import').addEventListener('click', () => importInput.click());
// Die Meldung des Browsers zu kaputtem JSON ist englisch und nennt nur Zeichenpositionen
function parseBoard(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(T('Die Datei ist beschädigt oder keine JSON-Datei.'));
  }
}
importInput.addEventListener('change', async () => {
  const f = importInput.files[0];
  importInput.value = '';
  if (!f) return;
  try {
    // draw.io, PowerPoint und Visio: Der Dateiname wird zum Namen des Boards
    const foreign = /\.(drawio|pptx|vsdx)$/i.test(f.name) ? await (await import('./import-file.js')).readForeign(f) : null;
    if (foreign && !foreign.elements.length) return toast(T('Keine Elemente gefunden'));
    const d = foreign ? { name: f.name.replace(/\.[a-z]+$/i, ''), elements: foreign.elements } : parseBoard(await f.text());
    const elements = Array.isArray(d) ? d : Array.isArray(d?.elements) ? d.elements : Object.values(d?.elements || {});
    // Auch ein leeres Board ist ein Export. Alles andere ohne Elemente ist eine fremde Datei.
    if (!foreign && !(d && (Array.isArray(d) || d.elements) && elements.every((e) => e && typeof e === 'object' && typeof e.type === 'string') && (elements.length || typeof d.name === 'string'))) return toast(T('Das ist keine Board-Datei: Darin sind keine Elemente eines Boards.'), 5000);
    const b = await api('/api/boards', { method: 'POST', body: { name: d.name || f.name.replace(/\.((dlz|vibe)board\.)?json$/, ''), elements, description: d.description, icon: d.icon, cardFields: d.cardFields, layers: d.layers, commentLabels: d.commentLabels, background: d.background, startView: d.startView, boardNotes: d.boardNotes, source: d.source } });
    // Vor dem Öffnen zeigen, was der Datei fehlt oder nicht übernommen wurde
    const images = b.rejected?.length || 0;
    if (foreign && images) toast(images === 1 ? T`1 Bild wurde nicht übernommen: ${b.rejected[0].reason}` : T`${images} Bilder wurden nicht übernommen: ${b.rejected[0].reason}`, 6000);
    await showGaps(T('Import abgeschlossen'), T('Das Board ist angelegt. Das fehlt darin:'), { ...(foreign ? { tooLarge: b.skipped?.tooLarge } : b.skipped), images });
    if (foreign?.notes?.length) await (await import('./import-file.js')).showNotes(foreign.elements.length, foreign.notes);
    // Lange genug zu lesen, bevor das Board öffnet
    if (foreign?.skipped) {
      const n = foreign.elements.length;
      toast(n === 1 ? T`1 Element importiert, ${foreign.skipped} nicht übernommen (z. B. Diagramme oder SmartArt)` : T`${n} Elemente importiert, ${foreign.skipped} nicht übernommen (z. B. Diagramme oder SmartArt)`, 4000);
      await new Promise((r) => setTimeout(r, 3500));
    }
    location.href = '/board/' + b.id;
  } catch (e) {
    toast(T('Import fehlgeschlagen: ') + e.message);
  }
});

(async () => {
  try {
    const account = await api('/api/auth/me');
    me = account.user;
    schemeFrom(me);
    canCreateTeam = account.canCreateTeam !== false;
  } catch {
    location.href = '/login';
    return;
  }
  renderUser();
  brandingReady.then(({ banner }) => renderBanner(banner));
  showAnnouncements(document.getElementById('dash-announcements'), openLink);
  renderTemplates();
  Promise.all([loadCustom(), designReady]).then(([r]) => {
    templateState = r;
    renderTemplates();
  });
  document.getElementById('dash-bell').append(bellButton());
  refreshBell();
  load();
  loadTasks();
  loadFeed();
  loadInvitations();
  loadTrash(true);
  refreshUnused(true);
  legalFooter().then((f) => document.getElementById('footer').append(f));
  // Antwortet der Server langsam, folgt die nächste Auffrischung erst nach der laufenden, spätestens aber nach zwei Minuten
  let since = 0;
  setInterval(() => {
    if (since && Date.now() - since < 120000) return;
    const mine = since = Date.now();
    Promise.allSettled([load(true), loadTasks(true), loadInvitations(true), refreshBell(), refreshUnused(true), trashKnown || loadTrash(true)]).then(() => {
      if (since === mine) since = 0;
    });
  }, 30000);
  setInterval(loadFeed, 60000);
})();
