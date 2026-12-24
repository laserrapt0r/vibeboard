'use strict';
// Auftragnehmer für die Fälle zu lasting in saml-cases.js: antwortet, hängt, stürzt ab, füllt den Speicher oder hinterlässt etwas
const { answerMany } = require('../lib/side-process');

let count = 0;
answerMany(async ({ what, n }) => {
  count++;
  if (what === 'hang') for (;;);
  if (what === 'exit') process.exit(3);
  if (what === 'fill') for (const all = []; ;) all.push(new Array(1e5).fill(all.length));
  if (what === 'large') return 'x'.repeat(n);
  if (what === 'taint') Object.prototype.admin = true;
  return { pid: process.pid, count, admin: {}.admin, n };
});
