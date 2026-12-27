// Projektarbeit: Aufgaben-Übersicht, Versionsverlauf, Import von Karten aus CSV, Direktlinks auf Elemente
import { T, LOCALE } from './i18n.js';
import { h, ICONS, toast, modal, api, initials, relTime, confirmDialog, promptDialog, throttle, uid, messageLabel, localDate } from './util.js';
import './card-status.js';
import { parseCsv, decodeText } from './csv.js';
import { cardsFromRows } from './card-import.js';
import { app, getEl, bounds, fitTo, setSelection } from './core.js';
import { currentSidePanel, renderSidePanel, toggleSidePanel, placeElements } from './ui.js';

const renderSidePanelClose = () => toggleSidePanel(currentSidePanel());
import { PRIORITIES, cardTags, assigneesOf, assigneeFields, cardValues } from './render.js';

export { localDate };
const { DONE: DONE_RE, pointsSum } = globalThis.CardStatus;

const today = () => localDate();
const statusOf = (c) => String(c.status || '').trim();
const isDone = (c) => DONE_RE.test(statusOf(c));
const isOverdue = (c) => c.due && !isDone(c) && c.due < today();
const fmtDue = (d) => {
  if (!d) return '';
  const date = new Date(d + 'T00:00');
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(LOCALE, sameYear ? { day: '2-digit', month: '2-digit' } : { day: '2-digit', month: '2-digit', year: 'numeric' });
};

function jumpTo(el) {
  if (!el) return;
  // Auf schmalen Bildschirmen verdeckt das Panel die Karte
  if (innerWidth < 760 && currentSidePanel()) renderSidePanelClose();
  if (el.type === 'comment') {
    fitTo({ x: el.x - 200, y: el.y - 200, w: 400, h: 400 }, { maxZ: 1.5 });
    setTimeout(() => app.emit('openComment', el.id), 320);
    return;
  }
  setSelection([el.id]);
  fitTo(bounds(el), { maxZ: 1.5, pad: 200 });
}

// Zugewiesene Kommentare erscheinen wie Karten in der Aufgabenliste
function commentTasks() {
  return [...app.els.values()].filter((e) => e.type === 'comment' && e.task && (e.thread || []).length).map((c) => ({
    id: c.id, type: 'comment', title: '💬 ' + messageLabel(c.thread[0]).slice(0, 120), status: c.resolved ? T('Erledigt') : T('Offen'),
    due: c.task.due, assignee: c.task.assignee, assigneeId: c.task.assigneeId, color: '#f08c00',
  }));
}

/* ================================================================== */
/* Aufgaben-Panel                                                      */
/* ================================================================== */

let taskFilter = 'open';

// Zuständige als kleine Kreise, auch für die Kartenansichten
export function assigneeAvatars(c) {
  const list = assigneesOf(c);
  return list.length ? h('span', { class: 'avatar-row' }, list.map((p) => h('span', { class: 'avatar xs', title: p.name }, initials(p.name)))) : null;
}

function matchesMe(c) {
  const mine = [app.user.name, app.me && app.me.username].filter(Boolean).map((n) => n.toLowerCase());
  return assigneesOf(c).some((p) => (p.id ? p.id === String(app.user.id) : c.type !== 'comment' && mine.includes(p.name.trim().toLowerCase())));
}

