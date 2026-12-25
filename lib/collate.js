'use strict';
// Namen sortieren wie im Wörterbuch. Die Datenbank im Container kennt keine Sortierregeln je Sprache und stellt Umlaute sonst hinter Z.
// Ob ihre ICU-Regeln da sind, zeigt sich erst beim Start: Fehlen sie einer eigenen Datenbank, bleibt es bei deren Reihenfolge, statt dass Listen scheitern.
const log = require('./log').child('collate');

let suffix = '';

async function detect(query) {
  try {
    const { ok } = (await query(`SELECT 'ä' COLLATE "und-x-icu" < 'z' COLLATE "und-x-icu" AS ok`)).rows[0];
    suffix = ok ? ' COLLATE "und-x-icu"' : '';
  } catch (err) {
    suffix = '';
    log.warn('Die Datenbank kennt keine ICU-Sortierung, Umlaute stehen in Namenslisten hinter Z', { err });
  }
}

/** Ausdruck für ORDER BY. Erst beim Abfragen aufrufen, nicht beim Laden eines Moduls. */
const byName = (expr) => `lower(${expr})${suffix}`;

module.exports = { detect, byName };
