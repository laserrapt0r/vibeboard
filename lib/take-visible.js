'use strict';
// Aus einer geordneten Liste so lange in Stücken weiterlesen, bis genug davon sichtbar ist. Was jemand nicht sehen darf, scheidet erst beim Lesen aus und
// soll nichts Sichtbares verdrängen. Wie oft gelesen wurde, erfährt niemand.
const PASSES = 20;

/** read(Stück) → sichtbare Einträge, counts(Eintrag): zählt er für want? Ergebnis: alles Gelesene in der Reihenfolge der Liste. */
async function takeVisible(list, want, read, counts = () => true) {
  const out = [];
  for (let pass = 0, n = 0; pass < PASSES && n < want && pass * want < list.length; pass++) {
    const got = await read(list.slice(pass * want, (pass + 1) * want));
    out.push(...got);
    n += got.filter(counts).length;
  }
  return out;
}

module.exports = { takeVisible, PASSES };
