'use strict';
// Bereinigt SVG-Dateien neben dem Server (lib/shape-upload.js startet und begrenzt ihn). Je Nachricht eine Datei, je Datei eine Antwort.
const { parentPort } = require('worker_threads');
const { cleanSvg, SvgError } = require('./svg-clean');

parentPort.on('message', ({ svg, prefix }) => {
  try {
    const drawing = cleanSvg(svg, prefix);
    parentPort.postMessage({ drawing, size: JSON.stringify(drawing).length });
  } catch (e) {
    parentPort.postMessage(e instanceof SvgError ? { reason: e.message } : { failed: String(e?.stack || e).slice(0, 2000) });
  }
});
parentPort.postMessage({ ready: true });
