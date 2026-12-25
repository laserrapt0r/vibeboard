'use strict';
// Namen sortieren wie im Wörterbuch. Die Datenbank im Container kennt keine Sortierregeln je Sprache und stellt Umlaute sonst hinter Z.
// Ob ihre ICU-Regeln da sind, zeigt sich erst beim Start: Fehlen sie einer eigenen Datenbank, bleibt es bei deren Reihenfolge, statt dass Listen scheitern.
const log = require('./log').child('collate');
const { current } = require('./i18n');

const AGAIN_MS = 60000;
let suffix = '';

async function detect(query, again = AGAIN_MS) {
  try {
    const { ok } = (await query(`SELECT 'ä' COLLATE "und-x-icu" < 'z' COLLATE "und-x-icu" AS ok`)).rows[0];
    suffix = ok ? ' COLLATE "und-x-icu"' : '';
  } catch (err) {
    suffix = '';
    if (err.code === '42704') return log.warn('Die Datenbank kennt keine ICU-Sortierung, Umlaute stehen in Namenslisten hinter Z', { err });
    // Eine Störung sagt nichts über die Sortierung: Der Start wartet nicht darauf, gefragt wird später noch einmal
    log.warn('Die Sortierung der Datenbank ließ sich nicht prüfen, der nächste Versuch folgt', { err });
    setTimeout(() => detect(query, again), again).unref();
  }
}

/** Ausdruck für ORDER BY. Erst beim Abfragen aufrufen, nicht beim Laden eines Moduls. */
const byName = (expr) => `lower(${expr})${suffix}`;
/** Dieselbe Ordnung für Listen, die schon da sind, in der Sprache der Person */
const compareNames = (a, b) => a.localeCompare(b, current());

module.exports = { detect, byName, compareNames };
