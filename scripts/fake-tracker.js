'use strict';
// Nachgebauter Ticketdienst für Tests (Jira-Schnittstelle, Fassung 2). Wie das Vorbild setzt er bei jeder Änderung die Änderungszeit neu.
// tickets: Schlüssel → { summary, description, status, labels, updated … }. hooks.before/after(art, schlüssel, tickets): laufen vor bzw. nach einer
// Anfrage; liefert before eine Zahl, antwortet der Dienst mit diesem Fehler.
module.exports = function fakeTracker(tickets, hooks = {}) {
  const calls = [];
  let clock = 100;
  const issue = (key) => {
    const { status = 'Offen', updated = '1', priority, assignee, ...rest } = tickets[key];
    return { key, fields: { summary: '', description: '', labels: [], ...rest, updated: String(updated), status: { name: status }, priority: priority && { name: priority }, assignee: assignee && { displayName: assignee } } };
  };
  const touch = (key, o) => Object.assign(tickets[key], o, { updated: ++clock });
  const json = (status, data) => ({ status, ok: status < 300, json: async () => data, text: async () => '' });
  const fetch = async (url, o = {}) => {
    const method = o.method || 'GET', path = new URL(url).pathname.split('/');
    const at = path.indexOf('issue'), key = at < 0 ? null : decodeURIComponent(path[at + 1] || ''), moves = path.at(-1) === 'transitions';
    const kind = !key ? 'list' : moves ? (method === 'POST' ? 'move' : 'moves') : method === 'PUT' ? 'put' : 'get';
    calls.push(key ? `${kind} ${key}` : kind);
    const refused = await hooks.before?.(kind, key, touch);
    if (refused) return json(refused, {});
    const body = o.body ? JSON.parse(o.body) : null;
    let out;
    if (kind === 'list') out = json(200, { total: Object.keys(tickets).length, issues: Object.keys(tickets).map(issue) });
    else if (!tickets[key]) out = json(404, {});
    else if (kind === 'get') out = json(200, issue(key));
    else if (kind === 'put') out = (touch(key, body.fields), { status: 204, ok: true });
    else if (kind === 'moves') out = json(200, { transitions: (hooks.moves || []).map((name, i) => ({ id: String(i), to: { name } })) });
    else out = (touch(key, { status: hooks.moves[Number(body.transition.id)] }), { status: 204, ok: true });
    return (await hooks.after?.(kind, key, touch)) || out;
  };
  return { fetch, calls, touch };
};