function renderTasks(side, close) {
  const cards = [...app.els.values()].filter((e) => e.type === 'card' && !e.hidden).concat(commentTasks());
  const filters = [['open', T('Offen')], ['mine', T('Mir zugewiesen')], ['overdue', T('Überfällig')], ['all', T('Alle')]];
  const list = cards.filter((c) => taskFilter === 'all' || (taskFilter === 'open' && !isDone(c)) ||
    (taskFilter === 'mine' && matchesMe(c)) || (taskFilter === 'overdue' && isOverdue(c)));
  const open = cards.filter((c) => !isDone(c)).length;
  side.append(h('div', { class: 'side-head' }, h('h3', {}, T`Aufgaben (${open} offen)`), h('span', { class: 'spacer' }), close));
  side.append(h('div', { class: 'side-actions' }, h('div', { class: 'seg' }, filters.map(([k, l]) =>
    h('button', { class: 'btn small' + (taskFilter === k ? ' active' : ''), onclick: () => { taskFilter = k; renderSidePanel(); } }, l)))));
  if (!cards.length) {
    side.append(h('p', { class: 'muted pad' }, (app.viewOnly ? T('Noch keine Karten.') : T('Noch keine Karten. Mit dem Karten-Werkzeug (K) legst du Aufgaben mit Zuständigkeit, Fälligkeit, Status, Priorität und Story Points an – oder du importierst sie aus einer CSV-Datei.'))));
    side.append(h('div', { class: 'side-actions' }, app.viewOnly ? null : h('button', { class: 'btn small', onclick: () => app.emit('openCsvImport') }, h('span', { html: ICONS.upload }), T('Aus CSV importieren'))));
    return;
  }
  // Nach Status gruppieren
  const groups = new Map();
  for (const c of list.sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || String(a.title).localeCompare(String(b.title)))) {
    const k = statusOf(c) || T('Ohne Status');
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(c);
  }
  if (!list.length) side.append(h('p', { class: 'muted pad' }, T('Keine Aufgaben für diesen Filter.')));
  for (const [status, items] of groups) {
    const pts = pointsSum(items);
    side.append(h('div', { class: 'task-group' }, h('span', {}, status), h('span', { class: 'muted small' }, `${items.length}${pts ? T` · ${pts.toLocaleString(LOCALE)} SP` : ''}`)));
    for (const c of items) {
      const prio = Object.hasOwn(PRIORITIES, c.priority) ? PRIORITIES[c.priority] : null;
      side.append(h('button', { class: 'task-row', onclick: () => jumpTo(getEl(c.id)) },
        h('span', { class: 'task-color', style: { background: c.color || '#4262ff' } }),
        h('span', { class: 'task-main' },
          h('span', { class: 'task-title' }, c.key ? h('span', { class: 'muted' }, c.key + ' ') : null, c.title || T('Ohne Titel')),
          h('span', { class: 'task-meta' },
            prio ? h('span', { style: { color: prio.color }, title: T('Priorität') }, `${prio.icon} ${prio.label}`) : null,
            c.due ? h('span', { class: isOverdue(c) ? 'overdue' : '' }, '📅 ' + fmtDue(c.due)) : null,
            c.points ? h('span', { title: T('Story Points') }, T`${c.points} SP`) : null,
            cardTags(c).slice(0, 3).map((t) => h('span', { class: 'task-tag' }, t)))),
        assigneeAvatars(c)));
    }
  }
  side.append(h('div', { class: 'side-actions' }, h('a', { class: 'btn small', href: '/#aufgaben', target: '_blank', rel: 'noopener' }, T('Meine Aufgaben auf allen Boards'))));
}

/* ================================================================== */
/* Versionsverlauf                                                     */
/* ================================================================== */

const KIND = { manual: T('Gesichert'), auto: T('Automatisch'), restore: T('Vor Wiederherstellung') };

async function renderVersions(side, close) {
  side.append(h('div', { class: 'side-head' }, h('h3', {}, T('Versionsverlauf')), h('span', { class: 'spacer' }), close));
  side.append(h('div', { class: 'side-actions' }, h('button', { class: 'btn small primary', onclick: async () => {
    const label = await promptDialog(T('Version sichern'), T('Name der Version (optional)'), '');
    if (label === null) return;
    try {
      await api(`/api/boards/${app.boardId}/versions`, { method: 'POST', body: { label } });
      toast(T('Version gesichert'));
      renderSidePanel();
    } catch (e) {
      toast(e.message);
    }
  } }, h('span', { html: ICONS.plus }), T('Aktuellen Stand sichern'))));
  side.append(h('p', { class: 'muted pad small' }, T('Während das Board bearbeitet wird, entsteht höchstens alle 30 Minuten automatisch eine Version. Beim Wiederherstellen wird der aktuelle Stand vorher gesichert.')));
  const box = h('div', { class: 'version-list' }, h('p', { class: 'muted pad' }, T('Wird geladen …')));
  side.append(box);
  let versions;
  try {
    ({ versions } = await api(`/api/boards/${app.boardId}/versions`));
  } catch (e) {
    box.innerHTML = '';
    box.append(h('p', { class: 'muted pad' }, e.message));
    return;
  }
  if (currentSidePanel() !== 'versions') return;
  box.innerHTML = '';
  if (!versions.length) box.append(h('p', { class: 'muted pad' }, T('Noch keine Versionen.')));
  else if (app.canCopy) box.append(h('div', { class: 'side-actions' }, h('button', { class: 'btn small replay-open', onclick: () => app.emit('openReplay', versions) }, h('span', { html: ICONS.play }), T('Wiedergabe'))));
  for (const v of versions) {
    const when = new Date(v.createdAt).toLocaleString(LOCALE, { dateStyle: 'medium', timeStyle: 'short' });
    box.append(h('div', { class: 'version-row' },
      h('div', { class: 'version-title' }, v.label || (v.kind === 'manual' ? T('Ohne Namen') : KIND[v.kind] || T('Version')), h('span', { class: 'pill' + (v.kind === 'manual' ? ' accent' : '') }, KIND[v.kind] || v.kind)),
      h('div', { class: 'muted small' }, T`${when} · ${relTime(v.createdAt)}${v.by ? ' · ' + v.by : ''} · ${v.elementCount} Elemente`),
      h('div', { class: 'row' },
        h('button', { class: 'btn small', onclick: async () => {
          const ok = await confirmDialog(T('Version wiederherstellen?'), T`Das Board wird für alle auf den Stand vom ${when} zurückgesetzt. Der aktuelle Stand wird vorher als Version gesichert.`, T('Wiederherstellen'), true);
          if (!ok) return;
          try {
            await api(`/api/boards/${app.boardId}/versions/${v.id}/restore`, { method: 'POST' });
            toast(T('Version wiederhergestellt – Board wird neu geladen'));
          } catch (e) {
            toast(e.message);
          }
        } }, T('Wiederherstellen')),
        !app.canCopy ? null : h('button', { class: 'btn small', onclick: async () => {
          // Tab sofort (im Klick) öffnen, sonst blockieren Pop-up-Blocker ihn nach dem Warten auf den Server
          const win = window.open('about:blank', '_blank');
          try {
            const r = await api(`/api/boards/${app.boardId}/versions/${v.id}/copy`, { method: 'POST' });
            if (win) {
              win.opener = null;
              win.location.href = '/board/' + r.id;
            } else location.href = '/board/' + r.id;
          } catch (e) {
            if (win) win.close();
            toast(e.message);
          }
        } }, T('Als Kopie öffnen')))));
  }
}

