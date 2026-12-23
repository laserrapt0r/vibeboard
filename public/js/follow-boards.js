// Folgen über den Boardwechsel hinweg. Der Server nennt das nächste Board nur, wenn man es öffnen darf und schon kennt (lib/follow-next.js).
import { T } from './i18n.js';
import { api, toast } from './util.js';
import { app } from './core.js';

const ASK_AFTER = [1200, 2500, 5000, 10000, 20000]; // Das nächste Board braucht einen Augenblick zum Laden
const ARRIVE_MS = 30000;
let run = 0;

// follow(clientId) kommt aus collab.js, busy(): Etwas Angefangenes ginge beim Wechsel verloren
export function initFollowBoards({ follow, busy }) {
  const here = (uid) => [...app.peers.values()].find((p) => String(p.userId) === uid);

  app.on('followedLeft', async ({ userId, name }) => {
    const mine = ++run, uid = String(userId);
    // Ein zweites Fenster derselben Person, oder sie lädt nur neu
    const back = () => {
      const p = here(uid);
      if (p) follow(p.clientId);
      return !!p;
    };
    if (back() || app.guest) return;
    for (const ms of ASK_AFTER) {
      await new Promise((r) => setTimeout(r, ms));
      if (mine !== run || app.following || app.sync.incognito || back()) return;
      let board = null;
      try {
        ({ board } = await api(`/api/boards/${app.boardId}/follow-next?user=${encodeURIComponent(uid)}`, { quiet: true }));
      } catch {
        return;
      }
      if (mine !== run || app.following) return;
      if (!board) continue;
      const go = async () => {
        await app.sync.flush();
        location.href = `/board/${encodeURIComponent(board)}#follow=${encodeURIComponent(uid)}`;
      };
      if (busy()) return toast(T`${name} ist auf ein anderes Board gewechselt.`, 15000, { label: T('Folgen'), onClick: go });
      toast(T`${name} ist auf ein anderes Board gewechselt, du folgst dorthin.`, 4000);
      return go();
    }
  });

  // Angekommen: folgen, sobald die Person zu sehen ist
  const arrive = () => {
    const m = /^#follow=(\d{1,18})$/.exec(location.hash);
    if (!m) return;
    history.replaceState(null, '', location.pathname + location.search);
    const mine = ++run, from = Date.now() + 450, until = Date.now() + ARRIVE_MS;
    const look = () => {
      const p = here(m[1]);
      if (Date.now() < from || (mine === run && !app.following && !p && Date.now() < until)) return;
      app.off('peers', look);
      if (mine === run && !app.following && p) follow(p.clientId);
    };
    app.on('peers', look);
    // Nach der ersten eigenen Ansicht des Boards (Startansicht, alles zeigen), sonst beendete sie das Folgen gleich wieder
    setTimeout(look, 500);
  };
  app.on('loaded', arrive);
}
