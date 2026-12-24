'use strict';
// KI-Funktionen auf einem Board (lib/ai.js). Alle Rechte prüft lib/ai.js bei jedem Aufruf, vor dem Senden und nach der Antwort.
const auth = require('../auth');
const ai = require('../ai');
const { HttpError, readJson, json } = require('../http');

const MAX_BODY = 128 * 1024;
const wrap = (fn) => async (req, res, { params }) => {
  try {
    await auth.requireUser(req); // vor dem Körper; alles Weitere prüft lib/ai.js
    json(res, 200, await fn(req, res, params.id, await readJson(req, MAX_BODY)));
  } catch (e) {
    if (e.status && !(e instanceof HttpError)) throw new HttpError(e.status, e.message, e.code);
    throw e;
  }
};

function register(r) {
  // Was ginge mit dieser Auswahl an welchen Host? Sendet nichts.
  r.route('POST', '/api/boards/:id/ai/preview', wrap(async (req, _res, id, body) => {
    auth.rateLimit('ai-preview:' + (await auth.requireUser(req)).id, 120, 10 * 60000);
    return ai.preview(req, id, body);
  }));
  r.route('POST', '/api/boards/:id/ai/run', wrap((req, res, id, body) => ai.run(req, res, id, body)));
  r.route('POST', '/api/boards/:id/ai/diagram', wrap((req, res, id, body) => ai.diagram(req, res, id, body)));
}

module.exports = { register };