app.on('renderPanel', (kind, side, close) => {
  if (kind === 'tasks') renderTasks(side, close);
  else if (kind === 'versions') renderVersions(side, close);
});
// Nur neu aufbauen, wenn sich Karten geändert haben (Scrollposition bleibt erhalten)
let taskSig = '';
app.on('render', throttle(() => {
  if (currentSidePanel() !== 'tasks') return (taskSig = '');
  const sig = JSON.stringify([...app.els.values()].filter((e) => e.type === 'card').map((c) => [c.id, c.title, c.status, c.assignee, c.coAssignees, c.due, c.priority, c.points, c.key, c.tags, c.color, c.hidden]).concat(commentTasks()));
  if (sig === taskSig) return;
  taskSig = sig;
  const side = document.getElementById('sidepanel');
  const top = side.scrollTop;
  renderSidePanel();
  side.scrollTop = top;
}, 500));

/* ================================================================== */
/* Karten aus CSV / Tabellen importieren (z. B. Jira-, Azure-DevOps- oder Excel-Export)  */
/* ================================================================== */

const STATUS_COLORS = ['#4262ff', '#f59f00', '#7048e8', '#e64980', '#12b886', '#1098ad', '#868e96'];

export function layoutCards(cards, byStatus = true) {
  const els = [];
  const cw = 300, gap = 20;
  const ch = (c) => 140 + (c.key ? 16 : 0) + (c.tags.length ? 24 : 0) + (c.description ? 20 : 0) + cardValues({ ...c, type: 'card' }).filter((v) => v.field.show).length * 16;
  const groups = new Map();
  for (const c of cards) {
    const k = byStatus ? c.status || T('Ohne Status') : '';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(c);
  }
  let gi = 0, x = 0;
  for (const [status, list] of groups) {
    const color = STATUS_COLORS[gi % STATUS_COLORS.length];
    let y = 0;
    if (byStatus) {
      const head = `${status} (${list.length})`.slice(0, 80);
      const lines = Math.min(3, Math.ceil(head.length / 20));
      els.push({ id: uid(), type: 'text', x, y: -20 - lines * 30, w: cw, h: lines * 30 + 8, text: head, fontSize: 24, bold: true, color: '#1a1a1a', align: 'left' });
      list.forEach((c, i) => {
        els.push({ id: uid(), type: 'card', x, y, w: cw, h: ch(c), color, ...c, author: app.user.name || '' });
        y += ch(c) + gap;
      });
      x += cw + 60;
    } else {
      const cols = Math.ceil(Math.sqrt(list.length));
      let rowY = 0;
      for (let i = 0; i < list.length; i += cols) {
        const row = list.slice(i, i + cols);
        row.forEach((c, k) => els.push({ id: uid(), type: 'card', x: k * (cw + gap), y: rowY, w: cw, h: ch(c), color, ...c, author: app.user.name || '' }));
        rowY += Math.max(...row.map(ch)) + gap;
      }
    }
    gi++;
  }
  return els;
}

