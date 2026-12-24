'use strict';
// Abrufe an den Anbieter der KI-Funktionen. Zwei Schnittstellen: die verbreitete, OpenAI-kompatible Chat-Schnittstelle (auch für selbst betriebene
// Modelle) und die Messages API von Anthropic. Was gesendet werden darf, entscheidet lib/ai.js; hier geht es nur um den Weg.
//   – Anbieter, Adresse, Modell und Schlüssel trägt allein die Administration ein, vorbelegt ist nichts.
//   – Verbindungen gehen genau an die geprüfte IP-Adresse (lib/net-guard.js). Private Netze nur, wenn die Administration die Adresse so eingetragen
//     hat; dieser Rechner selbst (Loopback) und die Metadaten von Cloud-Anbietern bleiben auch dann gesperrt.
//   – Weiterleitungen folgt der Abruf nie: Schlüssel und Inhalte gingen sonst woandershin.
//   – Antworten sind in Größe und Zeit begrenzt. Fehlertexte des Anbieters werden weder angezeigt noch protokolliert: Sie können Inhalte wiederholen.
const http = require('http');
const https = require('https');
const guard = require('./net-guard');
const credentials = require('./credentials');

const KINDS = ['openai', 'anthropic'];
const MAX_ANSWER = 1024 * 1024; // Bytes
const MAX_TOKENS = 16000;
const VERSION = '2026-10-21'; // anthropic-version

// 424 statt 5xx: Bei 5xx zeigt die Oberfläche nur „Interner Serverfehler“ (server.js), und vorgeschaltete Proxys ersetzen solche Antworten gern
const fail = (message, code) => Object.assign(new Error(message), { status: 424, code });
const unreachable = () => fail('Der KI-Dienst ist gerade nicht erreichbar. Bitte versuche es später noch einmal.', 'ai_unreachable');
const odd = () => fail('Der KI-Dienst antwortet unerwartet. Bitte versuche es noch einmal.', 'ai_answer');

/* ---------------- Einstellungen ---------------- */

function cleanBase(raw, kind, internal) {
  let u;
  try {
    u = new URL(String(raw || '').slice(0, 2000).trim());
  } catch {
    throw new Error('Bitte gib eine gültige Adresse des KI-Dienstes an.');
  }
  if (!['https:', 'http:'].includes(u.protocol) || !u.hostname || u.username || u.password || u.search || u.hash || u.href.length > 1000) throw new Error('Bitte gib eine gültige Adresse des KI-Dienstes an.');
  if (u.protocol === 'http:' && !internal) throw new Error('Ohne Verschlüsselung (http) sind nur KI-Dienste im internen Netz erlaubt.');
  let path = u.pathname;
  while (path.endsWith('/')) path = path.slice(0, -1);
  // Auch die vollständige Adresse der Schnittstelle ist recht
  for (const end of kind === 'anthropic' ? ['/v1/messages', '/v1'] : ['/chat/completions']) if (path.endsWith(end)) path = path.slice(0, -end.length);
  return u.origin + path;
}

const LIMITS = { timeoutSeconds: [10, 300], hourPerson: [1, 1000], hourTotal: [1, 100000], parallel: [1, 50], dayPerson: [1000, 100000000], dayTotal: [1000, 1000000000] };

/** Prüft den Bereich „ai“ der Einstellungen und bringt ihn in Form (lib/settings.js) */
function cleanConfig(next, cur) {
  if (next.kind && !KINDS.includes(next.kind)) throw new Error('Unbekannte Schnittstelle für die KI-Funktionen.');
  if (next.baseUrl) next.baseUrl = cleanBase(next.baseUrl, next.kind, next.internal);
  if (next.model && !/^[\x21-\x7e]{1,200}$/.test(next.model)) throw new Error('Der Name des Modells hat eine ungültige Form.');
  next.aiKey = next.aiKey.trim();
  if (next.aiKey && !/^[\x21-\x7e]{1,1000}$/.test(next.aiKey)) throw new Error('Der API-Schlüssel hat eine ungültige Form.');
  for (const [k, [min, max]] of Object.entries(LIMITS)) next[k] = Number.isFinite(next[k]) ? Math.max(min, Math.min(max, Math.round(next[k]))) : cur[k];
  if (next.enabled && (!next.kind || !next.baseUrl || !next.model)) throw new Error('Für die KI-Funktionen sind Schnittstelle, Adresse und Modell nötig.');
}

/* ---------------- Abruf ---------------- */

// Netzzugriff, austauschbar für Tests
const NET = { resolve: (host, internal) => (internal ? guard.resolveListed(host) : guard.resolvePublic(host)) };

const until = (signal, promise) => new Promise((resolve, reject) => {
  const stop = () => reject(unreachable());
  promise.catch(() => {});
  if (signal.aborted) return stop();
  signal.addEventListener('abort', stop, { once: true });
  return promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
});

