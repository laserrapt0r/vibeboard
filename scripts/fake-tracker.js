'use strict';
// Nachgebauter Ticketdienst für Tests (Jira-Schnittstelle, Fassung 2). Wie das Vorbild setzt er bei jeder Änderung die Änderungszeit neu.
// tickets: Schlüssel → { summary, description, status, labels, updated … }. hooks.before/after(art, schlüssel, tickets): laufen vor bzw. nach einer
// Anfrage; liefert before eine Zahl, antwortet der Dienst mit diesem Fehler. before erhält zuletzt auch den Körper der Anfrage.
// hooks.store(felder): So legt der Dienst ab, was er bekommt. Neue Tickets erhalten seine Vorgaben (hooks.defaults).
// hooks.stale(): Die Suche zeigt Tickets noch im Stand vor ihrer letzten Änderung. hooks.dates: Zeitpunkte wie beim Vorbild (iso) statt bloßer Nummern.
// azure(item, hooks): dasselbe für ein einzelnes Ticket mit der Schnittstelle von Azure DevOps.
const store = (hooks, fields) => (hooks.store ? hooks.store(fields) : fields);
const iso = (n) => new Date(Date.UTC(2031, 0, 1) + Number(n) * 1000).toISOString();
module.exports = function fakeTracker(tickets, hooks = {}) {
  const calls = [], before = {};
  let clock = 100;
  const issue = (key, from = tickets) => {
    const { status = 'Offen', updated = '1', priority, assignee, ...rest } = from[key];
    return { key, fields: { summary: '', description: '', labels: [], ...rest, updated: hooks.dates ? iso(updated) : String(updated), status: { name: status }, priority: priority && { name: priority }, assignee: assignee && { displayName: assignee } } };
  };
  const touch = (key, o) => (before[key] = { ...tickets[key] }) && Object.assign(tickets[key], o, { updated: ++clock });
  const json = (status, data) => ({ status, ok: status < 300, json: async () => data, text: async () => '' });
  const fetch = async (url, o = {}) => {
    const method = o.method || 'GET', path = new URL(url).pathname.split('/');
    const at = path.indexOf('issue'), key = at < 0 ? null : decodeURIComponent(path[at + 1] || ''), moves = path.at(-1) === 'transitions';
    const kind = !key ? (at < 0 ? 'list' : 'create') : moves ? (method === 'POST' ? 'move' : 'moves') : method === 'PUT' ? 'put' : 'get';
    calls.push(key ? `${kind} ${key}` : kind);
    const body = o.body ? JSON.parse(o.body) : null;
    const refused = await hooks.before?.(kind, key, touch, body);
    if (refused) return json(refused, {});
    let out;
    if (kind === 'list') {
      const old = hooks.stale?.();
      out = json(200, { total: Object.keys(tickets).length, issues: Object.keys(tickets).map((k) => issue(k, old && before[k] ? before : tickets)) });
    }
    else if (kind === 'create') {
      const id = `T-${Object.keys(tickets).length + 1}`, { project: _p, issuetype: _t, ...fields } = body.fields;
      tickets[id] = { ...hooks.defaults, ...store(hooks, fields), updated: ++clock };
      out = json(201, { key: id });
    } else if (!tickets[key]) out = json(404, {});
    else if (kind === 'get') out = json(200, issue(key));
    else if (kind === 'put') out = (touch(key, plain(store(hooks, body.fields))), { status: 204, ok: true });
    else if (kind === 'moves') out = json(200, { transitions: (hooks.moves || []).map((name, i) => ({ id: String(i), to: { name } })) });
    else out = (touch(key, { status: hooks.moves[Number(body.transition.id)] }), { status: 204, ok: true });
    return (await hooks.after?.(kind, key, touch)) || out;
  };
  return { fetch, calls, touch };
};
// Die Priorität kommt als { name } und liegt im Nachbau als Text
function plain(fields) {
  return fields.priority ? { ...fields, priority: fields.priority.name } : fields;
}

const AZURE = { title: 'System.Title', description: 'System.Description', status: 'System.State', tags: 'System.Tags', priority: 'Microsoft.VSTS.Common.Priority', due: 'Microsoft.VSTS.Scheduling.DueDate' };
module.exports.iso = iso;
module.exports.azure = function azure(item, hooks = {}) {
  const calls = [], json = (status, data) => ({ status, ok: status < 300, json: async () => data, text: async () => '' });
  Object.assign(item, { rev: item.rev || 1 });
  const touch = (o) => Object.assign(item, o, { rev: item.rev + 1 });
  const work = () => ({ id: 7, rev: item.rev, fields: { ...Object.fromEntries(Object.entries(AZURE).filter(([k]) => item[k]).map(([k, f]) => [f, item[k]])), 'System.ChangedDate': hooks.dates ? iso(item.rev) : String(item.rev) } });
  const fetch = async (url, o = {}) => {
    const kind = /wiql/.test(url) ? 'query' : /workitems\?/.test(url) ? 'list' : o.method === 'PATCH' ? 'patch' : 'get';
    calls.push(kind);
    const ops = kind === 'patch' ? JSON.parse(o.body) : [], set = {};
    for (const x of ops) for (const [k, f] of Object.entries(AZURE)) if (x.path === `/fields/${f}`) set[k] = x.value;
    const refused = await hooks.before?.(kind, 7, touch, set);
    if (refused) return json(refused, {});
    let out;
    if (kind === 'query') out = json(200, { workItems: [{ id: 7 }] });
    else if (kind === 'list') out = json(200, { value: [work()] });
    else if (kind === 'get') out = json(200, work());
    else if (ops.some((x) => x.op === 'test' && x.value !== item.rev)) out = json(412, {});
    else {
      touch(store(hooks, set));
      out = json(200, work());
    }
    return (await hooks.after?.(kind, 7, touch)) || out;
  };
  return { fetch, calls, touch };
};