app.on('openCsvImport', () => {
  if (app.viewOnly) return;
  const ta = h('textarea', { rows: 10, class: 'mono', placeholder: T('Titel;Status;Zuständig;Fällig;Story Points;Priorität\nLogin-Seite bauen;In Arbeit;Alex;2026-11-20;5;Hoch') });
  const file = h('input', { type: 'file', accept: '.csv,.tsv,.txt,text/csv' });
  let known = ''; // zuletzt aus einer Datei übernommen
  const byStatus = h('input', { type: 'checkbox', checked: true });
  const info = h('p', { class: 'muted small' }), left = h('p', { class: 'small', role: 'status' });
  // Mehrdeutige Daten und Unpassendes in eigenen Feldern bleiben leer. Welche Spalten das trifft, steht schon vor dem Anlegen da.
  const leftOut = (missed) => T`Nicht oder nur gekürzt übernommen, weil mehrdeutig, unpassend oder zu lang: ${missed.map(([name, n]) => `${name} (${n})`).join(', ')}`;
  const update = () => {
    const rows = parseCsv(ta.value);
    const { cards, missed } = cardsFromRows(rows, app.session.cardFields);
    const more = rows.length - 1 > 500 ? T` (Datei enthält ${rows.length - 1} Zeilen – höchstens 500 werden übernommen)` : '';
    info.textContent = cards.length ? T`Karten erkannt: ${cards.length}${more}${cards.some((c) => c.status) ? ' · ' + new Set(cards.map((c) => c.status || T('Ohne Status'))).size + T(' Status-Spalten') : ''}` : T('Noch keine Daten.');
    left.textContent = missed.length ? leftOut(missed) : '';
  };
  ta.addEventListener('input', update);
  file.addEventListener('change', async () => {
    const f = file.files[0], text = f && decodeText(new Uint8Array(await f.arrayBuffer()));
    if (text === undefined) return;
    if (ta.value.trim() && ta.value !== known && !(await confirmDialog(T('Text ersetzen?'), T('Die Datei ersetzt den Text, den du eingegeben hast.'), T('Ersetzen')))) return void (file.value = '');
    ta.value = text;
    known = ta.value;
    update();
  });
  const form = h('form', { class: 'form', onsubmit: (e) => {
    e.preventDefault();
    const { cards, missed } = cardsFromRows(parseCsv(ta.value), app.session.cardFields);
    if (!cards.length) return toast(T('Keine Karten erkannt'));
    if (app.viewOnly) return toast(T('Das Bearbeiten ist gerade gesperrt. Deine Eingabe bleibt im Dialog stehen.'), 6000);
    const placed = placeElements(layoutCards(cards, byStatus.checked), { select: true });
    if (!placed) return;
    toast(T`${placed.filter((e) => e.type === 'card').length} Karten importiert` + (missed.length ? '. ' + leftOut(missed) : ''), missed.length ? 10000 : undefined);
    m.close();
  } },
  h('p', { class: 'muted' }, T('CSV-Datei wählen oder Tabelle einfügen (z. B. aus Excel, Jira oder Azure DevOps). Erkannte Spalten: Titel/Summary, Beschreibung, Zuständig/Assignee, Status, Fällig/Due Date, Story Points, Priorität, Schlüssel/Issue Key, Labels. Ohne Kopfzeile wird jede Zeile zu einer Karte.')),
  file, ta, info, left,
  h('label', { class: 'check' }, byStatus, T('Nach Status in Spalten anordnen (Kanban)')),
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Karten anlegen'))));
  const m = modal(T('Karten importieren'), form, { wide: true });
  update();
  setTimeout(() => ta.focus(), 0);
});

/* ================================================================== */
/* Direktlink auf ein Element: /board/<id>#el=<elementId>              */
/* ================================================================== */

function focusFromHash() {
  const m = /^#el=([\w-]{1,64})$/.exec(location.hash);
  if (!m) return;
  const el = getEl(m[1]);
  if (el) setTimeout(() => jumpTo(el), 150);
  else toast(T('Das verlinkte Element gibt es nicht mehr'));
  history.replaceState(null, '', location.pathname + location.search);
}

let firstLoad = true;
app.on('loaded', () => {
  if (!firstLoad) return;
  firstLoad = false;
  focusFromHash();
});
window.addEventListener('hashchange', focusFromHash);