// Eine Anfrage an die eingetragene Adresse, liefert den Inhalt der Antwort
async function post(cfg, path, headers, data, signal) {
  const base = new URL(cfg.baseUrl), body = Buffer.from(JSON.stringify(data));
  const target = await until(signal, NET.resolve(base.hostname, cfg.internal)).catch(() => {
    throw unreachable();
  });
  return until(signal, new Promise((resolve, reject) => {
    const req = (base.protocol === 'https:' ? https : http).request({
      protocol: base.protocol, hostname: base.hostname.replace(/^\[|\]$/g, ''), port: base.port || undefined, path: (base.pathname === '/' ? '' : base.pathname) + path, method: 'POST', agent: false, signal,
      headers: { 'User-Agent': 'vibeboard', Accept: 'application/json', 'Accept-Encoding': 'identity', 'Content-Type': 'application/json', 'Content-Length': body.length, ...headers },
      lookup: guard.pinned(target),
    }, (res) => {
      const quit = (e) => {
        reject(e);
        req.destroy();
      };
      res.on('error', () => reject(unreachable()));
      const status = res.statusCode, coded = res.headers['content-encoding'];
      if (status >= 300 && status < 400) return quit(fail('Der KI-Dienst leitet auf eine andere Adresse weiter. Die Administration muss seine endgültige Adresse eintragen.', 'ai_redirect'));
      if (status !== 200) return quit(Object.assign(fail(REFUSED[status] || 'Der KI-Dienst hat die Anfrage abgelehnt. Bitte wende dich an die Administration.', 'ai_refused'), { answered: status }));
      if ((coded && coded !== 'identity') || Number(res.headers['content-length']) > MAX_ANSWER) return quit(odd());
      const chunks = [];
      let n = 0;
      res.on('data', (d) => {
        if ((n += d.length) > MAX_ANSWER) return quit(odd());
        chunks.push(d);
        return undefined;
      });
      res.on('end', () => (res.complete ? resolve(Buffer.concat(chunks)) : reject(unreachable())));
      return undefined;
    });
    req.on('error', () => reject(unreachable()));
    req.end(body);
  }));
}
const BUSY = 'Der KI-Dienst ist gerade überlastet oder sein Kontingent ist aufgebraucht. Bitte versuche es später noch einmal.';
const DOWN = 'Der KI-Dienst meldet eine Störung. Bitte versuche es später noch einmal.';
const DENIED = 'Der KI-Dienst hat die Zugangsdaten abgelehnt. Bitte wende dich an die Administration.';
const REFUSED = { 401: DENIED, 403: DENIED, 413: 'Das ist zu viel Inhalt für den KI-Dienst. Wähle weniger aus.', 429: BUSY, 529: BUSY, 500: DOWN, 502: DOWN, 503: BUSY, 504: DOWN };

const CUT = () => fail('Die Antwort des KI-Dienstes wurde zu lang und ist unvollständig. Wähle weniger aus.', 'ai_answer');
const DECLINED = () => fail('Der KI-Dienst hat die Bearbeitung dieser Inhalte abgelehnt.', 'ai_declined');

const KIND = {
  openai: {
    path: '/chat/completions',
    headers: (key) => (key ? { Authorization: `Bearer ${key}` } : {}),
    // Ohne Grenze für die Länge: Ihr Name unterscheidet sich je nach Dienst und Modell. Es gelten MAX_ANSWER und die Frist.
    data: (cfg, system, user) => ({ model: cfg.model, stream: false, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    text(a) {
      const c = Array.isArray(a?.choices) ? a.choices[0] : null;
      if (c?.finish_reason === 'length') throw CUT();
      if (c?.finish_reason === 'content_filter' || (typeof c?.message?.refusal === 'string' && c.message.refusal)) throw DECLINED();
      return c?.message?.content;
    },
  },
  anthropic: {
    path: '/v1/messages',
    headers: (key) => ({ 'x-api-key': key, 'anthropic-version': VERSION }),
    data: (cfg, system, user) => ({ model: cfg.model, max_tokens: MAX_TOKENS, system, messages: [{ role: 'user', content: user }] }),
    text(a) {
      if (a?.stop_reason === 'refusal') throw DECLINED();
      if (a?.stop_reason === 'max_tokens' || a?.stop_reason === 'model_context_window_exceeded') throw CUT();
      if (a?.stop_reason !== 'end_turn' || !Array.isArray(a.content)) throw odd();
      return a.content.filter((b) => b?.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('');
    },
  },
};

/** Eine Anfrage ohne Verlauf und ohne Werkzeuge. Liefert den Text der Antwort, ungeprüft. signal: Abbruch durch die Person */
async function ask(cfg, { system, user, signal }) {
  credentials.assertReadable(cfg, 'aiKey');
  const kind = KIND[cfg.kind], late = AbortSignal.timeout(cfg.timeoutSeconds * 1000);
  const body = await post(cfg, kind.path, kind.headers(cfg.aiKey), kind.data(cfg, system, user), AbortSignal.any([late, ...(signal ? [signal] : [])])).catch((e) => {
    throw late.aborted ? fail('Der KI-Dienst hat nicht rechtzeitig geantwortet. Bitte versuche es noch einmal oder wähle weniger aus.', 'ai_late') : e;
  });
  let answer;
  try {
    answer = JSON.parse(body.toString('utf8'));
  } catch {
    throw odd();
  }
  const text = kind.text(answer);
  if (typeof text !== 'string' || !text.trim()) throw odd();
  return text;
}

module.exports = { KINDS, NET, cleanBase, cleanConfig, ask, odd };
