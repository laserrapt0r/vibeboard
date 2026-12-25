'use strict';
// Einzeiliger Freitext, den andere sehen: Beschreibungen, Namen und Texte von Vorlagen, Schlagwörter von Boards, Bezeichnungen von Links.
// Einzige Stelle für diese Bereinigung.

// Unsichtbare und die Schreibrichtung ändernde Zeichen. U+200C und U+200D bleiben, Schriften und Emojis brauchen sie.
// U+115F und U+1160 sind Platzhalter für fehlende Teile einer koreanischen Silbe. Gewöhnliches Koreanisch besteht aus ganzen Silben oder
// sichtbaren Buchstaben und enthält sie nicht.
const HIDDEN = /(?![\u200c\u200d])\p{Cf}|\p{Cs}|[\u115f\u1160]/gu;
// Leere Zeichen, die keine Leerzeichen sind (Hangul-Füllzeichen, leeres Braillezeichen), zählen als Leerzeichen
const BLANK = /[\p{Cc}\s\u2800\u3164\uffa0]+/gu;
// Gestapelte Akzente ragen über die Zeilen darüber und darunter. Vietnamesisch, Thai, Hebräisch mit Betonungszeichen und Tibetisch kommen mit
// höchstens sechs Zeichen je Buchstabe aus.
const STACKED = /(\p{M}{6})\p{M}+/gu;

// Folgen von Akzenten werden vor dem Normalisieren auf 30 begrenzt (Stream-Safe Text Format, UAX 15). Keine Schrift braucht mehr.
// U+FF9E und U+FF9F gehören dazu, weil NFKC sie in solche Zeichen umwandelt.
const ENDLESS = /([\p{M}\uff9e\uff9f]{30})[\p{M}\uff9e\uff9f]+/gu;

/** Statt String.normalize für alles, was von außen kommt und nicht schon eng begrenzt ist (test:ops achtet darauf) */
const normal = (v, form = 'NFC') => String(v).replace(ENDLESS, '$1').normalize(form);

function clean(v) {
  if (typeof v !== 'string') return '';
  const s = normal(v).replace(HIDDEN, '').replace(BLANK, ' ').replace(STACKED, '$1').trim();
  // Besteht er nur aus Zeichen, die allein nicht zu sehen sind, ist er leer
  return /[^\p{Cf}\p{M}\s]/u.test(s) ? s : '';
}

/** Bereinigt und auf max Zeichen gekürzt, ohne ein Zeichen zu zerteilen */
const plainText = (v, max) => (typeof v === 'string' ? clean([...clean(v.slice(0, max * 8))].slice(0, max).join('')) : '');

/** Setzt Werte in eine übersetzte Vorlage mit {0}, {1} … ein. Anders als bei i18n.tr mit dem fertigen Satz bleibt ein Name, der selbst wie eine Meldung
 *  lautet, unverändert. */
const fill = (template, ...values) => String(template).replace(/\{(\d+)\}/g, (_, n) => values[n] ?? '');

module.exports = { normal, clean, plainText, fill };
