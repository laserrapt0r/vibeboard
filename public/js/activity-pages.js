// Seiten des Aktivitätsverlaufs, neueste zuerst und ohne Lücken. Hier wird nur gerechnet, geholt wird über fetchPage(before, limit) → Einträge.
export const FIRST = 60;
const MORE = 200; // mehr liefert der Server je Abruf nicht
const MOST = 2000, KEEP_MS = 90 * 86400000; // so viele Einträge hält der Server je Board und so lange (lib/activity.js)

/** lastVisit(): Zeitpunkt des letzten Besuchs oder nichts. Bis dorthin lädt refresh() von selbst nach. */
export function activityPages(fetchPage, lastVisit = () => 0) {
  let items = [], complete = false;
  const after = () => !!lastVisit() && items.length > 0 && items.at(-1).at > lastVisit();
  // Fehlt etwas seit dem letzten Besuch? Auch wenn alles geladen ist: Der Server kann Älteres schon gekürzt haben.
  const partial = () => after() && (!complete || items.length >= MOST || lastVisit() < Date.now() - KEEP_MS);

  async function older(limit = FIRST) {
    const last = items.at(-1);
    if (!last || complete) return;
    const got = await fetchPage(`${last.at}:${last.id}`, limit);
    items = [...items, ...got];
    complete = got.length < limit;
  }

  async function refresh() {
    const got = await fetchPage('', FIRST), last = got.at(-1);
    const fresh = new Set(got.map((i) => i.id)), known = new Map(items.map((i) => [i.id, i.at]));
    if (got.length < FIRST) {
      items = got;
      complete = true;
    } else if (got.some((i) => known.get(i.id) === i.at)) {
      // Ein unveränderter Eintrag auf beiden Seiten: Dazwischen fehlt nichts, Nachgeladenes bleibt
      items = [...got, ...items.filter((i) => !fresh.has(i.id) && (i.at < last.at || (i.at === last.at && Number(i.id) < Number(last.id))))];
    } else {
      items = got;
      complete = false;
    }
    while (after() && !complete && items.length < MOST) await older(MORE);
  }

  return { refresh, older, partial, get items() { return items; }, get complete() { return complete; } };
}
