'use strict';
// Nur für Tests, vor server.js geladen (node -r): Der Name nextcloud.test führt zum nachgebauten Server auf diesem Rechner (scripts/fake-cloud.js).
// Ebenso ki.test zum nachgebauten KI-Dienst (scripts/fake-ai.js). Alle anderen Namen und Adressen prüft der Server wie im Betrieb. Im Programm selbst gibt es dafür keinen Schalter.
const { NET } = require('../lib/cloud-files');
const real = NET.resolve;
NET.resolve = async (host, internal) => (host === 'nextcloud.test' && internal ? { address: '127.0.0.1', family: 4 } : real(host, internal));
const ai = require('../lib/ai-provider').NET, aiReal = ai.resolve;
ai.resolve = async (host, internal) => (host === 'ki.test' && internal ? { address: '127.0.0.1', family: 4 } : aiReal(host, internal));
