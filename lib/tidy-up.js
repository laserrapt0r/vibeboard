'use strict';
// Aufräumen, nachdem ein Recht geändert ist und die Verbindungen getrennt sind. Scheitert es, gilt die Änderung trotzdem: Die Antwort darf
// nicht so klingen, als sei nichts geschehen, und die übrigen Personen und Boards kommen auch noch dran.
const log = require('./log').child('tidy-up');

module.exports = async function tidyUp(...work) {
  for (const f of work) {
    try {
      await f();
    } catch (err) {
      log.error('Aufräumen nach einer Rechteänderung gescheitert', { err });
    }
  }
};
