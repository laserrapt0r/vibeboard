'use strict';
// Vorlagenpakete: eigene Vorlagen als Datei ausgeben und einlesen, ohne Dienst nach außen. Ein Paket ist eine einzelne JSON-Datei und kein Archiv:
// Es gibt nichts zu entpacken, das größer würde als die Datei selbst. Gerechnet wird in einem eigenen Thread mit Grenzen für Zeit und Speicher.
const path = require('path');
const { Worker } = require('worker_threads');
const db = require('./db');
const uploads = require('./uploads');
const settings = require('./settings');
const templates = require('./templates');
const areaTemplates = require('./area-templates');
const boardInfo = require('./board-info');
const { decodeImageDataUrl } = require('./virusscan');
const { hostOf } = require('./board-links');
const { plainText } = require('./plain-text');
const { gate } = require('./gate');
const { HttpError } = require('./http');
const log = require('./log').child('template-package');

const LIMITS = {
  format: 'vibeboard-templates', version: 1,
  fileBytes: 30 * 1024 * 1024, depth: 40, templates: 50, areas: 10, boards: areaTemplates.MAX_BOARDS, elements: 60000, images: 500,
  perTemplate: 5000, templateBytes: templates.MAX_BYTES, perArea: areaTemplates.MAX_ELEMENTS, areaBytes: 20 * 1024 * 1024,
};
const TIME_MS = 30000;
const MEMORY = { maxOldGenerationSizeMb: 384, maxYoungGenerationSizeMb: 32 };
const TOO_MUCH = 'Das Paket ist zu umfangreich.';

/** Läuft je Person einmal und im ganzen Server höchstens zweimal; umschließt auch das Lesen der Datei */
const alone = gate(2, { mine: 'Für dich wird gerade schon ein Vorlagenpaket verarbeitet. Bitte warte, bis es fertig ist.', busy: 'Gerade werden viele Vorlagenpakete verarbeitet. Bitte versuche es gleich noch einmal.' });

function compute(msg) {
  return new Promise((resolve, reject) => {
    const w = new Worker(path.join(__dirname, 'template-package-worker.js'), { resourceLimits: MEMORY });
    let over = false;
    const end = (fn, v) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      w.terminate();
      fn(v);
    };
    const timer = setTimeout(() => end(reject, new HttpError(422, TOO_MUCH)), TIME_MS);
    w.on('message', (r) => {
      if (r.value) return end(resolve, r.value);
      return end(reject, r.refused ? new HttpError(422, r.refused) : new Error(r.failed));
    });
    w.on('error', (err) => {
      log.warn('Verarbeiten eines Vorlagenpakets abgebrochen', { code: err.code });
      end(reject, err.code === 'ERR_WORKER_OUT_OF_MEMORY' ? new HttpError(422, TOO_MUCH) : err);
    });
    w.on('exit', () => end(reject, new HttpError(422, TOO_MUCH)));
    w.postMessage({ ...msg, limits: LIMITS });
  });
}

/* ---------------- Ausgeben ---------------- */

const idList = (v, max) => {
  const list = Array.isArray(v) ? [...new Set(v.map(String))] : [];
  if (list.length > max || !list.every((id) => /^\d{1,18}$/.test(id))) throw new HttpError(400, 'Bitte wähle höchstens 50 Vorlagen und 10 Bereiche aus.');
  return list;
};

// Nur Vorlagen, die die Person verwaltet: eigene, im Team selbst angelegte oder als Team-Verwaltung, zentrale als Administration
async function exportable(user, templateIds, areaIds) {
  const own = new Map((await templates.list(user)).filter((t) => t.canDelete).map((t) => [t.id, t]));
  if (!templateIds.every((id) => own.has(id))) throw new HttpError(404, 'Vorlage nicht gefunden.');
  const areas = [];
  for (const id of areaIds) {
    const r = await areaTemplates.find(user, id);
    if (!areaTemplates.mine(r, user)) throw new HttpError(404, 'Vorlage nicht gefunden.');
    areas.push(r);
  }
  return { list: templateIds.map((id) => own.get(id)), areas };
}

