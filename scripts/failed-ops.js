'use strict';
// Scheitert eine Operation an einem Programmfehler, gilt das übrige Paket trotzdem (mend in lib/boards.js), und eine Prüfung liefe unbemerkt weiter.
// Darum zählt jeder solche Eintrag als Fehlschlag. Vor lib/boards.js laden. take() liefert die bisherigen und nimmt sie heraus, wenn ein Fall sie erwartet.
const log = require('../lib/log');

const child = log.child, failed = [];
log.child = (...args) => {
  const l = child(...args), { error } = l;
  l.error = (msg, fields) => {
    if (/^Operation gescheitert/.test(msg)) failed.push(`${fields.op}: ${fields.err?.stack}`);
    return error(msg, fields);
  };
  return l;
};
process.on('exit', () => {
  if (!failed.length) return;
  console.error(`${failed.length} Operationen gescheitert, zuerst:\n${failed[0]}`);
  process.exitCode = 1;
});

module.exports = { take: () => failed.splice(0) };
