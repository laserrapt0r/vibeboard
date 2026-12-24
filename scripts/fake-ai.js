'use strict';
// Nachgebauter KI-Dienst für die Tests, mit beiden Schnittstellen. Merkt sich, was ankommt (seen), und lässt sich über answer(anfrage, res) stören:
// Liefert answer einen Text, steht er in der Antwort; true heißt, dass answer selbst geantwortet hat.
const http = require('http');

/** Boardinhalt aus der Anfrage: das JSON zwischen den beiden Marken */
const dataOf = (user) => JSON.parse(/\n(DATA-[0-9a-f]{24})\n([^\n]*)\n\1$/.exec(user)[2]);

// Brauchbare Antworten je Aufgabe, erkannt an der verlangten Form
function usual({ system, data }) {
  if (system.includes('{"themes"')) return { themes: [{ title: 'Zusammengefasst', points: [`${data.length} Texte`] }], steps: ['Termin machen'] };
  if (system.includes('"positive"')) return { groups: [{ title: 'positive', notes: [1] }, { title: 'negative', notes: data.slice(1).map((d) => d.n) }] };
  if (system.includes('{"groups"')) return { groups: [{ title: 'Erste Gruppe', notes: data.slice(0, -1).map((d) => d.n) }] }; // Die letzte Notiz fehlt absichtlich
  if (system.includes('{"texts"')) return { texts: data.map((d) => ({ n: d.n, text: `EN ${d.text}` })) };
  if (system.includes('{"nodes"')) return { nodes: [{ depth: 0, text: 'Mitte' }, { depth: 1, text: 'Links' }, { depth: 1, text: 'Rechts' }] };
  if (system.includes('{"code"')) return { code: data.current ? `${data.current}\n  B --> C[Neu]` : 'flowchart TD\n  A[Start] --> B[Ende]' };
  return { ok: true };
}

/** name: Host in der Adresse, für einen eigenen Serverprozess ki.test (scripts/local-cloud.js). key: verlangter Schlüssel */
async function fakeAi({ name = '127.0.0.1', key = '' } = {}) {
  const seen = [], ai = { seen, answer: null, key };
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const send = (status, data) => {
      const b = Buffer.from(typeof data === 'string' ? data : JSON.stringify(data));
      res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': b.length });
      res.end(b);
    };
    const kind = req.url.endsWith('/chat/completions') ? 'openai' : req.url.endsWith('/v1/messages') ? 'anthropic' : null;
    if (!kind || req.method !== 'POST') return send(404, {});
    const raw = Buffer.concat(chunks).toString(), body = JSON.parse(raw);
    const system = kind === 'openai' ? body.messages[0].content : body.system, user = body.messages.at(-1).content;
    const asked = { kind, url: req.url, headers: req.headers, raw, body, system, user, data: dataOf(user) };
    seen.push(asked);
    if (ai.key && (kind === 'openai' ? req.headers.authorization !== `Bearer ${ai.key}` : req.headers['x-api-key'] !== ai.key)) return send(401, { error: { message: `Falscher Schlüssel. ${raw}` } });
    const own = ai.answer ? await ai.answer(asked, res) : undefined;
    if (own === true) return undefined;
    const text = typeof own === 'string' ? own : JSON.stringify(own ?? usual(asked));
    return send(200, kind === 'openai' ? { choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: text } }] } : { type: 'message', role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text }] });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  ai.host = `${name}:${server.address().port}`;
  ai.url = `http://${ai.host}`;
  ai.close = () => new Promise((r) => {
    server.close(r);
    server.closeAllConnections();
  });
  return ai;
}

module.exports = { fakeAi };
