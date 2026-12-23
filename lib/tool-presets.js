'use strict';
// Persönliche Voreinstellungen der Werkzeuge Stift, Marker, Notiz, Form und Text. Nur bekannte Angaben mit geprüften Werten:
// Der Browser übernimmt sie ungefragt in neue Elemente. Gegenstück im Browser: public/js/tool-presets.js.
const db = require('./db');
const { HttpError } = require('./http');
const { plainText } = require('./plain-text');
const { FONTS } = require('./sanitize');

const MAX_PRESETS = 40; // je Person über alle Werkzeuge

const color = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined);
const fill = (v) => (v === 'transparent' ? v : color(v));
const number = (min, max) => (v) => (typeof v === 'number' && v >= min && v <= max ? Math.round(v * 10) / 10 : undefined);
const oneOf = (...list) => (v) => (list.includes(v) ? v : undefined);
const size = (v) => (v === 'auto' ? v : number(6, 128)(v));
const flag = oneOf(true, false);

const FIELDS = {
  pen: { color, width: number(1, 50) },
  highlighter: { color },
  sticky: { color, shape: oneOf('square', 'wide'), fontSize: size },
  shape: { shape: (v) => (typeof v === 'string' && /^[a-zA-Z0-9]{1,40}$/.test(v) ? v : undefined), fill, stroke: (v) => (v === 'none' ? v : color(v)), strokeWidth: number(0, 12), dash: oneOf(true, false, 'dotted'), fontSize: size },
  text: { color, fontSize: number(6, 128), bold: flag, italic: flag, font: oneOf(...FONTS), level: oneOf(1, 2, 3, 4, 5) },
};

/** Bereinigte Angaben oder null, wenn Werkzeug oder Inhalt unbrauchbar sind */
function clean(tool, values) {
  if (typeof tool !== 'string' || !Object.hasOwn(FIELDS, tool) || !values || typeof values !== 'object' || Array.isArray(values)) return null;
  const out = {};
  for (const [k, ok] of Object.entries(FIELDS[tool])) {
    const v = Object.hasOwn(values, k) ? ok(values[k]) : undefined;
    if (v !== undefined) out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}

const list = async (userId) => (await db.query('SELECT id, tool, name, settings FROM tool_presets WHERE user_id = $1 ORDER BY id', [userId])).rows
  .map((p) => ({ id: String(p.id), tool: p.tool, name: p.name, settings: p.settings }));

async function add(userId, body) {
  const settings = clean(body.tool, body.settings), name = plainText(body.name, 40);
  if (!settings) throw new HttpError(400, 'Diese Voreinstellung ist ungültig.');
  if (!name) throw new HttpError(400, 'Bitte gib einen Namen an.');
  await db.tx(async (c) => {
    // Sperre: Gleichzeitige Aufrufe kämen sonst über die Grenze
    await c.query('SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE', [userId]);
    if ((await c.query('SELECT count(*)::int AS n FROM tool_presets WHERE user_id = $1', [userId])).rows[0].n >= MAX_PRESETS) throw new HttpError(409, 'Mehr als 40 Voreinstellungen sind nicht möglich. Lösche zuerst eine andere.');
    await c.query('INSERT INTO tool_presets (user_id, tool, name, settings) VALUES ($1, $2, $3, $4)', [userId, body.tool, name, JSON.stringify(settings)]);
  });
  return list(userId);
}

async function remove(userId, id) {
  if (/^\d{1,18}$/.test(String(id))) await db.query('DELETE FROM tool_presets WHERE id = $1 AND user_id = $2', [id, userId]);
  return list(userId);
}

module.exports = { clean, list, add, remove, MAX_PRESETS };
