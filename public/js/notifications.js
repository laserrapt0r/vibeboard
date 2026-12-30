// Benachrichtigungen (Glocke): Erwähnungen, Antworten und zugewiesene Kommentare – auf der Startseite und im Board
import { T, guestName } from './i18n.js';
import { h, api, ICONS, relTime, toast, initials } from './util.js';
import { popover, closePop } from './menu.js';

const KIND = { board_news: T('hat eine Statusmeldung geschrieben'), review: T('bittet dich um eine Prüfung'), review_result: T('hat über deine Prüfung entschieden'), review_approved: T('hat deine Prüfung genehmigt'), review_rejected: T('hat deine Prüfung abgelehnt'), review_changes: T('hat deine Prüfung mit Änderungen angenommen'), review_due: T('Die Frist für deine Prüfung ist abgelaufen'), mention: T('hat dich erwähnt'), mention_all: T('hat alle auf dem Board erwähnt'), mention_text: T('hat dich auf dem Board erwähnt'), reply: T('hat geantwortet'), chat_mention: T('hat dich im Board-Chat erwähnt'), chat_reply: T('hat dir im Board-Chat geantwortet'), comment: T('hat einen Kommentar geschrieben'), task: T('hat dir einen Kommentar zugewiesen'), assigned: T('hat dich als zuständig eingetragen'), due_soon: T('Bald fällig: Du bist zuständig'), team_invite: T('lädt dich in ein Team ein'), board_shared: T('hat ein Board mit dir geteilt'), board_owner: T('hat dir ein Board übertragen'), access_request: T('bittet um Zugriff auf ein Board'), access_granted: T('hat deine Zugriffsanfrage angenommen'), access_denied: T('Deine Zugriffsanfrage wurde abgelehnt'), board_changes: T('– neue Änderungen auf dem Board'), workspace_access: T('hat mehr Zugriff auf deine Boards gegeben') };
// Aufräumen unbenutzter Boards: kommt vom Server, nicht von einer Person
const CLEANUP = { board_unused: () => T('werden bald aufgeräumt'), board_tidied: (n) => (n.tidied === 'trash' && !n.own ? T('liegen jetzt beim Besitzer im Papierkorb, nur er kann sie zurückholen') : n.tidied === 'trash' ? T('liegen jetzt im Papierkorb') : T('liegen jetzt im Archiv')) };
const says = (n) => CLEANUP[n.kind]?.(n) || KIND[n.kind] || '';
const WS_ROLE = { viewer: T('Ansehen'), commenter: T('Kommentieren'), editor: T('Bearbeiten'), manager: T('Verwalten') };
// Abonnierte Boards nennen mehrere Personen: „Anna, Ben +2“
const actorOf = (n) => (CLEANUP[n.kind] ? T('Unbenutzte Boards') : n.kind === 'board_changes' ? String(n.actor || '').split(', ').map((p) => (p === 'Anonym' ? T('Anonym') : guestName(p))).join(', ') : n.workspace && !n.actor ? T('Jemand') : guestName(n.actor));
// Arbeitsbereich: „Ben: Bearbeiten, Team Vertrieb: Ansehen, +2“. Wen man als Externe nicht sehen soll, steht ohne Namen da.
const excerptOf = (n) => (n.workspace ? [...n.people.map((p) => `${!p.name ? T('Eine Person') : p.team ? T`Team ${p.name}` : p.name}: ${WS_ROLE[p.role] || ''}`), ...(n.more ? ['+' + n.more] : [])].join(', ') : n.excerpt || '');

let state = { unread: 0, items: [] };
const buttons = new Set();

function paint() {
  for (const b of buttons) {
    const badge = b.querySelector('.bell-badge');
    badge.textContent = state.unread > 99 ? '99+' : String(state.unread);
    badge.classList.toggle('hidden', !state.unread);
    const label = state.unread === 1 ? T('1 ungelesene Benachrichtigung') : state.unread ? T`${state.unread} ungelesene Benachrichtigungen` : T('Benachrichtigungen');
    // Im Board zeigt der eigene Tooltip den Text, auf der Startseite der Browser
    if (b.dataset.tip) b.dataset.tip = label;
    else b.title = label;
    b.setAttribute('aria-label', label);
  }
}

export async function refresh() {
  try {
    state = await api('/api/notifications', { quiet: true });
    paint();
    return true;
  } catch {
    return false; // z. B. abgemeldet
  }
}

// Das geöffnete Board gilt als gesehen: Der Server hat die Meldung darüber schon als gelesen vermerkt
export const boardSeen = (boardId) => state.items.some((n) => !n.read && n.kind === 'board_changes' && n.boardId === boardId) && refresh();

export async function markRead(body) {
  try {
    state = await api('/api/notifications/read', { method: 'POST', body });
    paint();
  } catch {
    /* ohne Bedeutung für die Bedienung */
  }
}

// Live-Benachrichtigung (im Board per Echtzeit-Kanal)
export function push(item, { onOpen } = {}) {
  state = { unread: state.unread + 1, items: [item, ...state.items].slice(0, 50) };
  paint();
  toast(T`🔔 ${actorOf(item)} ${says(item)}: „${String(excerptOf(item) || item.boardName || '').slice(0, 80)}“`, 6000, onOpen ? { label: T('Öffnen'), onClick: () => onOpen(item) } : undefined);
}

