'use strict';
// Ansicht der Übersicht je Person: Karten oder Liste und die Sortierung. Sie gilt auf allen Geräten.
const db = require('./db');
const { HttpError } = require('./http');

const CHOICES = { layout: ['cards', 'list'], sort: ['updated', 'created', 'name', 'visited'] }; // Vorgabe jeweils zuerst

const read = (row) => Object.fromEntries(Object.entries(CHOICES).map(([k, list]) => [k, list.includes(row?.[k]) ? row[k] : list[0]]));

// Immer frisch aus der Datenbank: Das Konto einer Sitzung liegt bis zu 30 Sekunden im Zwischenspeicher (lib/auth.js)
const load = async (user) => read((await db.one('SELECT dash_prefs FROM users WHERE id = $1', [user.id]))?.dash_prefs);

async function save(user, body) {
  const patch = {};
  for (const [k, list] of Object.entries(CHOICES)) {
    if (body[k] === undefined) continue;
    if (!list.includes(body[k])) throw new HttpError(400, 'Ungültige Einstellung.');
    patch[k] = body[k];
  }
  return read((await db.one('UPDATE users SET dash_prefs = dash_prefs || $2::jsonb WHERE id = $1 RETURNING dash_prefs', [user.id, JSON.stringify(patch)]))?.dash_prefs);
}

module.exports = { load, save };
