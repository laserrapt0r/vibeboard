'use strict';
// QR-Codes gegen feste Werte prüfen: Beispiele aus der Norm und ganze Bilder, die einmalig mit einer anderen Umsetzung (npm-Paket qrcode 1.5.4,
// alle acht Masken) verglichen wurden. Jede Version von 1 bis 15 ist einmal bis zum letzten Zeichen gefüllt.
const assert = require('assert');
const crypto = require('crypto');
const path = require('path');

const FULL = [[14, 'd05f2f3c8507e4ae'], [26, 'a6b3c25278e64b35'], [42, '9b7263a9e7c91840'], [62, 'f88759398a626ad4'], [84, 'bab6934d5246b2cb'], [106, '624bbe949c79e398'],
  [122, 'f992bbc56423664e'], [152, '7701440b0d624c28'], [180, '40e6cf3c552d39f6'], [213, '12685f6a4d6ae345'], [251, '40ce5a4fab41daf1'], [287, '1944d6d4d8853d45'],
  [331, '342b4f0e298b1f76'], [362, '38a0da0c848d2f5f'], [412, 'f5cfcfef46e75ee9']];

(async () => {
  const { qrMatrix, qrSvg, errorBytes, formatBits, versionBits } = await import(path.join(__dirname, '../public/js/qr.js'));
  assert.deepStrictEqual(errorBytes([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17], 10), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  assert.strictEqual(formatBits(0), 0b101010000010010);
  assert.strictEqual(versionBits(7), 0b000111110010010100);
  const text = 'https://vibeboard.example.org/board/' + 'aB3-x_9Zq'.repeat(60);
  FULL.forEach(([length, want], i) => {
    const m = qrMatrix(text.slice(0, length), length % 8);
    assert.strictEqual(m.length, 21 + i * 4, `Version ${i + 1}: Größe`);
    assert.strictEqual(crypto.createHash('sha256').update(m.map((r) => r.map(Number).join('')).join('\n')).digest('hex').slice(0, 16), want, `Version ${i + 1}: Bild`);
    if (i < 14) assert.strictEqual(qrMatrix(text.slice(0, length + 1), 0).length, 25 + i * 4, `ein Zeichen mehr als Version ${i + 1}`);
  });
  // Zu lang: kein Code statt eines falschen. Umlaute zählen als zwei Bytes.
  assert.strictEqual(qrMatrix('x'.repeat(413)), null);
  assert.strictEqual(qrMatrix('ä'.repeat(207)), null);
  assert.strictEqual(qrSvg('x'.repeat(413)), null);
  const svg = qrSvg('https://a.example/', '"><script>');
  assert.ok(svg.includes('aria-label="&quot;&gt;&lt;script&gt;"') && !svg.includes('<script'), 'Beschriftung ist entschärft');
  console.log('QR-Codes: bestanden');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
