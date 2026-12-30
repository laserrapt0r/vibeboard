'use strict';
// Ein Board im Speicher mit den echten Funktionen aus core.js: Änderungen, Verlauf und was andere tun
// Einen echten Abgleich setzt test-table-together.js danach als app.sync ein.
module.exports = async function desk() {
  if (!globalThis.document) require('./dom-stub');
  globalThis.TextOps ||= require('../public/js/text-ops.js');
  globalThis.TextRuns ||= require('../public/js/text-runs.js');
  const { withRuns, fitsText, KEEP_MIN, TextSessions } = await import('../public/js/text-sync.js');
  const limits = require('../public/js/element-limits.js');
  const said = [], offered = [];
  const T = (s, ...v) => (Array.isArray(s) ? s.reduce((a, part, i) => a + part + (v[i] ?? ''), '') : s);
  const sent = [], texts = new TextSessions((o) => sent.push(o), () => 1);
  const app = { els: new Map(), sel: new Set(), mine: new Set(), sync: { upsert: (el) => sent.push({ op: 'upsert', el }), remove() {}, texts, textSettled: () => app.settled !== false, op() {}, refuses: () => false, tableSeq: () => 0, structBeside: ({ op, id, ...st }) => [st] }, emit() {}, viewOnly: false, editing: null };
  const editor = { value: '', style: {}, blur() {} };
  const undoStack = [], redoStack = [], none = () => {}, same = (x) => x;
  const core = require('./limit-cases').fromCore([
    'begin', 'commit', 'joinStep', 'joinTo', 'act', 'record', 'mayWrite', 'ownNote', 'setEl', 'updateEl', 'deleteEl', 'deleteEls', 'withOwnChanges', 'setWithText', 'writeEl', 'stepText', 'showEditedText', 'runsOf', 'cellValid', 'MAX_TYPED_CELLS', 'onlyTyped', 'applySnapshot', 'maySteps', 'skippedLines', 'noteCurrent', 'undo', 'takeBack', 'redo', 'absorbForeign',
    'applyRemoteOp', 'closeLostEdit', 'typedInto', 'abortEdit', 'cancelEditUI', 'createAndEdit', 'addAndType', 'finishEdit', 'deleteFramesWithContent', 'addElements', 'MAX_PASTE_LINES', 'pasteText', 'refuseEdit', 'ownBox', 'placeholder', 'cellsOut', 'clampCells',
    'cellLook', 'sameLooks', 'tableUndoPatch', 'FOLLOW_CELLS', 'otherSize', 'holdTable', 'followSteps', 'passOrder', 'dropFrom', 'dropOrder', 'stepOrder', 'selOrdered', 'shrunk', 'cellsGone', 'followStruct', 'followBack', 'followOne', 'tableOrder', 'holdSteps', 'dropUndone', 'checkSteps', 'LIST_KEYS', 'withOwnEntries', 'lockedSince', 'applyRemoteTableOp', 'applyRemoteStructs', 'tablePatch', 'tableStruct', 'tableWhole',
  ], {
    app, T, LOCALE: 'de', tx: null, drag: null, maxZ: 0, orderDirty: false, undoStack, redoStack, editor, plainEditor: editor, clone: (o) => JSON.parse(JSON.stringify(o)), getEl: (id) => app.els.get(id),
    toast: (text, ms, action) => said.push({ text, action }), offerLost: (text, why) => offered.push([text, why]), fitsText, withRuns, KEEP_MIN, TextOps: globalThis.TextOps, TextRuns: globalThis.TextRuns, TEXT_KEYS: ['text', 'title', 'label', 'description'],
    BLOCKED: Symbol('blocked'), TableOps: require('../public/js/table-ops.js'), uid: () => 'o' + Math.random(), isLocked: (e) => !!e?.locked, layerLocked: () => false, reviewLocked: () => false, offLayer: () => false, confirmDialog: async () => true,
    selectedEls: () => [...app.sel].map((id) => app.els.get(id)), frameChildren: (f) => [...app.els.values()].filter((e) => e.in === f.id), setSelection: (ids) => (app.sel = new Set(ids)),
    startEdit(id, opts) {
      core.begin();
      app.editing = { id, field: 'text', plain: '', plainRuns: [], drop: !!opts.drop, session: {} };
    },
    withinLimits: (l) => Object.assign([...l], { left: 0 }), layerOf: none, getActiveLayer: none, onActiveLayer: () => ({}), translated: same, twinShift: () => 0, makeElement: (type, x, y, o) => ({ id: 'neu' + app.els.size + Math.random(), type, x, y, ...o }), embedUrl: none, pasteUrlText: none,
    autoMind: none, followAnchors: none, scheduleSaveThumb: none, selectionChanged: none, markDirty: none, scheduleRender: none, renderOrder: () => false, placeOnLayer: same, fillFrameOrder: none, autoHeight: (el) => (el.type === 'text' ? { ...el, h: 8 + 20 * String(el.text).split('\n').length } : el), endComposition: none, newCardInUse: none, pauseKeys: none, layoutEditor: none, moveTyped: none,
    formatClosed: none, escXml: String, maxOf: (t) => limits.MAX[t.cell ? 'cell' : t.field],
  });
  const put = (...list) => list.forEach((el) => app.els.set(el.id, { type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: '', ...el }));
  return { ...core, undoStack, redoStack, app, sent, texts, editor, said, offered, put, get: (id) => app.els.get(id), other: (id) => core.applyRemoteOp({ op: 'delete', id }), last: () => said.at(-1)?.text || '' };
};