// open(item): Navigation zum Kommentar (im Board ggf. ohne Neuladen)
export function bellButton({ open } = {}) {
  const b = h('button', { class: 'icon-btn bell', title: T('Benachrichtigungen'), 'aria-label': T('Benachrichtigungen') },
    h('span', { html: ICONS.bell }), h('span', { class: 'bell-badge hidden' }, '0'));
  buttons.add(b);
  b.onclick = async () => {
    const fresh = await refresh();
    const list = h('div', { class: 'notif-list' });
    if (!fresh) list.append(h('p', { class: 'muted pad' }, T('Die Benachrichtigungen ließen sich gerade nicht abrufen. Bitte versuche es gleich noch einmal.')));
    else if (!state.items.length) list.append(h('p', { class: 'muted pad' }, T('Keine Benachrichtigungen. Hier erscheint, wenn jemand ein Board mit dir teilt, dich in einem Kommentar oder im Board-Chat @erwähnt, dir antwortet, dir einen Kommentar zuweist, in einem Thread schreibt, dem du folgst, dich um eine Prüfung bittet, über deine Prüfung entscheidet oder in ein Team einlädt, und wenn sich ein abonniertes Board ändert oder deine unbenutzten Boards aufgeräumt werden.')));
    for (const n of state.items) {
      list.append(h('button', { class: 'notif-item' + (n.read ? '' : ' unread'), onclick: () => {
        closePop();
        markRead({ ids: [n.id] });
        (open || defaultOpen)(n);
      } },
      CLEANUP[n.kind] ? h('span', { class: 'avatar xs', html: ICONS.archive }) : h('span', { class: 'avatar xs' }, initials(n.actor || '?')),
      h('span', { class: 'notif-main' },
        h('span', {}, h('b', {}, actorOf(n)), ' ', says(n)),
        excerptOf(n) ? h('span', { class: 'notif-excerpt' }, excerptOf(n)) : null,
        h('span', { class: 'muted small' }, [CLEANUP[n.kind] ? '' : n.workspace ? T`Arbeitsbereich „${n.workspace.name}“` : n.teamId ? T('Team') : n.boardName || T('Board'), relTime(n.createdAt)].filter(Boolean).join(' · ')))));
    }
    const pop = popover(b, h('div', { class: 'notif-pop', role: 'group', 'aria-label': T('Benachrichtigungen'), tabindex: '-1' },
      h('div', { class: 'notif-head' }, h('b', {}, T('Benachrichtigungen')), h('span', { class: 'spacer' }),
        state.unread ? h('button', { class: 'btn small', onclick: async () => { await markRead({ all: true }); closePop(); } }, T('Alle als gelesen markieren')) : null),
      list,
      h('div', { class: 'muted small pad' }, T('E-Mail-Benachrichtigungen lassen sich im Profil abschalten.'))), { placement: 'bottom' });
    (pop.querySelector('.notif-item') || pop.querySelector('.notif-pop')).focus({ preventScroll: true });
  };
  paint();
  return b;
}

// Ansicht der Startseite, auch wenn die Adresse schon dort steht
function goHome(hash) {
  if (location.pathname === '/' && location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.href = '/' + hash;
}

// Team-Einladungen werden auf der Startseite angenommen oder abgelehnt
export const openTeamInvite = () => goHome('#einladungen');

// Zum Arbeitsbereich, oder zum Teilen-Dialog eines eigenen Boards darin, wenn die Person dort nicht Mitglied ist
export function openWorkspaceNotice({ workspace: w }) {
  if (w.member) location.href = '/#arbeitsbereich-' + encodeURIComponent(w.id);
  else if (w.boardId) location.href = `/board/${encodeURIComponent(w.boardId)}#share`;
}

// Die Liste zum Behalten, danach Archiv oder Papierkorb. Liefert, ob die Meldung dazu gehört.
export function openCleanup(n) {
  if (!CLEANUP[n.kind]) return false;
  // Mitbesitzer sehen das Board im Papierkorb nicht
  if (n.kind === 'board_tidied' && n.tidied === 'trash' && !n.own) toast(T('Nur der Besitzer kann sie aus dem Papierkorb zurückholen. Bitte wende dich an ihn, wenn ihr sie noch braucht.'), 9000);
  else goHome(n.kind === 'board_unused' ? '#unbenutzt' : n.tidied === 'trash' ? '#papierkorb' : '#archiv');
  return true;
}

function defaultOpen(n) {
  if (openCleanup(n)) return;
  if (n.teamId) return openTeamInvite();
  if (n.workspace) return openWorkspaceNotice(n);
  // Zugriffsanfragen entscheidet der Besitzer im Teilen-Dialog
  if (n.kind === 'access_request' && n.boardId) return (location.href = `/board/${encodeURIComponent(n.boardId)}#share`);
  if (n.kind === 'board_news' && n.boardId) return (location.href = `/board/${encodeURIComponent(n.boardId)}#news`);
  const target = n.kind?.startsWith('review') ? 'review' : n.kind?.startsWith('chat_') ? 'chat' : 'el';
  if (n.boardId) location.href = `/board/${encodeURIComponent(n.boardId)}${n.elementId ? `#${target}=${encodeURIComponent(n.elementId)}` : ''}`;
}
