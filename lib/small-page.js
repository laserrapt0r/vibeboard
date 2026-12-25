'use strict';
// Kleine Seite ohne Skripte und Gestaltung, für Aufrufe im Browser, die sonst rohes JSON zeigten
const i18n = require('./i18n');

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Ruft jemand eine Seite auf (und nicht ein Programm die Schnittstelle)? */
const wanted = (req) => ['GET', 'HEAD'].includes(req.method) && /\btext\/html\b/.test(req.headers.accept || '') && !/^\/(api|scim|healthz)\b/.test(req.url);

/** text und label: fertige Texte in der Sprache der Anfrage. href: Ziel des Links, leer = dieselbe Adresse. forward: sofort dorthin weiterleiten */
const page = ({ text = '', label, href = '', forward = false }) => `<!doctype html><html lang="${i18n.current()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>vibeboard</title>${
  forward ? `<meta http-equiv="refresh" content="0;url=${esc(href)}">` : ''}</head><body>${text ? `<p>${esc(text)}</p>` : ''}<p><a href="${esc(href)}">${esc(label)}</a></p></body></html>`;

/** Fehler beim Aufruf einer Seite, mit einem Link für den nächsten Versuch */
function sendError(res, status, text, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(page({ text, label: i18n.tr('Erneut versuchen') }));
}

module.exports = { wanted, page, sendError };
