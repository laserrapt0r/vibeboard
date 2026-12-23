'use strict';
// Begrenzt, was viel Arbeitsspeicher oder Rechenzeit braucht: je Person ein Vorgang, im ganzen Server höchstens running zugleich. Gewartet wird nicht,
// denn wer wartet, hielte die Verbindung offen; der Browser versucht es später noch einmal.
const { HttpError } = require('./http');

function gate(running, { mine, busy }) {
  const people = new Set();
  return async (userId, work) => {
    const key = String(userId);
    if (people.has(key)) throw new HttpError(429, mine);
    if (people.size >= running) throw new HttpError(429, busy);
    people.add(key);
    try {
      return await work();
    } finally {
      people.delete(key);
    }
  };
}

module.exports = { gate };
