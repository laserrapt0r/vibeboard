'use strict';
// Sicherheitsprotokoll lesen: Suche mit Zeitraum und mehreren Ereignissen, auch als CSV-Datei
const db = require('./db');
const audit = require('./audit');
const { HttpError, recheck } = require('./http');
const { drained, AGAIN_MS } = require('./send-stored');
const { tr } = require('./i18n');

const MAX_EVENTS = 200;
const MAX_ROWS = 100000; // je Datei
const PAGE = 1000;

function moment(url, key) {
  const v = url.searchParams.get(key);
  if (!v) return null;
  const t = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,3})?)?Z$/.test(v) ? Date.parse(v) : NaN;
  if (Number.isNaN(t)) throw new HttpError(400, 'Ungültiger Zeitraum.');
  return new Date(t).toISOString();
}

// event darf mehrfach vorkommen. from gehört dazu, to nicht mehr.
function parse(url) {
  const events = [...new Set(url.searchParams.getAll('event').filter(Boolean))];
  if (events.length > MAX_EVENTS || events.some((e) => !/^\w{1,60}$/.test(e))) throw new HttpError(400, 'Ungültige Auswahl der Ereignisse.');
  const from = moment(url, 'from'), to = moment(url, 'to');
  if (from && to && from >= to) throw new HttpError(400, 'Der Zeitraum endet vor seinem Beginn.');
  return { events, from, to, q: String(url.searchParams.get('q') || '').trim().slice(0, 100) };
}

const WHERE = `($1::bigint IS NULL OR a.id < $1)
  AND ($2::text[] IS NULL OR a.event = ANY($2))
  AND ($3 = '' OR a.id IN (
        SELECT x.id FROM audit_log x WHERE x.user_id IN (SELECT id FROM users WHERE display_name ILIKE '%' || $3 || '%' OR email ILIKE '%' || $3 || '%')
        UNION SELECT x.id FROM audit_log x WHERE x.actor_id IN (SELECT id FROM users WHERE display_name ILIKE '%' || $3 || '%')
        UNION SELECT x.id FROM audit_log x WHERE x.ip ILIKE $3 || '%'))
  AND ($4::timestamptz IS NULL OR a.at >= $4) AND ($5::timestamptz IS NULL OR a.at < $5)`;
const args = (f, before) => [before, f.events.length ? f.events : null, f.q.replace(/[%_\\]/g, '\\$&'), f.from, f.to];

/** Neueste zuerst. before: nur Einträge vor dieser Kennung */
const find = async (f, { before = null, limit }) => (await db.query(
  `SELECT a.id, a.at, a.event, a.ip, a.user_agent, a.details,
          COALESCE(u.display_name, u.username) AS user_name, COALESCE(ac.display_name, ac.username) AS actor_name, u.email AS user_email
     FROM audit_log a
     LEFT JOIN users u ON u.id = a.user_id
     LEFT JOIN users ac ON ac.id = a.actor_id
    WHERE ${WHERE} ORDER BY a.id DESC LIMIT $6`, [...args(f, before), limit])).rows;

// Wie csvCell in public/js/csv.js: Namen und Browserangaben stammen von außen und dürfen in einer Tabellenkalkulation nie als Formel gelten
function cell(value) {
  let s = String(value ?? '').replace(/\0/g, '');
  if (/^[\s'"]*[=+\-@]/.test(s) || /^[\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}
const line = (cells) => cells.map(cell).join(';') + '\r\n';
const HEAD = ['Zeit (UTC)', 'Ereignis', 'Kennung', 'Benutzer', 'E-Mail', 'Durch', 'IP-Adresse', 'Browser', 'Details'];
const details = (d) => (d ? Object.entries(d).filter(([k]) => k !== 'login').map(([k, v]) => `${k}: ${v && typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · ') : '');

async function sendCsv(req, res, admin, f) {
  const { n } = await db.one(`SELECT count(*)::int AS n FROM (SELECT 1 FROM audit_log a WHERE ${WHERE} LIMIT $6) x`, [...args(f, null), MAX_ROWS + 1]);
  if (n > MAX_ROWS) throw new HttpError(413, `Das sind mehr als ${MAX_ROWS} Einträge. Bitte grenze den Zeitraum oder die Ereignisse ein.`, 'too_many');
  // Zuerst lesen: Der Eintrag über diesen Abruf steht nicht selbst in der Datei
  let rows = await find(f, { limit: PAGE });
  await audit.write(req, 'audit_exported', { actorId: admin.id, details: { entries: n, ...(f.from ? { from: f.from } : {}), ...(f.to ? { to: f.to } : {}), ...(f.events.length ? { events: f.events } : {}), ...(f.q ? { search: f.q } : {}) } });
  res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="audit-${new Date().toISOString().slice(0, 10)}.csv"`, 'Cache-Control': 'no-store' });
  let checked = Date.now(), text = '\ufeff' + line(HEAD.map((x) => tr(x)));
  try {
    while (true) {
      for (const e of rows) {
        text += line([new Date(e.at).toISOString(), tr(audit.LABELS[e.event] || e.event), e.event, e.user_name || e.details?.login, e.user_email, e.actor_name, e.ip, e.user_agent, details(e.details)]);
      }
      if (res.destroyed) return;
      if (!res.write(text) && !(await drained(res))) return void res.destroy();
      if (rows.length < PAGE) break;
      if (Date.now() - checked >= AGAIN_MS) { // Endet das Recht der Administration, endet auch der Abruf
        await recheck(req);
        checked = Date.now();
      }
      text = '';
      rows = await find(f, { before: rows.at(-1).id, limit: PAGE });
    }
    res.end();
  } catch {
    res.destroy(); // Unvollständig: Der Browser soll den Abruf als gescheitert melden
  }
}

module.exports = { parse, find, sendCsv, cell, MAX_ROWS };