/** requestHost: Adresse, unter der die Person gerade arbeitet. Verweise auf diese Installation kommen nicht ins Paket. */
async function pack(user, body, requestHost) {
  const templateIds = idList(body.templates, LIMITS.templates), areaIds = idList(body.areas, LIMITS.areas);
  if (!templateIds.length && !areaIds.length) throw new HttpError(400, 'Bitte wähle mindestens eine Vorlage aus.');
  return alone(user.id, async () => {
    const { list, areas } = await exportable(user, templateIds, areaIds);
    // Eine Datei verlässt die Installation. Darum gilt für Bereiche dasselbe wie für Vorlagenlinks, nach der Stufe, wie sie heute ist
    if (areaIds.length && (await db.one(`SELECT EXISTS (SELECT 1 FROM area_templates t, jsonb_array_elements(t.boards) b JOIN board_classes k ON k.id::text = b->>'classId'
      WHERE t.id = ANY($1::bigint[]) AND (k.no_copy OR k.no_links)) AS no`, [areaIds])).no) throw new HttpError(403, 'Die Vertraulichkeitsstufe eines Boards in dieser Vorlage erlaubt keine Weitergabe.', 'class_limit');
    const size = await db.one(`SELECT (SELECT COALESCE(sum(octet_length(data::text)), 0) FROM user_templates WHERE id = ANY($1::bigint[])) + (SELECT COALESCE(sum(octet_length(boards::text)), 0) FROM area_templates WHERE id = ANY($2::bigint[])) AS n`, [templateIds, areaIds]);
    if (Number(size.n) > LIMITS.fileBytes * 1.2) throw new HttpError(422, 'Das Paket würde zu groß. Bitte wähle weniger Vorlagen aus.');
    const raw = async (table, column, ids) => new Map((await db.query(`SELECT id, ${column}::text AS data FROM ${table} WHERE id = ANY($1::bigint[])`, [ids])).rows.map((r) => [String(r.id), r.data]));
    const data = await raw('user_templates', 'data', templateIds), areaData = await raw('area_templates', 'boards', areaIds);
    const own = [(await settings.get()).general.baseUrl, process.env.PUBLIC_URL, requestHost].filter(Boolean).map(hostOf).filter(Boolean);
    return compute({
      op: 'pack', own,
      templates: list.filter((t) => data.has(t.id)).map((t) => ({ name: t.name, description: t.description, icon: t.icon, lang: t.lang, tags: t.tags, data: data.get(t.id) })),
      areas: areas.filter((a) => areaData.has(String(a.id))).map((a) => ({ name: a.name, description: a.description, icon: a.icon, data: areaData.get(String(a.id)) })),
    });
  });
}

/* ---------------- Einlesen ---------------- */

/** read(max): liefert die Datei, erst wenn ein Platz frei ist. Angelegt wird alles oder nichts, immer als persönliche Vorlagen. */
async function unpack(user, read, req) {
  return alone(user.id, async () => {
    const got = await compute({ op: 'unpack', file: await read(LIMITS.fileBytes) });
    const pictures = got.images.map((src) => decodeImageDataUrl(src));
    const ctx = { req, userId: user.id, kind: 'Vorlagenpaket' }, wrong = pictures.find((p) => p.error);
    if (wrong) throw new HttpError(422, uploads.typeRejected(wrong.error, ctx));
    const { reasons, failed } = await uploads.scanMany(pictures.map((p) => p.buf), ctx);
    if (failed || reasons.find(Boolean)) throw new HttpError(422, failed || reasons.find(Boolean));
    const nameOf = (t) => plainText(t.name, 80) || 'Vorlage';
    await db.tx(async (c) => {
      // Dieselbe Sperre wie beim Speichern einer Bereichsvorlage: Sonst ließe sich die Grenze mit gleichzeitigen Aufrufen überschreiten
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`area-templates:${user.id}`]);
      if (got.templates.length) await templates.assertRoom(c, user.id, got.templates.length);
      if (got.areas.length) await areaTemplates.assertRoom(c, user.id, null, got.areas.length);
      for (const t of got.templates) {
        const about = templates.about({ name: nameOf(t), description: t.description, icon: t.icon, lang: ['de', 'en', 'es', 'fr'].includes(t.lang) ? t.lang : '', tags: t.tags });
        await templates.insertPersonal(c, user.id, about, t.data);
      }
      for (const a of got.areas) {
        // Die Elemente sind schon fertiger Text aus dem Thread: Hier noch einmal zu zerlegen hielte den Server auf
        const parts = a.boards.map((b) => `${JSON.stringify({ name: plainText(b.name, 200) || 'Board', ...boardInfo.forCopy(b), config: b.config, classId: null }).slice(0, -1)},"elements":${b.data}}`);
        await areaTemplates.insert(c, { name: nameOf(a), description: plainText(a.description, 200), icon: plainText(a.icon, 2) || '🗂️', ownerId: user.id, createdBy: user.id, boardsJson: `[${parts.join(',')}]` });
      }
    });
    return { templates: got.templates.length, areas: got.areas.length };
  });
}

module.exports = { pack, unpack, compute, LIMITS };
