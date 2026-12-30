// Benutzeroberfläche des Board-Editors
import { T, LANG, LOCALE, guestName } from './i18n.js';
import { applyBrand,
  h, append, ICONS, esc, toast, modal, promptDialog, confirmDialog, STICKY_COLORS, PALETTE, USER_COLORS, unionRect, colorName, colorSign,
  initials, relTime, loadPref, savePref, rectsIntersect, throttle, uid, api, contrastText, readableOn, MAX_ALT, messageLabel, fontOf, boardBackground, FILE_ACCEPT, MEDIA_ACCEPT, limitField, tellMax, textBeforeImage, idleHooks, dialogTexts, copyText, copyViaField, composing, attachmentsOf } from './util.js';
import { fieldForm } from './card-fields.js';
import { cardValues, shownCells, sortForRender, SHAPES, renderSvgDocument, elBounds, safeLink, linkName, PRIORITIES, cardTags, ARROW_HEADS, headType, waypointsOf, cellStyle,
  headingLevel, REACTIONS, ROTATABLE, rotOf, centerOfBox, alphaOf, FADING, MIN_OPACITY, sectionedText, ROUNDABLE, renderOrder, cornerRadius, rectOf, assigneesOf, assigneeFields, MAX_ASSIGNEES, scaleState } from './render.js';
import { LANGUAGES } from './highlight.js';
import { templateGallery, markTemplateUsed } from './gallery.js';
import { popover, closePop, menu, menuAt, tidyMenu } from './menu.js';
import './tooltip.js';
import { openFolderDialog } from './board-folder.js';
import { archiveBoard, openBoardTags, setFavorite, unarchiveBoard } from './board-organize.js';
import { openBoardInfo, statusTag } from './board-info.js';
import { STATUS } from './board-status.js';
import { classTag } from './board-class.js';
import { frameTree, moveSection, visibleRows } from './outline.js';
import { keepFocus } from './keep-focus.js';
import { openLink } from './open-link.js';
import { bringDocs } from './doc-copy.js';
import { openShareDialog, openAccessRequestDialog, openLinkPasswordDialog } from './share.js';
import { accountMenuItems, schemeItems, schemeNames } from './account.js';
import { legalLinks } from './footer.js';
import { openHelp } from './help.js';
import { SHAPE_PACKS } from './shape-catalog.js';
import { isIconKey, iconsFor, iconMode } from './icons.js';
import { shapePreview, shapeName, mountShapesPanel, shapeMenu, shapeMenuClosed, focusShapeSearch, availablePacks, shapeUsable } from './shapes-panel.js';
import { MAX_IMAGES, canAttach, imageFiles, uploadImage, discardImage, messageImages } from './comment-images.js';
import { canSpeak, clock, discardVoice, messageVoice, recordVoice, uploadVoice } from './voice.js';
import { avatar, withAvatar, bioOf } from './avatars.js';
import { commentLabels, labelOf, labelTag, mayManageLabels, openLabels } from './comment-labels.js';
import { marksReady, isPinned, isUnread, setMark } from './comment-marks.js';
import { EMOJI_AT, emojiFor } from './emoji-words.js';
import { bellButton, refresh as refreshBell, boardSeen } from './notifications.js';

export { popover, closePop, menu };
import { holdContextMenu, dropGesture,
  finishEdit, typeIntoEdit, layoutEditor,
  app, $, stage, getEl, bounds, setTool, saveToolOpts, selectedEls, selectionBounds, act, begin, commit, setEl, updateEl, writeEl, deleteEls,
  canEdit, undo, redo, canUndo, canRedo, zoomBy, zoomAt, fitAll, fitTo, toScreen, visibleRect, viewCenter, applyView, startEdit,
  duplicateEls, collectForCopy, bringToFront, sendToBack, stepLayer, groupSel, ungroupSel, toggleLock, alignSel, distributeSel, spotForNewFrame,
  arrangeGrid, clusterNotes, ERASER_SIZES, syncEraserCursor, frames, bySlide, nextFrameOrder, makeElement, addElements, withinLimits, nextZ, insertImageFile, setSelection, pasteElements,
  saveSettings, toWorld, scheduleRender, autoHeight, animateView, lastPointer, frameChildren,
  matchSize, packSel, snapSelToGrid, copySize, pasteSize, hasCopiedSize, setGeometry, gridSize,
  tableRange, formatCells, tableAction, mergeCells, splitCells, mergedInRange, applyRemoteOp, isLocked, ownNote, stepText, currentEditor, wordStyle, formatWords, markWhole, restyle, toggleModLock, newComment, togglePin, deleteFramesWithContent, holdTool,
  deleteSelection, pasteFromClipboard, canCopyFormat, copyFormat, pasteFormat, hasCopiedFormat, startBrush, stopBrush, tableAggregate,
  setBusy, clearBusy, stageRect, boardColumns, cardToColumn, freeCenter, cardBlockers, closesCycle, setTouchPick,
  rotatableSel, rotateSel, setRotation, toggleFold, hasMindKids, isFolded, revealFolded, importConfig, layerLocked, reviewLocked, canHideSlide, setSlideOff, toolLook, addAndType, offerLost, refuseEdit, createsAtCenter,
} from './core.js';
import { columnItems, columnTitle, columnType, openRowOrder } from './table-columns.js';
import { boardCsv, tableCsv, plainText, inOrder } from './text-export.js';
import { download, safeName, imageName, svgString, pngDataUrl, pngBlob, printFrames, pdfFile, takeMissing } from './exporter.js';
import { noteFormat } from './convert.js';
import { editNotes, mayReadNotes } from './speaker-notes.js';
import { gapsOf, showGaps, sourceOf } from './json-file.js';
import { cardFiles } from './card-files.js';
import { IMAGE_ACCEPT, isImageFile } from './image-read.js';

/* ================================================================== */
/* Allgemeine Popover / Menüs                                          */
/* ================================================================== */

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !sidePanel || document.querySelector('.modal-back') || app.editing) return;
  // Je Druck eine Stufe: zuerst, was auf der Fläche gerade gilt, danach das Panel. Steht der Fokus im Panel, ist das Panel gemeint.
  // Vor beidem kommt, was gerade abläuft: Präsentation, Folgen, Wiedergabe. In einem Eingabefeld gehört die Taste dem Feld.
  if (!e.target.closest?.('input, textarea, select, [contenteditable]')) app.emit('key', e);
  if (e.defaultPrevented) return e.stopPropagation();
  const onBoard = app.brushing || app.sel.size || app.tool !== 'select';
  if (onBoard && !side.contains(document.activeElement)) return;
  e.stopPropagation();
  const kind = sidePanel;
  toggleSidePanel(kind);
  (document.querySelector(`[data-panel="${kind}"]:not(.folded)`) || $('#btn-board-menu'))?.focus();
});

// „Suchen (Strg+F)“ → Name und Kürzel. Nicht jede Klammer ist ein Kürzel („… (Mermaid-Syntax)“)
const splitKey = (title) => {
  const m = /^(.*?)\s*\(([^()]{1,24})\)$/.exec(title);
  return m && /[+−]|^\S{1,6}$/.test(m[2]) ? [m[1], m[2]] : [title, ''];
};
const tipAttrs = (title) => {
  const [tip, key] = splitKey(title);
  return { 'aria-label': title, 'data-tip': tip, 'data-key': key || null };
};
const iconBtn = (icon, title, onclick, extra = {}) => h('button', { ...tipAttrs(title), onclick, html: ICONS[icon] || icon, ...extra, class: 'icon-btn ' + (extra.class || '') });

/* ================================================================== */
/* Werkzeugleiste links                                                */
/* ================================================================== */

// Reihenfolge nach Häufigkeit: [Kennung, Name, Kürzel]
const TOOLS = [
  ['template', T('Vorlagen')], '|',
  ['select', T('Auswählen'), 'V'], ['hand', T('Ansicht verschieben'), T('H / Leertaste')], ['lasso', T('Lasso-Auswahl'), 'Q'], ['zoom', T('Bereich vergrößern'), 'Z'], '|',
  ['sticky', T('Notiz'), 'N'], ['text', T('Text'), 'T'], ['shape', T('Form'), 'S, R, O'], ['connector', T('Linie'), 'L'], ['image', T('Bild oder Datei einfügen')], '|',
  ['pen', T('Stift'), 'P'], ['highlighter', T('Marker')], ['eraser', T('Radierer'), 'E'], '|',
  ['frame', T('Frame'), 'F'], ['card', T('Karte'), 'K'], ['table', T('Tabelle'), 'B'], ['mindmap', T('Mindmap'), 'M'], ['code', T('Code'), 'D'], ['doc', T('Dokument')], ['diagram', T('Diagramm')], ['emoji', T('Sticker')], '|',
  ['comment', T('Kommentar'), 'C'], ['laser', T('Laser'), 'X'],
];
// Reicht der Platz nicht, wandert zuerst das Seltenste hinter „Mehr“
const TOOL_FOLD = ['zoom', 'lasso', 'diagram', 'doc', 'code', 'emoji', 'mindmap', 'table', 'highlighter', 'laser', 'card', 'eraser', 'frame', 'comment', 'connector', 'image', 'pen', 'template'];

const EMOJIS = ['👍', '👎', '❤️', '⭐', '✅', '❌', '❓', '❗', '💡', '🔥', '🎉', '🚀', '😀', '😂', '😍', '🤔', '😢', '😡', '👏', '🙌', '💪', '👀', '🎯', '📌', '⚠️', '🏆', '💰', '📅', '🔒', '🧩', '☕', '🍕'];
const PEN_COLORS = ['#1a1a1a', '#e03131', '#f08c00', '#2f9e44', '#1971c2', '#7048e8', '#e64980', '#ffffff'];
const HL_COLORS = ['#f5d128', '#93d275', '#6cd8fa', '#ffcee0', '#ff9d48', '#c9b2e8'];

// Bilder werden Bild-Elemente, Dokumente (PDF, Office, Text) Dateianhänge
const UPLOAD_ACCEPT = IMAGE_ACCEPT + ',' + FILE_ACCEPT;
const fileInput = h('input', { type: 'file', accept: UPLOAD_ACCEPT, multiple: true, style: { display: 'none' } });
document.body.append(fileInput);
// Aus dem Kontextmenü landet die Datei an der Klickstelle, sonst in der Mitte der Ansicht
let uploadAt = null;
const filesAllowed = () => app.features?.files !== false;
const pickFile = (at = null) => {
  // Ohne Dateianhänge bietet der Dialog nur Bilder an
  fileInput.accept = filesAllowed() ? UPLOAD_ACCEPT + (app.features?.media ? MEDIA_ACCEPT : '') : IMAGE_ACCEPT;
  uploadAt = at;
  fileInput.click();
};
fileInput.addEventListener('cancel', () => (uploadAt = null));
fileInput.addEventListener('change', () => {
  // Ohne gewählten Punkt sucht jede Datei selbst freien Platz, sobald ihre Größe feststeht
  const c = uploadAt;
  uploadAt = null;
  [...fileInput.files].forEach((f, i) => {
    if (isImageFile(f)) insertImageFile(f, c && { x: c.x + i * 40, y: c.y + i * 40 });
    else app.emit('dropFile', f, c && { x: c.x + i * 240, y: c.y });
  });
  fileInput.value = '';
});

// Neu aufbauen, wenn sich die Rechte während der Sitzung ändern (Bearbeitungssperre der Moderation)
export function rebuildTools() {
  buildTools();
  syncToolButtons();
  buildCtx();
}

function buildTools() {
  const nav = $('#tools');
  nav.innerHTML = '';
  for (const t of TOOLS) {
    if (t === '|') {
      if (nav.lastChild && !nav.lastChild.classList.contains('tool-sep')) nav.append(h('div', { class: 'tool-sep' }));
      continue;
    }
    const [id, rawTitle, key] = t;
    const title = id === 'image' && !filesAllowed() ? T('Bild einfügen') : rawTitle;
    if (app.viewOnly && !['select', 'hand', 'laser', 'zoom'].includes(id) && !(id === 'comment' && app.canComment) && !(id === 'sticky' && app.notesOpen)) continue;
    const b = iconBtn(id, key ? `${title} (${key})` : title, (e) => {
      if (id === 'image') return pickFile();
      if (id === 'template') return openTemplates();
      if (id === 'diagram') return app.emit('openDiagramText');
      if (app.tool === id && hasFlyout(id)) showFlyout(id, toolAnchor(b));
      else setTool(id);
      if (id === 'shape') focusShapeSearch();
      // Mit der Tastatur gewählt: Das nächste Enter soll anlegen und nicht wieder den Knopf drücken. Wo ein weiterer Druck die Auswahl öffnet, bleibt der Fokus.
      if (!e.detail && !hasFlyout(id) && createsAtCenter(id)) document.activeElement?.blur();
    });
    b.dataset.tool = id;
    b.dataset.tip = title;
    if (key) b.dataset.key = key;
    b.addEventListener('dblclick', () => {
      holdTool(id);
      if (id === 'shape') focusShapeSearch();
    });
    nav.append(b);
    if (id === 'hand' && !app.viewOnly && matchMedia('(pointer: coarse)').matches) nav.append(touchPickButton());
  }
  if (nav.lastChild?.classList.contains('tool-sep')) nav.lastChild.remove();
  nav.append(iconBtn('more', T('Weitere Werkzeuge'), (e) => {
    const folded = [...nav.querySelectorAll('[data-tool].folded')];
    menu(e.currentTarget, folded.map((b) => ({ label: b.dataset.tip, icon: b.innerHTML, hint: b.dataset.key, onClick: () => b.click() })), { placement: innerWidth > 760 ? 'right' : 'top' });
  }, { id: 'tools-more' }));
  fitTools();
}

// Nur auf Touch-Geräten: Mit Maus und Tastatur gibt es dafür Umschalt-Klick und den Auswahlrahmen
function touchPickButton() {
  const b = iconBtn('touchPick', T('Mehrere auswählen'), () => {
    setTouchPick(!app.touchPick);
    if (app.touchPick) toast(T('Tippen wählt Elemente aus und wieder ab, Ziehen auf leerer Fläche zieht einen Rahmen auf.'), 4000);
  }, { id: 'btn-touch-pick' });
  b.setAttribute('aria-pressed', String(!!app.touchPick));
  b.classList.toggle('active', !!app.touchPick);
  return b;
}

app.on('touchPick', (on) => {
  const b = $('#btn-touch-pick');
  b?.classList.toggle('active', on);
  b?.setAttribute('aria-pressed', String(on));
});

const toolAnchor = (b) => (b.classList.contains('folded') ? $('#tools-more') : b);

// Trennlinien nur zwischen sichtbaren Gruppen
function tidyToolSeps(nav) {
  let before = false;
  for (const c of nav.children) {
    if (!c.classList.contains('tool-sep')) {
      before = before || !c.classList.contains('folded');
      continue;
    }
    let after = c.nextElementSibling;
    while (after && (after.classList.contains('folded') || after.classList.contains('tool-sep'))) after = after.nextElementSibling;
    c.classList.toggle('folded', !before || !after || after.id === 'tools-more');
    if (!c.classList.contains('folded')) before = false;
  }
}

function fitTools() {
  const nav = $('#tools');
  const more = $('#tools-more');
  if (!more) return;
  nav.querySelectorAll('.folded').forEach((x) => x.classList.remove('folded'));
  more.classList.add('folded');
  const wide = getComputedStyle(nav).flexDirection === 'row';
  const tooBig = () => (wide ? nav.scrollWidth > nav.clientWidth + 1 : nav.scrollHeight > nav.clientHeight + 1);
  tidyToolSeps(nav);
  if (tooBig()) {
    more.classList.remove('folded');
    for (const id of TOOL_FOLD) {
      if (!tooBig()) break;
      nav.querySelector(`[data-tool="${id}"]`)?.classList.add('folded');
      tidyToolSeps(nav);
    }
  }
  syncToolButtons();
}

function hasFlyout(id) {
  return ['sticky', 'shape', 'connector', 'pen', 'highlighter', 'eraser', 'emoji', 'code', 'text'].includes(id);
}

export const signIcon = (c) => `<svg class="sign" viewBox="0 0 20 24" aria-hidden="true">${colorSign(c, contrastText(c))}</svg>`;

function swatchGrid(colors, current, onPick, cls = '') {
  return h('div', { class: 'swatches ' + cls }, colors.map((c) => h('button', {
    class: 'swatch' + (c === current ? ' active' : '') + (c === 'transparent' ? ' transparent' : ''),
    style: { background: c === 'transparent' ? '' : c },
    title: colorName(c), 'aria-label': colorName(c), 'data-color': c,
    // Zugleich die Legende der Zeichen auf den Notizen
    html: colors === STICKY_COLORS && app.settings.colorSigns ? signIcon(c) : '',
    onclick: () => onPick(c),
  })));
}

// Persönliche Farben: in diesem Browser und für alle Boards, wie die übrigen Einstellungen der Bedienung (auch bei Gästen)
const MAX_OWN_COLORS = 30;
const HEX_COLOR = /^#[0-9a-f]{6}$/;
const ownColors = () => {
  const list = loadPref('myColors', []);
  return Array.isArray(list) ? list.filter((c) => typeof c === 'string' && HEX_COLOR.test(c)).slice(0, MAX_OWN_COLORS) : [];
};

const ownSwatches = (current, onPick, removing = false) => h('div', { class: 'swatches own' + (removing ? ' removing' : '') }, ownColors().map((c) => {
  const title = removing ? T`Farbe ${c} entfernen` : T`Eigene Farbe ${c}`;
  return h('button', { type: 'button', class: 'swatch' + (c === current ? ' active' : ''), style: { background: c }, title, 'aria-label': title, 'data-color': c, onclick: () => onPick(c) });
}));

// Eigene Farben in den Auswahlen der Werkzeuge: nur zum Wählen, verwaltet werden sie in der Farbauswahl eines Elements
const ownColorPicks = (current, onPick) => (ownColors().length ? [h('div', { class: 'pop-title' }, T('Eigene Farben')), ownSwatches(current, onPick)] : []);

// Farbauswahl: Palette, eigene Farben, freie Farbe und, wo der Browser sie hat, die Pipette
export function colorPanel(color, title, palette, onPick, extra) {
  let cur = String(color || '').toLowerCase();
  let removing = false;
  const custom = h('input', { type: 'color', value: HEX_COLOR.test(cur) ? cur : '#000000', oninput: () => {
    cur = custom.value;
    onPick(cur);
  } });
  const pick = (c) => {
    onPick(c);
    closePop();
  };
  const own = h('div', {});
  const store = (list) => {
    savePref('myColors', list);
    if (!list.length) removing = false;
    draw();
  };
  const toggle = h('button', { type: 'button', class: 'btn small', onclick: () => {
    removing = !removing;
    draw();
  } }, T('Entfernen …'));
  const draw = () => {
    const list = ownColors();
    own.replaceChildren(...(list.length ? [h('div', { class: 'pop-title' }, T('Eigene Farben')), ownSwatches(cur, (c) => {
      if (!removing) return pick(c);
      store(ownColors().filter((x) => x !== c));
      (own.querySelector('.swatch') || add).focus();
    }, removing)] : []));
    toggle.hidden = !list.length;
    toggle.setAttribute('aria-pressed', String(removing));
    toggle.classList.toggle('primary', removing);
  };
  const add = h('button', { type: 'button', class: 'btn small', title: T('Die gewählte Farbe unter „Eigene Farben“ ablegen'), onclick: () => {
    if (/^(none|transparent)$/.test(cur || '')) return toast(T('„Transparent“ lässt sich nicht merken'));
    const c = HEX_COLOR.test(cur) ? cur : custom.value;
    const list = ownColors();
    if (list.includes(c)) return toast(T('Diese Farbe ist schon gemerkt'));
    if (list.length >= MAX_OWN_COLORS) return toast(T`Mehr als ${MAX_OWN_COLORS} eigene Farben sind nicht möglich`);
    store([...list, c]);
  } }, T('Merken'));
  // Nur Chrome, Edge und Opera kennen die Pipette, und nur über eine sichere Verbindung
  const dropper = !('EyeDropper' in window) ? null : h('button', { type: 'button', class: 'icon-btn', title: T('Farbe vom Bildschirm aufnehmen'), 'aria-label': T('Farbe vom Bildschirm aufnehmen'), html: ICONS.pipette, onclick: async () => {
    // Mit Esc abgebrochen: Es bleibt bei der bisherigen Farbe
    const hit = await new window.EyeDropper().open().catch(() => null);
    const c = String(hit?.sRGBHex || '').toLowerCase();
    if (!HEX_COLOR.test(c)) return;
    cur = custom.value = c;
    onPick(c);
    draw();
  } });
  draw();
  return h('div', { class: 'color-panel' }, h('div', { class: 'pop-title' }, title), swatchGrid(palette, color, pick), own,
    h('div', { class: 'custom-color' }, h('label', {}, T('Eigene Farbe '), custom), dropper, add, toggle), extra ? extra() : null);
}

// Schnellzugriff: zuletzt verwendet und Grundformen, alles andere liegt im Panel
function shapePopover(o, done) {
  const groups = [[T('Zuletzt verwendet'), (o.recentShapes || []).filter(shapeUsable)], [SHAPE_PACKS[0].name, SHAPE_PACKS[0].keys]].filter(([, keys]) => keys.length);
  return shapeMenu(groups.flatMap(([group, keys]) => [
    h('div', { class: 'pop-title' }, group),
    h('div', { class: 'shape-grid' }, keys.map((k) => h('button', {
      class: 'shape-btn' + (o.shape === k ? ' active' : ''), title: shapeName(k),
      html: shapePreview(k),
      onclick: () => { o.shape = k; done(); },
    }))),
  ]), (k) => { o.shape = k; done(); });
}

const NOTE_SHAPES = [['square', T('Quadratisch')], ['wide', T('Rechteckig')]];

function showFlyout(id, anchor) {
  const o = app.toolOpts;
  const done = () => {
    // Mit der Tastatur gewählt: Der Fokus kehrte auf den Knopf zurück, und Enter öffnete die Auswahl wieder, statt das Element anzulegen
    const byKey = createsAtCenter(id) && !!document.activeElement?.closest('.popover') && document.activeElement.matches(':focus-visible');
    saveToolOpts();
    closePop();
    syncToolButtons();
    if (byKey) document.activeElement?.blur();
  };
  let content;
  switch (id) {
    case 'sticky':
      content = h('div', {}, h('div', { class: 'pop-title' }, T('Farbe der Notiz')), swatchGrid(STICKY_COLORS, o.stickyColor, (c) => { o.stickyColor = c; done(); }), ownColorPicks(o.stickyColor, (c) => { o.stickyColor = c; done(); }),
        h('div', { class: 'pop-title' }, T('Form der Notiz')), h('div', { class: 'row note-shape' }, NOTE_SHAPES.map(([k, l]) => {
          const on = (o.stickyShape === 'wide' ? 'wide' : 'square') === k;
          return h('button', { type: 'button', class: 'btn small' + (on ? ' primary' : ''), 'aria-pressed': String(on), onclick: () => { o.stickyShape = k; done(); } }, l);
        })));
      break;
    case 'shape':
      content = shapePopover(o, done);
      break;
    case 'code':
      content = h('div', {}, h('div', { class: 'pop-title' }, T('Sprache für neue Code-Blöcke')), h('div', { class: 'lang-list' }, LANGUAGES.map(([k, l]) =>
        h('button', { class: 'btn small' + ((o.codeLang || 'js') === k ? ' primary' : ''), onclick: () => { o.codeLang = k; done(); } }, l))));
      break;
    case 'connector':
      content = h('div', {}, h('div', { class: 'pop-title' }, T('Linienart')), h('div', { class: 'row' }, [['curve', T('Kurve')], ['elbow', T('Gewinkelt')], ['straight', T('Gerade')]].map(([k, l]) =>
        h('button', { class: 'btn small' + (o.routing === k ? ' primary' : ''), onclick: () => { o.routing = k; done(); } }, l))));
      break;
    case 'pen':
    case 'highlighter': {
      const hl = id === 'highlighter';
      content = h('div', {}, h('div', { class: 'pop-title' }, hl ? T('Marker') : T('Stift')),
        swatchGrid(hl ? HL_COLORS : PEN_COLORS, hl ? o.hlColor : o.penColor, (c) => { if (hl) o.hlColor = c; else o.penColor = c; done(); }),
        ownColorPicks(hl ? o.hlColor : o.penColor, (c) => { if (hl) o.hlColor = c; else o.penColor = c; done(); }),
        hl ? null : h('div', { class: 'row', style: { marginTop: '8px' } }, [2, 3, 5, 8, 12].map((wd) => h('button', {
          class: 'width-btn' + (o.penWidth === wd ? ' active' : ''), title: wd + T(' px'),
          html: `<span style="width:${wd + 2}px;height:${wd + 2}px"></span>`, onclick: () => { o.penWidth = wd; done(); },
        }))));
      break;
    }
    case 'eraser': {
      const part = o.eraser === 'part';
      const pick = (patch) => {
        Object.assign(o, patch);
        syncEraserCursor();
        done();
      };
      content = h('div', {}, h('div', { class: 'pop-title' }, T('Radierer')),
        h('div', { class: 'row' }, [['stroke', T('Ganze Striche')], ['part', T('Nur Berührtes')]].map(([k, l]) =>
          h('button', { class: 'btn small' + ((part ? 'part' : 'stroke') === k ? ' primary' : ''), 'aria-pressed': String((part ? 'part' : 'stroke') === k), onclick: () => pick({ eraser: k }) }, l))),
        part ? h('div', { class: 'row', style: { marginTop: '8px' } }, ERASER_SIZES.map((s) => h('button', {
          class: 'width-btn' + ((o.eraserSize || 20) === s ? ' active' : ''), title: s + T(' px'), 'aria-label': s + T(' px'),
          html: `<span style="width:${Math.round(s / 4) + 3}px;height:${Math.round(s / 4) + 3}px"></span>`, onclick: () => pick({ eraserSize: s }),
        }))) : null);
      break;
    }
    case 'emoji':
      content = h('div', {}, h('div', { class: 'pop-title' }, T('Sticker')), h('div', { class: 'emoji-grid' }, EMOJIS.map((em) => h('button', { class: 'emoji-btn' + (!o.dot && o.emoji === em ? ' active' : ''), onclick: () => {
        o.emoji = em;
        o.dot = null;
        done();
      } }, em))));
      break;
  }
  if (id === 'text') content = h('div', {}, h('div', { class: 'pop-title' }, T('Neue Texte')));
  // Schriftgröße, eigenes Aussehen und gemerkte Voreinstellungen (tool-presets.js)
  app.emit('toolFlyout', id, content, () => {
    syncEraserCursor();
    done();
  });
  popover(anchor, content, { placement: 'right', onClose: id === 'shape' ? () => shapeMenuClosed(anchor) : undefined });
}

function syncToolButtons() {
  for (const b of document.querySelectorAll('#tools [data-tool]')) {
    b.classList.toggle('active', b.dataset.tool === app.tool);
    b.classList.toggle('held', b.dataset.tool === app.tool && !!app.toolHeld);
    b.setAttribute('aria-pressed', String(b.dataset.tool === app.tool));
    const id = b.dataset.tool;
    if (id === 'sticky') b.style.setProperty('--tool-accent', app.toolOpts.stickyColor);
    if (id === 'pen') b.style.setProperty('--tool-accent', app.toolOpts.penColor);
  }
  $('#tools-more')?.classList.toggle('active', !!document.querySelector('#tools [data-tool].folded.active'));
}

syncEraserCursor();

// Taste S: Wie beim Klick auf den Knopf geht es im Suchfeld weiter. R und O wählen ihre Form schon selbst.
app.on('shapeMenu', focusShapeSearch);

app.on('tool', (t) => {
  syncToolButtons();
  const b = document.querySelector(`#tools [data-tool="${t}"]`);
  // Text: Wer schreiben will, braucht kein Fenster davor. Die Vorgaben öffnet der zweite Klick aufs Werkzeug.
  if (b && hasFlyout(t) && t !== 'text' && !app.viewOnly) showFlyout(t, toolAnchor(b));
  else closePop();
});

/* ================================================================== */
/* Kontext-Werkzeugleiste                                              */
/* ================================================================== */

const ctxbar = $('#ctxbar');
let lastBrushClick = 0;
let ctxHidden = false;
// Geöffnete Zusatzzeile der Kontextleiste (Farbe oder Text) und die Elementart, für die sie gilt
let ctxSub = null, ctxSubFor = null;

function applySel(patch, filter) {
  act(() => {
    for (const el of selectedEls()) {
      if (filter && !filter(el)) continue;
      // Gesperrtes bleibt, auch wenn es mit freien Elementen ausgewählt ist
      if (isLocked(el)) continue;
      const p = typeof patch === 'function' ? patch(el) : patch;
      if (p) restyle(el, p);
    }
  });
  if (app.editing) layoutEditor();
  buildCtx();
}

// Beim Tippen bleibt der Fokus im Editor, die Einfügestelle also, wo sie ist. Eingabefelder (eigene Farbe) brauchen ihn selbst.
document.addEventListener('mousedown', (e) => {
  if (app.editing && e.target.closest?.('#ctxbar, .popover') && !e.target.closest('input, select, textarea')) e.preventDefault();
}, true);

// Was nicht den Text betrifft, beendet zuerst die Eingabe
const leavingEdit = (fn) => (...args) => {
  finishEdit();
  return fn(...args);
};

// Regler für die Auswahl (Deckkraft, Eckenradius). Ein Zug ist ein Schritt für Rückgängig. patch liefert die Änderung zum Reglerwert.
function sliderRow({ label, targets, value, min, max, step, unit, patch }) {
  const out = h('output', {}, value + unit);
  let open = false;
  const end = () => {
    if (!open) return;
    open = false;
    commit();
    buildCtx();
  };
  const range = h('input', {
    type: 'range', min, max, step, value, 'aria-label': label, 'aria-valuetext': value + unit,
    oninput: () => {
      const v = Number(range.value);
      out.textContent = v + unit;
      range.setAttribute('aria-valuetext', v + unit);
      if (!open) {
        open = true;
        begin();
        // Auch wenn das Fenster während des Ziehens zugeht, endet der Schritt
        document.addEventListener('pointerup', end, { once: true });
        document.addEventListener('pointercancel', end, { once: true });
      }
      for (const el of targets()) setEl({ ...el, ...patch(v) });
    },
    onchange: end, onblur: end,
  });
  return h('label', { class: 'opacity-row' }, label, range, out);
}

function opacityRow() {
  const targets = () => selectedEls().filter((e) => FADING.has(e.type) && !isLocked(e));
  return sliderRow({ label: T('Deckkraft'), targets, value: Math.round(alphaOf(targets()[0]) * 100), min: MIN_OPACITY * 100, max: 100, step: 5, unit: ' %', patch: (v) => ({ opacity: v < 100 ? v / 100 : undefined }) });
}

const roundable = (e) => e.type === 'shape' && ROUNDABLE.has(e.shape || 'rect');
const MAX_RADIUS = 500; // wie in lib/sanitize.js
function radiusRow() {
  const targets = () => selectedEls().filter((e) => roundable(e) && !isLocked(e));
  const list = targets(), value = Math.round(cornerRadius(list[0]));
  // Bis zur vollen Rundung der größten Form; kleinere sind dann schon ganz rund
  const max = Math.max(value, 1, Math.min(MAX_RADIUS, Math.ceil(Math.max(...list.map((e) => Math.min(e.w, e.h) / 2)))));
  return sliderRow({ label: T('Eckenradius'), targets, value, min: 0, max, step: 1, unit: ' px', patch: (v) => ({ radius: v }) });
}

const openSlider = (anchor, title, row) => {
  popover(anchor, h('div', {}, h('div', { class: 'pop-title' }, title), row()), { placement: 'top' });
  setTimeout(() => document.querySelector('.popover .opacity-row input')?.focus(), 0);
};

const openOpacity = (anchor) => openSlider(anchor, T('Deckkraft'), opacityRow);
const openRadius = (anchor) => openSlider(anchor, T('Eckenradius'), radiusRow);

const opacityBtn = () => actBtn('opacity', T('Deckkraft'), (e) => openOpacity(e.currentTarget));

function colorBtn(color, title, palette, onPick, { ring = false, mark = false, extra = null } = {}) {
  const b = h('button', { class: 'ctx-btn color-btn', title });
  b.append(h('span', { class: 'color-dot' + (ring ? ' ring' : '') + (mark ? ' mark' : '') + (color === 'transparent' ? ' transparent' : ''), style: ring ? { borderColor: color } : { background: color === 'transparent' ? '' : color } }));
  b.onclick = () => {
    popover(b, colorPanel(color, title, palette, onPick, extra), { placement: 'top' });
  };
  return b;
}

// Farbauswahl als Popover an einem beliebigen Anker (z. B. aus einem Menü heraus)
function colorBtnMenu(anchor, color, title, onPick) {
  setTimeout(() => popover(anchor, colorPanel(color, title, PALETTE, onPick), { placement: 'top' }), 0);
}

function selectBtn(value, options, title, onPick, width = 64) {
  const label = (options.find((o) => o[0] === value) || [value, String(value)])[1] || title;
  const b = h('button', { class: 'ctx-btn select-btn', title, style: { minWidth: width + 'px' } }, h('span', {}, label), h('span', { class: 'caret', html: ICONS.chevDown }));
  b.onclick = () => menu(b, options.map(([v, l]) => ({ label: l, checked: v === value, onClick: () => onPick(v) })), { placement: 'top' });
  return b;
}

function toggleBtn(icon, active, title, onClick) {
  return h('button', { class: 'ctx-btn' + (active ? ' active' : ''), title, html: ICONS[icon] || icon, onclick: onClick });
}

const actBtn = (icon, title, onClick, cls = '') => h('button', { class: 'ctx-btn ' + cls, title, html: ICONS[icon] || icon, onclick: onClick });
const sep = () => h('span', { class: 'ctx-sep' });

const FONT_SIZES = [[10, '10'], [12, '12'], [14, '14'], [16, '16'], [18, '18'], [20, '20'], [24, '24'], [28, '28'], [32, '32'], [40, '40'], [48, '48'], [64, '64'], [80, '80'], [96, '96'], [128, '128']];
// Textart: Überschriften gliedern das Board für Gliederung, Exporte und Bildschirmleser. Die Größe ist nur ein Vorschlag.
const HEADING_SIZES = [0, 48, 40, 32, 24, 20];
export const TEXT_KINDS = [[0, T('Normaler Text')], ...[1, 2, 3, 4, 5].map((n) => [n, T`Überschrift ${n}`])];
function asHeading(el, level) {
  if (level) return { level, fontSize: HEADING_SIZES[level], bold: true };
  const had = headingLevel(el);
  if (!had) return null;
  // Eine selbst gewählte Größe bleibt
  return { level: undefined, ...(el.fontSize === HEADING_SIZES[had] ? { fontSize: 24, bold: false } : {}) };
}
// „Auto“ passt die Schrift in den Rahmen ein. Der bekommt so viel Luft, dass eine Zeile dabei nicht kleiner wird.
const textSize = (el, v) => (v !== 'auto' ? { fontSize: v } : el.fontSize === 'auto' ? null : { fontSize: v, h: Math.max(el.h, Math.round((Number(el.fontSize) || 24) / 0.45) + 8) });
const FONT_NAMES = [['', T('Standard')], ['serif', T('Serifen')], ['mono', T('Schreibmaschine')]];
const fontBtn = (f) => selectBtn(fontOf(f), FONT_NAMES, T('Schriftart'), (v) => applySel({ font: v || undefined }), 76);
const ICON_STROKE = [[1, T('Fein')], [1.5, T('Dünn')], [2, T('Normal')], [2.5, T('Kräftig')], [3, T('Fett')]];
const STROKE_W = [[0, T('Ohne')], [1, T('1 px')], [2, T('2 px')], [3, T('3 px')], [4, T('4 px')], [6, T('6 px')], [8, T('8 px')], [12, T('12 px')]];

// Stets sichtbare Einstellungen je Elementart: Farbe und Text; bei mehreren Reglern öffnen sie eine Zusatzzeile
function styleControls(sel) {
  const types = new Set(sel.map((e) => e.type));
  const one = sel.length === 1 ? sel[0] : null;
  const only = types.size === 1 ? [...types][0] : null;
  const f = sel[0];
  const color = [], text = [], lead = [];
  const dashes = [[false, T('──── Durchgezogen')], [true, T('- - - Gestrichelt')], ['dotted', T('····· Gepunktet')]];
  if (only === 'sticky') {
    color.push(colorBtn(f.fill, T('Farbe'), STICKY_COLORS, (c) => applySel({ fill: c }), { extra: opacityRow }));
    text.push(textColorBtn(f, 'textColor', contrastText(f.fill)));
    text.push(selectBtn(f.fontSize ?? 'auto', [['auto', T('Auto')], ...FONT_SIZES], T('Schriftgröße'), (v) => applySel({ fontSize: v })));
    text.push(fontBtn(f), ...textStyleBtns(f), alignBtn(f.align || 'center'), valignBtn(f.valign || 'middle'));
  } else if (only === 'shape' && sel.every((e) => isIconKey(e.shape))) {
    // Symbole sind Linien: Sie haben keine Füllung und keinen Linienstil. 0,5 bis 4 zählen im Raster des Symbols.
    // Farbige Symbole (Kubernetes, eigene Pakete) behalten ihre Farben, Flächensymbole (Carbon) haben keine Linie
    const modes = new Set(sel.map((e) => iconMode(e.shape)));
    if (!modes.has('color')) color.push(colorBtn(f.stroke === 'none' ? '#1a1a1a' : f.stroke, modes.has('fill') && modes.size === 1 ? T('Symbolfarbe') : T('Linienfarbe'), PALETTE.slice(1), (c) => applySel({ stroke: c })));
    if (!modes.has('color') && !modes.has('fill')) color.push(selectBtn(f.strokeWidth ?? 2, ICON_STROKE, T('Linienstärke'), (v) => applySel({ strokeWidth: v }), 60));
    color.push(opacityBtn());
    text.push(textColorBtn(f, 'textColor'));
    text.push(selectBtn(f.fontSize ?? 14, [['auto', T('Auto')], ...FONT_SIZES], T('Schriftgröße'), (v) => applySel({ fontSize: v })));
    text.push(fontBtn(f), ...textStyleBtns(f), alignBtn(f.align || 'center'));
  } else if (only === 'shape') {
    color.push(colorBtn(f.fill, T('Füllfarbe'), PALETTE, (c) => applySel({ fill: c })));
    color.push(colorBtn(f.stroke === 'none' ? 'transparent' : f.stroke, T('Rahmenfarbe'), PALETTE, (c) => applySel({ stroke: c === 'transparent' ? 'none' : c, strokeWidth: c === 'transparent' ? 0 : f.strokeWidth || 2 }), { ring: true }));
    color.push(selectBtn(f.strokeWidth ?? 2, STROKE_W, T('Rahmenstärke'), (v) => applySel({ strokeWidth: v, stroke: v && f.stroke === 'none' ? '#1a1a1a' : f.stroke }), 60));
    color.push(selectBtn(f.dash || false, dashes, T('Linienstil'), (v) => applySel({ dash: v }), 46));
    color.push(opacityBtn());
    if (sel.every(roundable)) color.push(actBtn('radius', T('Eckenradius'), (e) => openRadius(e.currentTarget)));
    text.push(textColorBtn(f, 'textColor'));
    text.push(selectBtn(f.fontSize ?? 18, [['auto', T('Auto')], ...FONT_SIZES], T('Schriftgröße'), (v) => applySel({ fontSize: v })));
    text.push(fontBtn(f), ...textStyleBtns(f), alignBtn(f.align || 'center'), valignBtn(f.valign || 'middle'));
  } else if (only === 'text') {
    color.push(colorBtn(f.fill || 'transparent', T('Hintergrund'), PALETTE, (c) => applySel({ fill: c }), { extra: opacityRow }));
    text.push(selectBtn(headingLevel(f), TEXT_KINDS, T('Textart'), (v) => applySel((el) => asHeading(el, v)), 108));
    text.push(selectBtn(f.fontSize ?? 24, [['auto', T('Auto')], ...FONT_SIZES], T('Schriftgröße'), (v) => applySel((el) => textSize(el, v))));
    text.push(textColorBtn(f, 'color'));
    text.push(fontBtn(f), ...textStyleBtns(f), alignBtn(f.align || 'left'));
  } else if (only === 'connector') {
    color.push(colorBtn(f.stroke, T('Linienfarbe'), PALETTE.slice(1), (c) => applySel({ stroke: c })));
    color.push(selectBtn(f.strokeWidth || 2, STROKE_W.slice(1), T('Linienstärke'), (v) => applySel({ strokeWidth: v }), 60));
    color.push(selectBtn(f.dash || false, dashes, T('Linienstil'), (v) => applySel({ dash: v }), 46));
    if (one) text.push(actBtn('text', T('Beschriftung (Doppelklick auf die Linie)'), () => startEdit(one.id)));
  } else if (only === 'pen') {
    color.push(colorBtn(f.stroke, T('Farbe'), PALETTE.slice(1), (c) => applySel({ stroke: c })));
    color.push(selectBtn(f.strokeWidth, [[1, T('1 px')], [2, T('2 px')], [3, T('3 px')], [5, T('5 px')], [8, T('8 px')], [12, T('12 px')], [20, T('20 px')], [32, T('32 px')]], T('Stärke'), (v) => applySel({ strokeWidth: v }), 60));
    color.push(opacityBtn());
  } else if (only === 'frame') {
    color.push(colorBtn(f.fill || '#ffffff', T('Hintergrund'), PALETTE, (c) => applySel({ fill: c })));
    if (one) text.push(actBtn('text', T('Umbenennen'), () => startEdit(one.id)));
  } else if (only === 'card') {
    color.push(colorBtn(f.color || '#4262ff', T('Farbe'), PALETTE.slice(2), (c) => applySel({ color: c })));
    if (one) text.push(actBtn('text', T('Karte bearbeiten'), () => app.emit('editCard', one.id)));
  } else if (only === 'code') {
    text.push(selectBtn(f.lang || 'plain', LANGUAGES, T('Sprache'), (v) => applySel({ lang: v }), 120));
    text.push(toggleBtn('moon', f.theme !== 'light', T('Dunkles Farbschema'), () => applySel({ theme: f.theme === 'light' ? 'dark' : 'light' })));
    text.push(selectBtn(f.fontSize || 14, FONT_SIZES.slice(1, 8), T('Schriftgröße'), (v) => applySel({ fontSize: v })));
    text.push(toggleBtn('<b style="font-size:11px">1 2</b>', f.lineNumbers !== false, T('Zeilennummern'), () => applySel({ lineNumbers: f.lineNumbers === false })));
    if (one) text.push(actBtn('edit', T('Code bearbeiten (Enter)'), () => startEdit(one.id, { selectAll: false })));
  } else if (only === 'table' && one) {
    // Formatierung gilt für die ausgewählten Zellen – ohne Zellauswahl für die ganze Tabelle
    const rg = tableRange();
    const st = cellStyle(one, rg.r0, rg.c0);
    const colName = (c) => { let n = ''; c += 1; while (c > 0) { const m = (c - 1) % 26; n = String.fromCharCode(65 + m) + n; c = Math.floor((c - 1) / 26); } return n; };
    const where = rg.whole ? T('Ganze Tabelle') : rg.one ? T`Zelle ${colName(rg.c0)}${rg.r0 + 1}` : `${colName(rg.c0)}${rg.r0 + 1}:${colName(rg.c1)}${rg.r1 + 1}`;
    color.push(colorBtn(st.bg || 'transparent', T('Zellenfarbe'), PALETTE, (c) => formatCells({ bg: c === 'transparent' ? undefined : c })));
    lead.push(actBtn('borders', T('Rahmen der Zellen'), (e) => openCellBorders(e.currentTarget)));
    text.push(h('span', { class: 'ctx-label', title: T('Klick in die ausgewählte Tabelle wählt eine Zelle, Umschalt-Klick oder Umschalt+Pfeil einen Bereich') }, where));
    text.push(toggleBtn('bold', st.bold, T('Fett'), () => formatCells({ b: !st.bold })));
    text.push(toggleBtn('italic', st.italic, T('Kursiv'), () => formatCells({ i: !st.italic })));
    text.push(toggleBtn('underline', st.underline, T('Unterstrichen'), () => formatCells({ u: !st.underline })));
    text.push(toggleBtn('strike', st.strike, T('Durchgestrichen'), () => formatCells({ s: !st.strike })));
    text.push(selectBtn(st.align, [['left', T('⯇ Links')], ['center', T('≡ Mitte')], ['right', T('⯈ Rechts')]], T('Ausrichtung waagerecht'), (v) => formatCells({ al: v }), 74));
    text.push(selectBtn(st.valign, [['top', T('⯅ Oben')], ['middle', T('≡ Mitte')], ['bottom', T('⯆ Unten')]], T('Ausrichtung senkrecht'), (v) => formatCells({ va: v }), 74));
    text.push(selectBtn(st.size, FONT_SIZES.slice(0, 10), T('Schriftgröße'), (v) => formatCells({ fs: v })));
    text.push(colorBtn(st.color, T('Textfarbe'), PALETTE.slice(1), (c) => formatCells({ c })));
  } else if (only === 'emoji') {
    lead.push(actBtn('<span style="font-size:18px">' + esc(f.char) + '</span>', T('Sticker ändern'), (e) => {
      const b = e.currentTarget;
      popover(b, h('div', { class: 'emoji-grid' }, EMOJIS.map((em) => h('button', { class: 'emoji-btn', onclick: () => { applySel({ char: em }); closePop(); } }, em))), { placement: 'top' });
    }), opacityBtn());
  } else if (only === 'image') {
    lead.push(opacityBtn());
  }
  return { color, text, lead };
}

const BORDER_KINDS = [['solid', T('Durchgezogen')], ['dashed', T('Gestrichelt')], ['dotted', T('Gepunktet')], ['none', T('Ohne Linie')]];
// Rahmen der gewählten Zellen, ohne Zellauswahl der ganzen Tabelle
function openCellBorders(anchor) {
  const rg = tableRange();
  if (!rg) return;
  const st = rg.t.styles?.[rg.r0]?.[rg.c0] || {}, own = st.bc || st.bd;
  // Die Leiste baut sich nach jeder Änderung neu auf, dann fehlte der Knopf als Bezug
  const place = anchor.getBoundingClientRect();
  const at = { getBoundingClientRect: () => place, contains: () => false };
  const kinds = h('div', { class: 'row border-kinds' }, BORDER_KINDS.map(([k, l]) => {
    const on = !!own && (st.bd || 'solid') === k;
    return h('button', { type: 'button', class: 'btn small' + (on ? ' primary' : ''), 'aria-pressed': String(on), onclick: () => {
      formatCells({ bd: k });
      openCellBorders(at);
    } }, l);
  }));
  const reset = () => h('button', { type: 'button', class: 'btn small', onclick: () => {
    formatCells({ bc: undefined, bd: undefined });
    closePop();
  } }, T('Wie die Tabelle'));
  popover(at, h('div', { class: 'cell-borders' }, h('div', { class: 'pop-title' }, T('Strichart')), kinds,
    colorPanel(st.bc || rg.t.stroke || '#b9b9b9', T('Rahmenfarbe'), PALETTE.filter((c) => c !== 'transparent'), (c) => c !== 'transparent' && formatCells({ bc: c }), reset)), { placement: 'top' });
}

// Auswahl als Untermenü: Häkchen am aktuellen Wert
const pickItem = (label, icon, value, options, onPick) => ({ label, icon, items: () => options.map(([v, l]) => ({ label: l, checked: v === value, onClick: () => onPick(v) })) });

// Grundformen direkt, die übrigen Pakete als eigene Untermenüs: Über hundert Einträge liest niemand in einer Liste
function shapeChoices(current) {
  const name = (k) => SHAPES.find((x) => x[0] === k)?.[1] || k;
  const entry = (labels) => (k) => ({ label: labels?.[k] || name(k), checked: k === current, onClick: () => applySel({ shape: k, radius: undefined }) });
  const [basic, ...rest] = availablePacks().filter((p) => p.keys.length);
  return [...basic.keys.map(entry()), ...rest.map((p) => ({ label: p.name, items: () => p.keys.map(entry(p.labels?.())) }))];
}

function formatItems(sel, one, only, anchor) {
  const f = sel[0];
  const out = [];
  if (only === 'shape' && !sel.some((e) => isIconKey(e.shape))) out.push({ label: T('Form ändern'), icon: 'shape', items: () => shapeChoices(f.shape) });
  if (sel.every(roundable)) out.push({ label: T('Eckenradius …'), icon: 'radius', onClick: () => openRadius(anchor) });
  if (only === 'sticky') {
    out.push({ label: T('Form der Notiz'), icon: 'sticky', items: () => [
      ...NOTE_SHAPES.map(([k, l]) => ({ label: l, onClick: () => applySel((e) => noteFormat(e, k)) })),
      sel.length > 1 ? { label: T('Alle auf gleiche Größe'), icon: 'fit', onClick: () => matchSize('both') } : null,
    ].filter(Boolean) });
  }
  if (only === 'connector') {
    out.push(pickItem(T('Linienführung'), 'connector', f.routing || 'curve', [['curve', T('⤴ Kurve')], ['elbow', T('⌐ Gewinkelt')], ['straight', T('／ Gerade')]], (v) => applySel({ routing: v })));
    out.push(pickItem(T('Linienende am Anfang'), 'arrowStart', headType(f.arrowStart, 'none'), ARROW_HEADS, (v) => applySel({ arrowStart: v })));
    out.push(pickItem(T('Linienende am Ende'), 'arrowEnd', headType(f.arrowEnd, 'arrow'), ARROW_HEADS, (v) => applySel({ arrowEnd: v })));
  }
  if (only === 'frame' && one) {
    const sizes = { '16:9': [1280, 720], '4:3': [1024, 768], a4: [794, 1123], a4l: [1123, 794], letter: [816, 1056], letterl: [1056, 816], '1:1': [1000, 1000], phone: [390, 844], tablet: [768, 1024], tabletl: [1024, 768], desktop: [1440, 900] };
    const now = Object.keys(sizes).find((k) => sizes[k][0] === Math.round(f.w) && sizes[k][1] === Math.round(f.h)) || '';
    out.push(pickItem(T('Format'), 'frame', now, [['16:9', T('Präsentation 16:9')], ['4:3', T('Präsentation 4:3')], ['a4', T('A4 Hochformat')], ['a4l', T('A4 Querformat')], ['letter', T('Letter Hochformat')], ['letterl', T('Letter Querformat')], ['1:1', T('Quadrat')], ['phone', T('Smartphone')],
      ['tablet', T('Tablet Hochformat')], ['tabletl', T('Tablet Querformat')], ['desktop', T('Desktop')], ['free', T('Freie Größe …')]], (v) => {
      if (v === 'free') return openGeometry(anchor);
      const [w, hh] = sizes[v];
      applySel({ w, h: hh });
    }));
  }
  if (only === 'card') out.push(pickItem(T('Schriftart'), 'text', fontOf(f), FONT_NAMES, (v) => applySel({ font: v || undefined })));
  if (only === 'card') out.push(pickItem(T('Priorität'), 'chevUp', f.priority || '', [['', T('Ohne Priorität')], ...Object.entries(PRIORITIES).map(([k, p]) => [k, p.label])], (v) => applySel({ priority: v || undefined })));
  return out;
}

// Ändert nichts am Board: auch für Gesperrtes und für alle, die nur ansehen dürfen (table-view.js)
export const tableViewItem = (one) => ({ label: T('Tabellenansicht …'), icon: 'filter', onClick: () => app.emit('openTableView', one.id) });
const watchedTable = (sel) => (app.viewOnly && sel.length === 1 && sel[0].type === 'table' && !sel[0].hidden ? sel[0] : null);

function tableItems(one, anchor) {
  const rg = tableRange();
  return [
    { label: T('Berechnen'), icon: 'sigma', items: () => [
      [T('SUMME'), T('Summe')], [T('MITTELWERT'), T('Mittelwert')], [T('ANZAHL'), T('Anzahl')], ['MIN', T('Kleinster Wert')], ['MAX', T('Größter Wert')],
    ].map(([name, label]) => ({ label, onClick: () => tableAggregate(name) })).concat(['-', { label: T('Formeln: Zelle mit = beginnen, z. B. =B2*C2'), disabled: true }]) },
    rg.whole
      ? { label: T('Spalten einrichten'), icon: 'settings', items: () => Array.from({ length: globalThis.TableOps.size(one).cols }, (_, c) => ({ label: columnTitle(one, c), hint: columnType(one, c), items: () => columnItems(getEl(one.id) || one, c) })) }
      : rg.c0 === rg.c1 || rg.one ? { label: T`Spalte „${columnTitle(one, rg.c0)}“`, icon: 'settings', items: () => columnItems(getEl(one.id) || one, rg.c0) } : null,
    { label: T('Zeilen ordnen …'), icon: 'sort', onClick: () => openRowOrder(one.id, rg.whole ? 0 : rg.c0) },
    rg.whole || rg.one ? null : { label: T('Zellen verbinden'), icon: 'mergeCells', onClick: mergeCells },
    mergedInRange().length ? { label: T('Verbundene Zellen trennen'), icon: 'splitCells', onClick: splitCells } : null,
    { label: T('Rahmen der Zellen …'), icon: 'borders', onClick: () => setTimeout(() => openCellBorders(anchor), 0) },
    { label: T('Zeilen & Spalten'), icon: 'table', items: () => [
      { header: rg.whole ? T('Am Ende der Tabelle') : T('An der Auswahl') },
      rg.whole ? null : { label: T('Zeile oberhalb einfügen'), icon: 'plus', onClick: () => tableAction('rowAbove') },
      { label: rg.whole ? T('Zeile anhängen') : T('Zeile unterhalb einfügen'), icon: 'plus', onClick: () => tableAction('rowBelow') },
      rg.whole ? null : { label: T('Spalte links einfügen'), icon: 'plus', onClick: () => tableAction('colLeft') },
      { label: rg.whole ? T('Spalte anhängen') : T('Spalte rechts einfügen'), icon: 'plus', onClick: () => tableAction('colRight') },
      '-',
      rg.whole ? null : { label: rg.r0 === rg.r1 ? T('Zeile löschen') : T`${rg.r1 - rg.r0 + 1} Zeilen löschen`, icon: 'trash', danger: true, onClick: () => tableAction('deleteRows') },
      rg.whole ? null : { label: rg.c0 === rg.c1 ? T('Spalte löschen') : T`${rg.c1 - rg.c0 + 1} Spalten löschen`, icon: 'trash', danger: true, onClick: () => tableAction('deleteCols') },
      { label: T('Inhalt leeren'), icon: 'close', onClick: () => tableAction('clear') },
      { label: T('Formatierung entfernen'), icon: 'undo', onClick: () => tableAction('clearFormat') },
      '-',
      { label: T('Spaltenbreiten angleichen'), icon: 'distH', onClick: () => tableAction('equalCols') },
      { label: T('Zeilenhöhen angleichen'), icon: 'distV', onClick: () => tableAction('equalRows') },
      { label: one.header !== false ? T('Kopfzeile ausschalten') : T('Kopfzeile einschalten'), icon: 'table', onClick: () => applySel({ header: one.header === false }) },
      { label: T('Farbe der Kopfzeile …'), icon: 'table', onClick: () => colorBtnMenu(anchor, one.headerFill || '#eef1ff', T('Kopfzeile'), (c) => applySel({ headerFill: c === 'transparent' ? '#ffffff' : c })) },
      { label: T('Farbe der Linien …'), icon: 'table', onClick: () => colorBtnMenu(anchor, one.stroke || '#b9b9b9', T('Linien'), (c) => applySel({ stroke: c === 'transparent' ? '#ffffff' : c })) },
    ] },
  ];
}

function connectorItem(one) {
  return { label: T('Verlauf & Andocken'), icon: 'more', items: () => [
    { header: T('Verlauf') },
    { label: T('Knickpunkte entfernen (Pfad zurücksetzen)'), icon: 'undo', disabled: !waypointsOf(one).length, onClick: () => applySel({ waypoints: [] }) },
    { label: T('Beschriftung in die Mitte'), icon: 'text', disabled: one.labelPos == null || one.labelPos === 0.5, onClick: () => applySel({ labelPos: 0.5 }) },
    { label: T('Richtung umkehren'), icon: 'arrowEnd', onClick: () => applySel((c) => ({ from: c.to, to: c.from, arrowStart: headType(c.arrowEnd, 'arrow'), arrowEnd: headType(c.arrowStart, 'none'), waypoints: waypointsOf(c).reverse(), labelPos: c.labelPos == null ? undefined : 1 - Number(c.labelPos) })) },
    '-',
    { header: T('Andocken') },
    { label: T('Beide Enden automatisch andocken'), icon: 'fit', disabled: !(one.from.id || one.to.id), onClick: () => applySel((c) => ({ from: c.from.id ? { id: c.from.id } : c.from, to: c.to.id ? { id: c.to.id } : c.to })) },
  ] };
}

function alignItem() {
  return { label: T('Ausrichten & Verteilen'), icon: 'alignLeft', items: () => [
    { label: T('Links ausrichten'), icon: 'alignLeft', onClick: () => alignSel('left') },
    { label: T('Horizontal zentrieren'), icon: 'alignCenterH', onClick: () => alignSel('centerH') },
    { label: T('Rechts ausrichten'), icon: 'alignRight', onClick: () => alignSel('right') },
    { label: T('Oben ausrichten'), icon: 'alignTop', onClick: () => alignSel('top') },
    { label: T('Vertikal zentrieren'), icon: 'alignMiddle', onClick: () => alignSel('middle') },
    { label: T('Unten ausrichten'), icon: 'alignBottom', onClick: () => alignSel('bottom') },
    '-',
    { label: T('Horizontal verteilen (gleiche Abstände)'), icon: 'distH', onClick: () => distributeSel('h') },
    { label: T('Vertikal verteilen (gleiche Abstände)'), icon: 'distV', onClick: () => distributeSel('v') },
    { label: T('Lückenlos nebeneinander'), icon: 'distH', onClick: () => packSel('h', 0) },
    { label: T('Lückenlos untereinander'), icon: 'distV', onClick: () => packSel('v', 0) },
    { label: T('Mit festem Abstand anordnen …'), icon: 'distH', onClick: () => packWithGap() },
    { label: T('Als Raster anordnen'), icon: 'grid', onClick: () => arrangeGrid() },
    '-',
    { header: T('Größe angleichen (an das zuerst ausgewählte Element)') },
    { label: T('Gleiche Breite'), icon: 'alignCenterH', onClick: () => matchSize('w') },
    { label: T('Gleiche Höhe'), icon: 'alignMiddle', onClick: () => matchSize('h') },
    { label: T('Gleiche Größe'), icon: 'fit', onClick: () => matchSize('both') },
    { label: T`Position & Größe am Raster (${gridSize()} px) ausrichten`, icon: 'grid', onClick: () => snapSelToGrid() },
  ] };
}

// Erweiterungen anderer Module: { label, icon, group, primary, onClick(anker) }
function selectionExtras(sel) {
  const types = new Set(sel.map((e) => e.type));
  const list = [];
  app.emit('ctxItems', list, sel, { locked: sel.every((e) => isLocked(e)), one: sel.length === 1 ? sel[0] : null, only: types.size === 1 ? [...types][0] : null });
  return list;
}

const cutSelection = () => document.execCommand('cut');
const copySelection = () => document.execCommand('copy');

// Status eines Frames: ein Etikett neben dem Titel, für alle sichtbar
function stageItems(list) {
  const all = list.filter(canHideSlide), cur = all.every((f) => f.stage === all[0].stage) ? all[0].stage || null : undefined;
  return [[null, T('Kein Status')], ...Object.entries(STATUS).map(([v, [label]]) => [v, label])].map(([v, label]) => ({
    label: (v === cur ? '✓ ' : '') + label, onClick: () => act(() => {
      for (const f of all) {
        const now = getEl(f.id);
        if (now && canHideSlide(now)) setEl({ ...now, stage: v || undefined });
      }
    }),
  }));
}

// Verbindungen eines Elements als Liste (connection-list.js)
const connectionItem = (sel, folds) => (sel.length === 1 && sel[0].type !== 'connector' && sel[0].type !== 'comment'
  ? { label: T('Verbindungen anzeigen …'), icon: 'connector', hint: folds ? T('Strg+Umschalt+.') : T('Strg+.'), onClick: () => app.emit('openConnections', sel[0].id) } : null);

// Gemeinsamer Aufbau von „Mehr“ in der Kontextleiste, Rechtsklickmenü und Befehlssuche.
// bar: Was in der Leiste schon sichtbar ist, steht nicht noch einmal im Menü. at: Stelle des Rechtsklicks.
function selectionMenu(anchor, { bar = false, at = null } = {}) {
  const sel = selectedEls();
  const types = new Set(sel.map((e) => e.type));
  const one = sel.length === 1 ? sel[0] : null;
  const only = types.size === 1 ? [...types][0] : null;
  const locked = sel.every((e) => isLocked(e));
  const free = !locked;
  const extras = selectionExtras(sel).map((it) => ({ ...it, onClick: () => it.onClick(anchor) }));
  const group = (name) => extras.filter((it) => (it.group || 'actions') === name);
  const typed = [];
  if (free && only === 'frame' && one) typed.push({ label: T('Ab hier präsentieren'), icon: 'present', onClick: () => app.emit('present', one.id) });
  if (only === 'frame' && one && !app.viewOnly) typed.push({ label: T('Sprechernotizen …'), icon: 'file', onClick: () => editNotes(one.id) });
  if (only === 'frame' && sel.some(canHideSlide)) {
    const off = sel.filter(canHideSlide).every((f) => f.slideOff);
    typed.push({ label: off ? (one ? T('Folie einblenden') : T('Folien einblenden')) : one ? T('Folie ausblenden') : T('Folien ausblenden'), icon: 'eyeOff', onClick: () => setSlideOff(sel, !off) });
  }
  if (only === 'frame' && sel.some(canHideSlide)) typed.push({ label: T('Status …'), icon: 'check', items: () => stageItems(sel) });
  if (one && isStartFrame(one) && mayStartView()) typed.push(startFrameItem(one));
  if (free && only === 'card') typed.push({ label: one ? T('Schätzrunde starten') : T`Schätzrunde für ${sel.length} Karten starten`, icon: 'poker', onClick: () => app.emit('startEstimation', sel.map((e) => e.id)) });
  if (free && only === 'code' && one && app.canCopy) typed.push({ label: T('Code kopieren'), icon: 'copy', onClick: () => copyText(one.text || '', T('Code kopiert')) });
  if (free && only === 'table' && one) typed.push(...tableItems(one, anchor));
  if (only === 'table' && one) typed.push(tableViewItem(one));
  if (free && only === 'connector' && one) typed.push(connectorItem(one));
  if (free && only === 'image' && one && app.canCopy) typed.push({ label: T('Bild herunterladen'), icon: 'download', onClick: () => download(imageName(one.name, one.src), one.src) });
  if (free && one && (only === 'image' || only === 'file')) typed.push({ label: one.alt ? T('Bildbeschreibung ändern …') : T('Bildbeschreibung hinzufügen …'), icon: 'edit', onClick: () => editAltText(one.id) });
  const grouped = sel.some((e) => e.groupId);
  const fmt = sel.some(canCopyFormat);
  const sizeable = free && sel.some((e) => e.type !== 'connector' && e.type !== 'comment');
  const canPaste = !!navigator.clipboard?.readText;
  const allLocked = sel.every((x) => x.locked);
  const modLocked = sel.every((e) => e.modLock);
  const turnable = free && rotatableSel(sel);
  const foldable = sel.filter((e) => hasMindKids(e) && !isLocked(e));
  const folded = foldable.length && foldable.every((e) => e.collapsed === true);
  const wordLinks = [...new Set((one?.runs || []).map((r) => r.l).filter(Boolean))].slice(0, 5);
  return tidyMenu([
    { header: T('Bearbeiten') },
    !bar && one && ((one.type === 'card' && !isLocked(one)) || (canEdit(one) && one.type !== 'doc')) ? { label: T('Text bearbeiten'), icon: 'edit', hint: T('Enter'), onClick: () => startEdit(one.id, { selectAll: false }) } : null,
    { label: T('Kopieren'), icon: 'copy', hint: T('Strg+C'), onClick: copySelection },
    free ? { label: T('Ausschneiden'), icon: 'cut', hint: T('Strg+X'), onClick: cutSelection } : null,
    at && canPaste ? { label: T('Einfügen'), icon: 'paste', hint: T('Strg+V'), onClick: () => pasteFromClipboard(at) } : null,
    free ? { label: T('Duplizieren'), icon: 'copy', hint: T('Strg+D'), onClick: () => duplicateEls(collectForCopy([...app.sel])) } : null,
    at ? { label: uploadLabel(), icon: 'image', onClick: () => pickFile(at) } : null,
    { header: T('Aktionen') },
    one?.linkTo ? { label: T('Zum verlinkten Element springen'), icon: 'link', onClick: () => app.emit('followLink', one.linkTo, one.id) }
      : one && safeLink(one.link) ? { label: T('Link öffnen'), icon: 'link', onClick: () => openLink(safeLink(one.link)) } : null,
    ...wordLinks.map((l) => ({ label: T`Öffnen: ${l.replace(/^(https?:\/\/|mailto:)/i, '').slice(0, 40)}`, icon: 'link', onClick: () => app.emit('openWordLink', l, one.id) })),
    ...typed,
    connectionItem(sel, foldable.length > 0),
    foldable.length ? { label: folded ? T('Ast ausklappen') : T('Ast einklappen'), icon: folded ? 'plus' : 'minus', hint: T('Strg+.'), onClick: () => toggleFold(foldable.map((e) => e.id)) } : null,
    ...group('actions'),
    { header: T('Anordnen') },
    free ? { label: T('In den Vordergrund'), icon: 'front', hint: T('Strg+]'), onClick: bringToFront } : null,
    free ? { label: T('Eine Ebene nach vorn'), icon: 'front', hint: T('Bild↑'), onClick: () => stepLayer(1) } : null,
    free ? { label: T('Eine Ebene nach hinten'), icon: 'back', hint: T('Bild↓'), onClick: () => stepLayer(-1) } : null,
    free ? { label: T('In den Hintergrund'), icon: 'back', hint: T('Strg+['), onClick: sendToBack } : null,
    free && sel.length > 1 && !grouped ? { label: T('Gruppieren'), icon: 'group', hint: T('Strg+G'), onClick: groupSel } : null,
    free && grouped ? { label: T('Gruppierung aufheben'), icon: 'group', hint: T('Strg+Umschalt+G'), onClick: ungroupSel } : null,
    free && sel.length > 1 ? alignItem() : null,
    turnable ? { label: T('Um 90° drehen'), icon: 'rotate', onClick: () => rotateSel(90) } : null,
    turnable && sel.some((e) => rotOf(e)) ? { label: T('Drehung zurücksetzen'), icon: 'rotate', onClick: () => rotateSel(0, { reset: true }) } : null,
    free && types.has('sticky') && sel.length > 1 ? { label: T('Notizen gruppieren'), icon: 'cluster', items: () => [
      { label: T('Nach Farbe'), icon: 'cluster', onClick: () => clusterNotes('color') },
      { label: T('Nach Schlagwort'), icon: 'tag', onClick: () => clusterNotes('tag') },
      { label: T('Nach Autor'), icon: 'users', onClick: () => clusterNotes('author') },
    ] } : null,
    ...group('arrange'),
    { label: T('Auswahl einpassen'), icon: 'fit', hint: T('Umschalt+2'), onClick: () => fitTo(selectionBounds(), { maxZ: 2 }) },
    { header: T('Format') },
    ...(free ? formatItems(sel, one, only, anchor) : []),
    free && sel.some((e) => FADING.has(e.type)) ? { label: T('Deckkraft …'), icon: 'opacity', onClick: () => openOpacity(anchor) } : null,
    fmt ? { label: T('Format übertragen'), icon: 'brush', onClick: () => startBrush(false) } : null,
    fmt ? { label: T('Format mehrfach übertragen'), icon: 'brush', onClick: () => startBrush(true) } : null,
    fmt ? { label: T('Format kopieren'), icon: 'brush', hint: T('Strg+Alt+C'), onClick: () => copyFormat() && toast(T('Format kopiert')) } : null,
    hasCopiedFormat() ? { label: T('Format einfügen'), icon: 'brush', hint: T('Strg+Alt+V'), onClick: pasteFormat } : null,
    ...group('format'),
    { header: T('Größe') },
    sizeable ? { label: T('Position und Größe …'), icon: 'fit', onClick: () => openGeometry(anchor) } : null,
    free ? { label: T('Größe kopieren'), icon: 'copy', onClick: copySize } : null,
    free && hasCopiedSize() ? { label: T('Größe übernehmen'), icon: 'fit', items: () => [
      { label: T('Breite und Höhe'), icon: 'fit', onClick: () => pasteSize('both') },
      { label: T('Nur Breite'), icon: 'alignCenterH', onClick: () => pasteSize('w') },
      { label: T('Nur Höhe'), icon: 'alignMiddle', onClick: () => pasteSize('h') },
    ] } : null,
    { header: T('Sperren') },
    !bar ? { label: allLocked ? T('Entsperren') : T('Sperren'), icon: allLocked ? 'unlock' : 'lock', hint: T('Strg+L'), onClick: toggleLock } : null,
    { label: sel.every((x) => x.locked === 'text') ? T('Fixierung lösen') : T('Position fixieren (Text bleibt bearbeitbar)'), icon: 'lock', onClick: togglePin },
    app.isFacilitator && sel.some((e) => e.type !== 'comment') ? { label: modLocked ? T('Für Teilnehmende freigeben') : T('Für Teilnehmende sperren'), icon: 'shield', onClick: toggleModLock } : null,
    { header: T('Zusammenarbeit') },
    !bar && at ? { label: T('Kommentar hinzufügen'), icon: 'comment', onClick: () => newComment(at) } : null,
    ...group('collab'),
    one ? { label: T('Link zu diesem Element kopieren'), icon: 'link', onClick: copyElementLink } : null,
    { header: T('Exportieren') },
    ...(app.canCopy ? [{ label: T('Als Bild kopieren'), icon: 'image', onClick: copyAsImage },
    { label: T('Als Text kopieren'), icon: 'text', onClick: copyAsText },
    { label: T('Als PNG exportieren'), icon: 'download', onClick: () => exportPng(true) },
    only === 'frame' && chosenFrames().length ? { label: one ? T('Frame als PDF') : T('Frames als PDF'), icon: 'present', onClick: () => exportFrames('pdf') } : null,
    only === 'frame' && chosenFrames().length ? { label: one ? T('Frame als PNG') : T('Frames als PNG (je Frame eine Datei)'), icon: 'image', onClick: () => exportFrames('png') } : null,
    only === 'frame' || sel.some(isBpmnShape) ? { label: T('Auswahl als BPMN-Datei'), icon: 'diagram', onClick: () => exportBpmn(true) } : null,
    one && only === 'table' ? { label: T('Tabelle als CSV exportieren'), icon: 'table', onClick: () => exportTableCsv(one.id) } : { label: T('Als CSV exportieren'), icon: 'table', onClick: () => exportCsv(true) },
    app.guest ? null : { label: T('Als Vorlage speichern …'), icon: 'template', onClick: () => app.emit('saveTemplate', true) }] : []),
    '-',
    free ? { label: T('Löschen'), icon: 'trash', hint: T('Entf'), danger: true, onClick: deleteSelection } : null,
    sel.some((x) => x.type === 'frame') ? { label: T('Frame samt Inhalt löschen'), icon: 'trash', danger: true, onClick: deleteFramesWithContent } : null,
  ]);
}

// Alternativtext für Bilder und Dateivorschauen: Bildschirmleser lesen ihn vor, Exporte (SVG, PowerPoint) nehmen ihn mit
export async function editAltText(id) {
  const el = getEl(id);
  if (!el) return;
  const v = await promptDialog(T('Bildbeschreibung'), T('Was zeigt das Bild? Bildschirmleser lesen die Beschreibung vor, Exporte nehmen sie mit. Leer lassen zum Entfernen.'), el.alt || '', { max: MAX_ALT });
  const cur = getEl(id);
  if (v === null || !cur || app.viewOnly || isLocked(cur) || cur.hidden) return;
  const alt = v.replace(/\s+/g, ' ').trim().slice(0, MAX_ALT);
  if (alt === (cur.alt || '')) return;
  act(() => setEl({ ...cur, alt: alt || undefined }));
}

// Für die Befehlssuche: Auch was nur in „Mehr“ steht, muss sich finden lassen
export function selectionCommands() {
  const watched = watchedTable(selectedEls());
  if (watched) return [tableViewItem(watched)];
  if (app.viewOnly || !app.sel.size) return [];
  return selectionMenu(ctxbar.querySelector('[data-more]') || ctxbar);
}

export function buildCtx() {
  // Nach dem Neuaufbau bleibt der Tastaturfokus auf demselben Knopf
  const focused = ctxbar.contains(document.activeElement) ? document.activeElement.title : null;
  ctxbar.innerHTML = '';
  const sel = selectedEls();
  // Beiträge: nur Farbe, Text und Löschen der eigenen Notizen
  const watched = app.tool === 'select' && watchedTable(sel);
  if (watched) {
    const it = tableViewItem(watched);
    ctxbar.append(h('div', { class: 'ctx-row' }, actBtn(it.icon, it.label, it.onClick)));
    ctxbar.classList.remove('hidden');
    if (focused) ctxbar.querySelector('button').focus();
    return positionCtx();
  }
  const notes = app.viewOnly && sel.length > 0 && sel.every(ownNote);
  if (!sel.length || (app.viewOnly && !notes) || app.tool !== 'select') {
    ctxbar.classList.add('hidden');
    return;
  }
  const types = new Set(sel.map((e) => e.type));
  const one = sel.length === 1 ? sel[0] : null;
  const only = types.size === 1 ? [...types][0] : null;
  const locked = sel.every((e) => isLocked(e));
  if (ctxSubFor !== only) {
    ctxSubFor = only;
    ctxSub = null;
  }
  const items = [];
  const groups = locked ? { color: [], text: [], lead: [] } : styleControls(sel);
  // Ein einzelner Regler steht direkt in der Leiste, mehrere öffnen eine Zusatzzeile
  const groupBtn = (kind, icon, title, list) => {
    if (list.length < 2) return items.push(...list);
    const b = toggleBtn(icon, ctxSub === kind, title, () => {
      ctxSub = ctxSub === kind ? null : kind;
      buildCtx();
    });
    b.setAttribute('aria-expanded', String(ctxSub === kind));
    items.push(b);
  };
  items.push(...groups.lead);
  groupBtn('color', 'palette', T('Farbe'), groups.color);
  groupBtn('text', 'text', T('Text'), groups.text);
  if (one && !locked && !notes && ['sticky', 'shape', 'text', 'card', 'image', 'emoji', 'frame', 'code'].includes(one.type)) {
    const to = one.linkTo && getEl(one.linkTo);
    const where = one.linkTo ? (to && !to.hidden ? linkName(to) || elementLabel(to) : T('Ziel nicht verfügbar')) : one.link;
    const words = wordStyle();
    if (words) items.push(toggleBtn('link', !!words.link, words.link ? T('Link: ') + words.link : T('Link für markierte Wörter'), () => app.emit('editLink', one.id)));
    else items.push(toggleBtn('link', !!where, where ? T('Link: ') + where : T('Link hinzufügen'), () => app.emit('editLink', one.id)));
  }
  if (items.length) items.push(sep());
  // notes: auch für Gäste, die nur eigene Notizen schreiben
  for (const it of selectionExtras(sel).filter((x) => (notes ? x.notes : x.primary))) items.push(actBtn(it.icon, it.label, leavingEdit((e) => it.onClick(e.currentTarget))));
  // Läuft die Formatübertragung, muss sie sich auch wieder beenden lassen
  if (app.brushing) {
    const brush = actBtn('brush', T('Format übertragen beenden (Esc)'), leavingEdit(stopBrush), 'active');
    brush.setAttribute('aria-pressed', 'true');
    items.push(brush);
  }
  if (!locked) {
    items.push(actBtn('comment', T('Kommentieren'), leavingEdit(() => {
      const b = selectionBounds();
      newComment({ x: b.x + b.w, y: b.y }, app.sel.size === 1 ? [...app.sel][0] : null);
    })));
  }
  const modLocked = sel.every((e) => e.modLock);
  if (!(modLocked && !app.isFacilitator) && !notes && !sel.every(reviewLocked)) {
    const own = sel.every((e) => e.locked);
    items.push(toggleBtn(own ? 'lock' : 'unlock', own, own ? T('Entsperren (Strg+L)') : T('Sperren (Strg+L)'), leavingEdit(toggleLock)));
  }
  if (!notes) {
    const more = actBtn('more', T('Mehr'), leavingEdit(() => menu(more, selectionMenu(more, { bar: true }), { placement: 'top' })));
    more.dataset.more = '1';
    items.push(more);
  }
  if (!locked) items.push(actBtn('trash', T('Löschen (Entf)'), leavingEdit(deleteSelection)));
  ctxbar.append(h('div', { class: 'ctx-row' }, items));
  const sub = ctxSub === 'color' ? groups.color : ctxSub === 'text' ? groups.text : [];
  if (sub.length > 1) ctxbar.append(h('div', { class: 'ctx-row ctx-sub' }, sub));
  ctxbar.classList.remove('hidden');
  if (focused) [...ctxbar.querySelectorAll('button')].find((b) => b.title === focused)?.focus();
  positionCtx();
}

// Exakte Position und Größe eingeben (bei Mehrfachauswahl: X/Y der Auswahl, B/H für jedes Element)
function openGeometry(anchor) {
  const sel = selectedEls().filter((e) => e.type !== 'connector' && e.type !== 'comment');
  const b = selectionBounds();
  const multi = sel.length > 1;
  const sameW = sel.every((e) => Math.round(e.w) === Math.round(sel[0].w)), sameH = sel.every((e) => Math.round(e.h) === Math.round(sel[0].h));
  // Nur Felder, die tatsächlich geändert wurden, werden übernommen
  const num = (v, ph) => {
    const inp = h('input', { type: 'number', step: 'any', value: v === '' ? '' : Math.round(v * 100) / 100, placeholder: ph, class: 'geo-input' });
    inp.addEventListener('input', () => (inp.dataset.dirty = '1'));
    return inp;
  };
  const ix = num(b.x), iy = num(b.y);
  const iw = num(multi ? (sameW ? sel[0].w : '') : sel[0].w, multi ? T('verschieden') : '');
  const ih = num(multi ? (sameH ? sel[0].h : '') : sel[0].h, multi ? T('verschieden') : '');
  // Drehung in Grad, nur wenn sich etwas in der Auswahl drehen lässt
  const turnable = sel.filter((e) => ROTATABLE.has(e.type) && !isLocked(e));
  const sameR = turnable.every((e) => rotOf(e) === rotOf(turnable[0]));
  const ir = turnable.length ? num(sameR ? rotOf(turnable[0]) : '', sameR ? '' : T('verschieden')) : null;
  const ratio = h('input', { type: 'checkbox' });
  const MAX = 1e6;
  const apply = () => {
    const val = (inp) => (inp.dataset.dirty && inp.value !== '' ? Number(inp.value) : NaN);
    const vals = { x: val(ix), y: val(iy), w: val(iw), h: val(ih) };
    for (const [k, v] of Object.entries(vals)) {
      if (Number.isNaN(v)) continue;
      if (!Number.isFinite(v) || Math.abs(v) > MAX) return toast(T('Bitte Werte bis ') + MAX.toLocaleString(LOCALE) + T(' eingeben')), false;
      if ((k === 'w' || k === 'h') && v < 1) return toast(T('Breite und Höhe müssen mindestens 1 sein')), false;
    }
    const rv = ir ? val(ir) : NaN;
    if (ir && !Number.isNaN(rv) && !Number.isFinite(rv)) return toast(T('Bitte einen Winkel in Grad eingeben')), false;
    // Erst drehen: X/Y beziehen sich auf die Hülle der gedrehten Auswahl
    act(() => {
      if (ir && !Number.isNaN(rv)) setRotation(rv);
      setGeometry({ ...vals, keepRatio: ratio.checked });
    });
    buildCtx();
    return true;
  };
  const form = h('form', { class: 'geo-form', onsubmit: (e) => { e.preventDefault(); if (apply()) closePop(); } },
    h('div', { class: 'pop-title' }, multi ? T`Position und Größe (${sel.length} Elemente)` : T('Position und Größe')),
    h('div', { class: 'geo-grid' }, h('label', {}, 'X', ix), h('label', {}, 'Y', iy), h('label', {}, T('Breite'), iw), h('label', {}, T('Höhe'), ih),
      ir ? h('label', {}, T('Drehung (°)'), ir) : null),
    h('label', { class: 'check' }, ratio, T('Seitenverhältnis beibehalten')),
    multi ? h('p', { class: 'muted small' }, T('X/Y verschieben die ganze Auswahl; Breite/Höhe gelten für jedes Element.')) : null,
    h('div', { class: 'row' }, h('button', { type: 'submit', class: 'btn primary small' }, T('Übernehmen'))));
  form.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') closePop();
  });
  popover(anchor, form, { placement: 'top' });
  setTimeout(() => iw.focus(), 0);
}

async function packWithGap() {
  const v = await promptDialog(T('Mit festem Abstand anordnen'), T('Abstand in Pixeln (Richtung wird aus der Anordnung erkannt)'), '20');
  if (v === null) return;
  const gap = Number(String(v).replace(',', '.')) || 0; // negativ = überlappend
  const b = selectionBounds();
  packSel(b.w >= b.h ? 'h' : 'v', gap);
}

// Sind beim Schreiben Wörter markiert, gelten Schnitt, Farbe und Textmarker nur für sie, sonst für den ganzen Text
function textStyleBtns(f) {
  const words = wordStyle();
  const now = words || f;
  const btn = (prop, short, title) => toggleBtn(prop, now[prop], title, () => formatWords({ [short]: !now[prop] }) || applySel({ [prop]: !f[prop] }));
  const marked = words ? words.mark : f.runs?.length === 1 && f.runs[0].h && f.runs[0].e - f.runs[0].s === String(f.text || '').length ? f.runs[0].h : undefined;
  return [
    btn('bold', 'b', T('Fett')), btn('italic', 'i', T('Kursiv')), btn('underline', 'u', T('Unterstrichen')), btn('strike', 'x', T('Durchgestrichen')),
    ...(f.type === 'shape' && sectionedText(f.shape) ? [] : [colorBtn(marked || 'transparent', T('Textmarker'), MARKERS, (c) => {
      const color = c === 'transparent' ? null : c;
      return formatWords({ h: color }) || markWhole(color);
    }, { mark: true })]),
  ];
}

const MARKERS = ['transparent', '#ffec99', '#b2f2bb', '#a5d8ff', '#fcc2d7', '#ffd8a8', '#d0bfff', '#dee2e6'];

const textColorBtn = (f, key, auto = '#1a1a1a') => colorBtn(wordStyle()?.color || f[key] || auto, T('Textfarbe'), PALETTE.slice(1), (c) => formatWords({ c }) || applySel({ [key]: c }));

function valignBtn(cur) {
  return selectBtn(cur, [['top', T('⯅ Oben')], ['middle', T('≡ Mitte')], ['bottom', T('⯆ Unten')]], T('Ausrichtung senkrecht'), (v) => applySel({ valign: v }), 70);
}

function alignBtn(cur) {
  const icons = { left: 'tAlignLeft', center: 'tAlignCenter', right: 'tAlignRight' };
  const next = { left: 'center', center: 'right', right: 'left' };
  return actBtn(icons[cur], T('Textausrichtung'), () => applySel({ align: next[cur] }));
}

function positionCtx() {
  if (ctxbar.classList.contains('hidden')) return;
  const b = selectionBounds();
  if (!b || ctxHidden) {
    ctxbar.style.visibility = 'hidden';
    return;
  }
  ctxbar.style.visibility = '';
  const sr = stageRect();
  const p1 = toScreen(b.x, b.y), p2 = toScreen(b.x + b.w, b.y + b.h);
  const cw = ctxbar.offsetWidth, ch = ctxbar.offsetHeight;
  let x = sr.left + (p1.x + p2.x) / 2 - cw / 2;
  let y = sr.top + p1.y - ch - 40;
  if (app.editing) {
    // Der Editor kann höher sein als das Element. Passt die Leiste nirgends daneben, liegt sie am Rand gegenüber dem Text.
    const ed = currentEditor().getBoundingClientRect();
    const top = Math.min(sr.top + p1.y, ed.top), bottom = Math.max(sr.top + p2.y, ed.bottom);
    y = top - ch - 12;
    if (y < 64) y = bottom + 12;
    if (y + ch > innerHeight - 8) y = (ed.top + ed.bottom) / 2 > innerHeight / 2 ? 64 : innerHeight - ch - 8;
  } else {
    if (y < 64) y = sr.top + p2.y + 40;
    if (y + ch > innerHeight - 8) y = Math.max(64, sr.top + p1.y + 8);
  }
  // nicht über die Werkzeugleiste links legen (auf schmalen Bildschirmen liegt sie unten)
  x = Math.max(innerWidth > 760 ? 72 : 8, Math.min(innerWidth - cw - 8, x));
  // Nie aus dem Fenster laufen; die Leiste scrollt selbst, wenn sie breiter ist
  ctxbar.style.left = Math.max(12, Math.min(x, innerWidth - ctxbar.offsetWidth - 12)) + 'px';
  ctxbar.style.top = y + 'px';
}

app.on('selection', buildCtx);
app.on('wordstyle', buildCtx);
app.on('tool', buildCtx);
app.on('overlay', positionCtx);
app.on('dragging', (d) => {
  ctxHidden = d;
  positionCtx();
});
app.on('editing', (on) => {
  // Die Leiste bleibt beim Tippen sichtbar: Das Format lässt sich ändern, ohne die Eingabe zu beenden
  ctxHidden = false;
  if (on) buildCtx();
  positionCtx();
});
app.on('history', () => {
  $('#btn-undo').disabled = !canUndo();
  $('#btn-redo').disabled = !canRedo();
});

/* ================================================================== */
/* Karten-Dialog                                                       */
/* ================================================================== */

// Status zum Auswählen: Spalten des Boards zuerst, dann was auf Karten steht. Gleiches in anderer Schreibweise nur einmal.
function statusChoices() {
  const cols = boardColumns();
  const onCards = [...app.els.values()].filter((e) => e.type === 'card' && e.status).map((e) => String(e.status).trim());
  const presets = cols.length ? [] : [T('Offen'), T('In Arbeit'), T('Review'), T('Test'), T('Blockiert'), T('Fertig')];
  const seen = new Set();
  return [...cols, ...onCards, ...presets].filter((s) => {
    const key = s.toLowerCase();
    return s && !seen.has(key) && seen.add(key);
  });
}

app.on('editCard', (id) => {
  const el = getEl(id);
  if (!el || el.hidden) return;
  let color = el.color || '#4262ff';
  const { MAX, over } = globalThis.ElementLimits;
  const title = limitField(h('input', { type: 'text', value: el.title || '' }), MAX.title);
  const desc = limitField(h('textarea', { rows: 4 }, el.description || ''), MAX.description);
  // Bis zu drei Zuständige: aus dem Board gewählt (eindeutig per ID – Namen können doppelt vorkommen) oder als Name eingetragen
  const people = assigneesOf(el);
  let known = [];
  const peopleChips = h('div', { class: 'assignee-chips' });
  const who = h('select', { 'aria-label': T('Person auswählen'), onchange: () => {
    const p = known.find((x) => x.id === who.value);
    if (p) addPerson({ name: p.displayName, id: p.id });
  } });
  const assignee = h('input', { type: 'text', placeholder: T('Name eintragen'), maxlength: 200, 'aria-label': T('Name eintragen'), list: 'assignee-list', onkeydown: (e) => {
    if (e.key !== 'Enter' || composing(e) || !assignee.value.trim()) return;
    e.preventDefault();
    addTyped();
  }, onchange: () => addTyped() });
  const samePerson = (a, b) => (a.id || b.id ? a.id === b.id : a.name.toLowerCase() === b.name.toLowerCase());
  const addPerson = (p) => {
    // Steht dieselbe Person schon ohne Konto da, etwa aus einer CSV-Datei, bekommt der Eintrag ihr Konto
    const name = p.name.toLowerCase(), only = p.id && known.filter((x) => x.displayName.toLowerCase() === name).length === 1;
    const plain = only && !people.some((x) => x.id === p.id) ? people.findIndex((x) => !x.id && x.name.toLowerCase() === name) : -1;
    if (plain >= 0) people[plain] = p;
    else if (people.length < MAX_ASSIGNEES && !people.some((x) => samePerson(x, p))) people.push(p);
    showPeople();
  };
  // Auch ein getippter, noch nicht übernommener Name zählt beim Speichern
  const addTyped = () => {
    const name = assignee.value.trim();
    assignee.value = '';
    // Heißt genau ein Konto des Boards so, ist es gemeint: Sonst stünde dieselbe Person zweimal da
    const same = known.filter((p) => p.displayName.toLowerCase() === name.toLowerCase());
    if (name) addPerson(same.length === 1 ? { name: same[0].displayName, id: same[0].id } : { name });
  };
  const showPeople = () => {
    peopleChips.replaceChildren(...people.map((p) => h('span', { class: 'blocker' }, p.name + (p.id === myId() ? T(' (du)') : ''),
      h('button', { type: 'button', class: 'icon-btn small', title: T`„${p.name}“ entfernen`, 'aria-label': T`„${p.name}“ entfernen`, html: ICONS.close, onclick: () => {
        people.splice(people.indexOf(p), 1);
        showPeople();
        (who.disabled ? assignee : who).focus();
      } }))));
    const free = known.filter((p) => !people.some((x) => x.id === p.id));
    who.replaceChildren(h('option', { value: '' }, people.length ? T('– weitere Person –') : T('– Person wählen –')), ...free.map((p) => h('option', { value: p.id }, p.displayName + (p.id === myId() ? T(' (du)') : ''))));
    who.disabled = assignee.disabled = people.length >= MAX_ASSIGNEES;
  };
  showPeople();
  boardPeople().then((list) => {
    known = list.filter((x) => !x.guest);
    showPeople();
  });
  const due = h('input', { type: 'date', min: '1900-01-01', max: '2199-12-31', value: el.due || '' });
  const start = h('input', { type: 'date', min: '1900-01-01', max: '2199-12-31', value: el.start || '' });
  const choices = statusChoices();
  const knownStatus = (v) => choices.find((s) => s.toLowerCase() === v.trim().toLowerCase()) ?? v.trim();
  const status = limitField(h('input', { type: 'text', value: el.status || '', placeholder: T('z. B. In Arbeit'), list: 'status-list', onchange: () => (status.value = knownStatus(status.value)) }), MAX.status);
  const key = h('input', { type: 'text', value: el.key || '', placeholder: T('z. B. VB-42'), maxlength: 40 });
  const prio = h('select', { 'aria-label': T('Priorität') }, h('option', { value: '' }, T('Ohne')), Object.entries(PRIORITIES).map(([k, p]) => h('option', { value: k, selected: el.priority === k }, `${p.icon} ${p.label}`)));
  const points = h('input', { type: 'text', value: el.points ?? '', placeholder: T('z. B. 5'), maxlength: 5 });
  const tags = limitField(h('input', { type: 'text', value: cardTags(el).join(', '), placeholder: T('z. B. Backend, Bug') }), MAX.tag * 8);
  // Unsichtbare Einträge (fremde private Karten, gerade Gelöschtes) bleiben erhalten, sie stehen nur nicht in der Liste
  const blockers = [...(el.blockedBy || [])];
  const blockerChips = h('div', { class: 'blocker-list' });
  const blockerPick = h('select', { 'aria-label': T('Karte hinzufügen'), onchange: () => {
    if (blockerPick.value) blockers.push(blockerPick.value);
    showBlockers();
  } });
  const showBlockers = () => {
    blockerChips.replaceChildren(...cardBlockers({ blockedBy: blockers }).map((c) => h('span', { class: 'blocker' }, c.title || T('Neue Karte'),
      h('button', { type: 'button', class: 'icon-btn small', title: T`„${c.title || T('Neue Karte')}“ entfernen`, html: ICONS.close, onclick: () => {
        blockers.splice(blockers.indexOf(c.id), 1);
        showBlockers();
      } }))));
    // Die Karte selbst und was schon von ihr abhängt scheidet aus: Das ergäbe einen Kreis
    const free = [...app.els.values()].filter((c) => c.type === 'card' && !c.hidden && c.id !== id && !blockers.includes(c.id) && !closesCycle(el, c));
    blockerPick.replaceChildren(h('option', { value: '' }, T('Karte hinzufügen …')), ...free.map((c) => h('option', { value: c.id }, c.title || T('Neue Karte'))));
    blockerPick.value = '';
    blockerPick.disabled = !free.length;
  };
  showBlockers();
  const own = fieldForm(el), attached = cardFiles(id);
  const names = [...new Set([app.user.name, ...[...app.peers.values()].map((p) => p.name), ...[...app.els.values()].filter((e) => e.type === 'card').flatMap((e) => assigneesOf(e).map((p) => p.name))].filter(Boolean))];
  const sw = swatchGrid(PALETTE.slice(6), color, (c) => {
    color = c;
    sw.querySelectorAll('.swatch').forEach((s) => s.classList.toggle('active', s.dataset.color === c));
  });
  // Zuständige nur schreiben, wenn man sie selbst geändert hat, und dann auf dem heutigen Stand: Wen andere inzwischen dazunahmen, der bleibt
  const peopleChange = () => {
    const before = assigneesOf(el), now = assigneesOf(getEl(id) || el);
    const has = (list, p) => list.some((x) => samePerson(x, p));
    // Auch die Reihenfolge zählt: Die Karte steht bei der ersten Person
    if (before.length === people.length && before.every((p, i) => samePerson(people[i], p))) return {};
    const kept = people.filter((p) => !has(before, p) || has(now, p));
    return assigneeFields([...kept, ...now.filter((p) => !has(before, p) && !has(kept, p))].slice(0, MAX_ASSIGNEES));
  };
  // Einzeilige Felder zeigen Umbrüche nicht an: Unberührtes behält seinen Stand, statt zusammengeklebt zurückzukommen
  const first = new Map([title, desc, status, key, points, tags].map((f) => [f, f.value]));
  const typedIn = (f, was, value = f.value) => (f.value === first.get(f) ? was : value);
  // Was im Dialog anders steht als in base
  const changes = (base) => {
    const next = {
      title: typedIn(title, el.title), description: typedIn(desc, el.description), due: due.value, start: start.value || undefined, status: typedIn(status, el.status, knownStatus(status.value)), color,
      key: typedIn(key, el.key, key.value.trim() || undefined), priority: prio.value || undefined, points: typedIn(points, el.points, points.value.trim() || undefined),
      tags: typedIn(tags, el.tags || [], tags.value.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 8)),
      blockedBy: blockers, ...own.values(),
    };
    return Object.fromEntries(Object.entries(next).filter(([k, v]) => JSON.stringify(v ?? '') !== JSON.stringify((k === 'tags' || k === 'blockedBy' ? base[k] || [] : base[k]) ?? '')).concat(Object.entries(peopleChange())));
  };
  let saved = false;
  const form = h('form', { class: 'form', onsubmit: (e) => {
    e.preventDefault();
    if (start.value && due.value && start.value > due.value) return toast(T('Der Beginn muss vor der Fälligkeit liegen.'));
    addTyped();
    if (!own.valid()) return;
    // Nur Geändertes schreiben: Sonst überschriebe der offene Dialog, was andere inzwischen an der Karte geändert haben
    const patch = changes(el);
    if (tags.value !== tags.defaultValue && tags.value.split(',').filter((t) => t.trim()).length > 8) return toast(T('Eine Karte fasst höchstens 8 Labels.'), 5000);
    if (patch.tags && over({ tags: patch.tags })?.tag > (over({ tags: el.tags })?.tag || 0)) return toast(T`Ein Label darf höchstens ${MAX.tag} Zeichen lang sein.`, 5000);
    // Hat jemand währenddessen am selben Text geschrieben, bleibt beides erhalten
    const now = getEl(id);
    if (now && now.type !== 'card') return toast(T('Jemand hat diese Karte umgewandelt. Änderungen werden nicht mehr gespeichert.'), 6000);
    for (const k of ['title', 'description']) {
      if (now && k in patch && (now[k] ?? '') !== (el[k] ?? '')) patch[k] = globalThis.TextOps.merge3(el[k] ?? '', patch[k] ?? '', now[k] ?? '');
    }
    // Der Server lehnte die ganze Änderung ab, und der Dialog wäre schon zu
    if (now && globalThis.ElementLimits.exceeds({ ...now, ...patch }, globalThis.ElementLimits.union(over(now), over(el)))) return toast(T('Nicht gespeichert: Ein Text ist zu lang.'), 6000);
    // Neue Karte mit offener Schnelleingabe: Der Titel gehört dem Editor
    const typing = 'title' in patch ? typeIntoEdit(id, 'title', patch.title ?? '') : app.editing?.id === id;
    if (typing) delete patch.title;
    // Inzwischen gelöscht, verborgen oder gesperrt: Der Dialog bleibt mit der Eingabe offen
    if (Object.keys(patch).length && refuseEdit(now)) return;
    if (Object.keys(patch).length) {
      act(() => {
        writeEl(id, patch);
        if (patch.status) cardToColumn(id, patch.status);
      });
    }
    saved = true;
    m.close();
    if (typing) finishEdit();
    buildCtx();
  } },
  h('label', {}, T('Titel'), title),
  h('label', {}, T('Beschreibung'), desc),
  h('div', { class: 'form-row' }, h('div', { class: 'assignee-field' }, h('div', { class: 'label' }, T('Zuständig (bis zu drei)')), peopleChips, who, assignee), h('div', { class: 'form' }, h('label', {}, T('Beginn'), start), h('label', {}, T('Fällig am'), due))),
  h('div', { class: 'form-row' }, h('label', {}, T('Status'), status), h('label', {}, T('Priorität'), prio)),
  h('div', { class: 'form-row' }, h('label', {}, T('Schlüssel / Ticket'), key), h('label', {}, T('Story Points'), points)),
  h('label', {}, T('Labels (durch Komma getrennt)'), tags),
  own.box,
  attached.box,
  h('div', { class: 'blocker-field' }, h('div', { class: 'label' }, T('Blockiert durch')), blockerChips, blockerPick),
  h('datalist', { id: 'assignee-list' }, names.map((n) => h('option', { value: n }))),
  h('datalist', { id: 'status-list' }, choices.map((n) => h('option', { value: n }))),
  h('div', {}, h('div', { class: 'label' }, T('Farbe')), sw),
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Speichern'))));
  // Weicher Hinweis: Niemand wird ausgesperrt, gespeichert wird nur, was man selbst geändert hat
  const others = h('p', { class: 'muted small', role: 'status' });
  const showOthers = () => {
    const names = [...app.peers.values()].filter((p) => !p.away && p.busy?.what === 'card' && p.busy.ids.includes(id)).map((p) => p.name);
    others.textContent = names.length ? T`Diese Karte ist gerade auch geöffnet bei: ${names.join(', ')}` : '';
  };
  form.prepend(others);
  showOthers();
  app.on('busy', showOthers);
  setBusy('card', [id]);
  // Löscht jemand anderes die Karte, sagt der Dialog das, statt beim Speichern still nichts zu tun
  const gone = () => {
    if (!getEl(id)) others.textContent = T('Diese Karte wurde gelöscht. Änderungen werden nicht mehr gespeichert.');
    else if (getEl(id).type !== 'card') others.textContent = T('Jemand hat diese Karte umgewandelt. Änderungen werden nicht mehr gespeichert.');
  };
  app.on('render', gone);
  const m = modal(T('Karte bearbeiten'), form, {
    onClose: () => {
      app.off('busy', showOthers);
      app.off('render', gone);
      attached.stop();
      clearBusy('card');
    },
  });
  setTimeout(() => title.focus(), 0);
});

/* ================================================================== */
/* Kommentare                                                          */
/* ================================================================== */

let commentPop = null;

app.on('openComment', (id, isNew) => openComment(id, isNew));

// Personen mit Bezug zum Board (für @Erwähnungen und Zuweisungen); kurz zwischengespeichert
let peopleCache = null;
export async function boardPeople({ hint = true } = {}) {
  if (!peopleCache || Date.now() - peopleCache.t > 60000) {
    try {
      peopleCache = { t: Date.now(), list: (await api(`/api/boards/${app.boardId}/people`)).people };
    } catch (e) {
      // Nicht merken: Nach dem Ende des Modus gibt es die Auswahl gleich wieder
      if (e.code === 'incognito') {
        if (hint) toast(T('Im Inkognito-Modus gibt es keine Personenauswahl, denn sie zeigte, wer neu dazukam.'), 4000);
        return [];
      }
      // Gescheitert: bisherige Liste behalten und nach fünf Sekunden wieder fragen, nicht bei jedem Tastendruck
      peopleCache = { t: Date.now() - 55000, list: peopleCache?.list || [] };
    }
  }
  return peopleCache?.list || [];
}
app.on('session', (kind) => ['all', 'incognito', 'voting'].includes(kind) && (peopleCache = null));
app.on('incognito', () => (peopleCache = null));

// Zuständig kann nur sein, wer den Kommentar auch erledigen darf
export async function assignablePeople() {
  try {
    return (await api(`/api/boards/${app.boardId}/people?assignable=1`)).people;
  } catch {
    return boardPeople();
  }
}

const commentOp = (action, id, extra = {}) => app.sync.op({ op: 'comment', action, id, ...extra });
const myId = () => String(app.user.id);
const fmtDate = (d) => (d ? new Date(d + 'T00:00').toLocaleDateString(LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric' }) : '');

/* ---------------- Threads folgen ---------------- */

// Eigene Angaben zu diesem Board: { all, threads: { id: true|false } }; null = noch nicht geladen
let follows = null, followsAsked = false, followsRequest = 0;
async function loadFollows() {
  if (app.guest) return;
  followsAsked = true;
  const request = ++followsRequest;
  try {
    const next = await api(`/api/boards/${app.boardId}/comment-follows`, { quiet: true });
    if (request === followsRequest) showFollows(next); // sonst überholt von einer Änderung
  } catch {
    /* Der Knopf erscheint erst, wenn der Stand bekannt ist */
  }
}
function showFollows(next) {
  follows = next;
  renderCommentPop();
  if (sidePanel === 'comments') renderSidePanel();
}
// Ohne eigene Angabe folgt, wer im Thread geschrieben hat oder zuständig ist (wie in lib/comment-follows.js)
const isFollowing = (el) => follows.threads[el.id] ?? (follows.all || el.task?.assigneeId === myId() || (el.thread || []).some((m) => m.uid === myId()));
async function setFollow(elementId, follow) {
  const request = ++followsRequest;
  try {
    const next = await api(`/api/boards/${app.boardId}/comment-follows`, { method: 'PUT', body: { elementId, follow } });
    if (request === followsRequest) showFollows(next);
    toast(elementId === null
      ? (follow ? T('Du erfährst jetzt von jedem neuen Kommentar auf diesem Board.') : T('Du folgst nur noch einzelnen Threads.'))
      : (follow ? T('Du folgst diesem Thread und erfährst von neuen Antworten.') : T('Du folgst diesem Thread nicht mehr. @Erwähnungen erreichen dich weiterhin.')), 4000);
  } catch (e) {
    toast(e.message, 4000);
    if (sidePanel === 'comments') renderSidePanel(); // Häkchen zurücknehmen
  }
  // Der Neuaufbau hat den bedienten Knopf ersetzt
  if (document.activeElement === document.body) (elementId === null ? document.querySelector('.comment-follow-all input') : commentPop?.box.querySelector('.comment-follow'))?.focus();
}

// Angefangenes geht mit dem Fenster nicht verloren: Es steht beim nächsten Öffnen wieder da
function leaveComment() {
  setAside();
  const kept = commentPop && refusedDrafts.has(commentPop.id);
  closeComment();
  if (kept) toast(T('Dein angefangener Kommentar bleibt hier, bis du ihn sendest oder leerst.'), 4000);
}

function openComment(id, isNew) {
  // Das offene Fenster zeigt noch den Text zu einem gelöschten Kommentar
  if (commentPop?.gone) offerLost(commentPop.box.querySelector('textarea')?.value || '', 'gone');
  leaveComment();
  const el = getEl(id);
  if (!el) return;
  const box = h('div', { class: 'comment-pop panel' });
  // Tasten im Kommentarfenster (auch in Auswahllisten und Datumsfeldern) nie als Board-Kürzel auswerten
  box.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') leaveComment();
  });
  document.body.append(box);
  commentPop = { id, box, sig: null, taskForm: false, images: [], voice: null, players: new Map() };
  giveBack(commentPop);
  // Bilder einfügen oder auf das Fenster ziehen
  box.addEventListener('paste', (e) => {
    const files = textBeforeImage(e.clipboardData) ? [] : imageFiles(e.clipboardData?.files);
    if (!files.length || !canAttach()) return;
    e.preventDefault();
    e.stopPropagation(); // sonst landete es neben dem Textfeld zusätzlich auf dem Board
    attachImages(files);
  });
  box.addEventListener('dragover', (e) => e.preventDefault());
  box.addEventListener('drop', (e) => {
    if (!e.dataTransfer?.files.length) return;
    e.preventDefault();
    if (canAttach()) attachImages(imageFiles(e.dataTransfer.files));
  });
  renderCommentPop();
  loadFollows();
  positionComment();
  if (isNew && !document.querySelector('.modal-back')) box.querySelector('textarea')?.focus();
  if (isUnread(id)) setMark(id, { unread: false });
  app.emit('commentOpen', id);
  // Benachrichtigungen zu diesem Kommentar gelten als gelesen
  if (!app.guest && !el.draft) app.emit('readNotifications', { boardId: app.boardId, elementId: id });
}

// „@Alle“ in der eigenen Sprache. Der Server kennt alle vier Fassungen (ALL_RE in lib/comments.js).
const ALL_NAMES = { de: 'Alle', en: 'all', es: 'todos', fr: 'tous' };
const ALL_NAME = ALL_NAMES[LANG] || ALL_NAMES.en;

// Vorschläge beim Tippen von „@“ (Personen) und „:“ (Emojis); Pfeiltasten wählen, Enter/Tab übernimmt. all: bietet auch „@Alle“ an.
export function mentionInput(input, picked = new Map(), { all = false } = {}) {
  const list = h('div', { class: 'mention-list hidden', role: 'listbox' });
  let items = [], active = 0;
  const query = () => {
    const m = /@([\p{L}\p{N}._-]*)$/u.exec(input.value.slice(0, input.selectionStart));
    return m ? m[1].toLowerCase() : null;
  };
  const shortcut = () => EMOJI_AT.exec(input.value.slice(0, input.selectionStart))?.[2] || '';
  const close = () => {
    list.classList.add('hidden');
    items = [];
  };
  // Namen sind nicht eindeutig: ausgewählte Personen merken und ihre IDs mitschicken
  const pick = (p) => {
    const pos = input.selectionStart;
    let before = input.value.slice(0, pos);
    if (p.emoji) before = before.slice(0, before.length - shortcut().length) + p.emoji + ' ';
    else {
      picked.set(p.id, p.displayName);
      before = before.replace(/@([\p{L}\p{N}._-]*)$/u, () => '@' + p.displayName + ' ');
    }
    input.value = before + input.value.slice(pos);
    input.selectionStart = input.selectionEnd = before.length;
    close();
    input.focus();
  };
  const show = async () => {
    const q = query();
    if (q === null) {
      const typed = shortcut();
      if (!typed) return close();
      return fill(emojiFor(typed.slice(1)));
    }
    const people = await boardPeople();
    // Inzwischen weitergetippt: Eine späte Antwort darf die Liste nicht wieder öffnen, sonst nähme sie das nächste Enter an sich
    if (query() !== q) return;
    const everyone = all && (ALL_NAME.toLowerCase().startsWith(q) || 'all'.startsWith(q)) ? [{ id: 'all', displayName: ALL_NAME, everyone: true }] : [];
    fill([...everyone, ...people.filter((p) => p.displayName.toLowerCase().includes(q))]);
  };
  const fill = (found) => {
    items = found.slice(0, 6);
    if (!items.length) return close();
    active = Math.min(active, items.length - 1);
    list.innerHTML = '';
    items.forEach((p, i) => list.append(h('button', {
      type: 'button', class: 'mention-item' + (i === active ? ' active' : ''), onmousedown: (e) => { e.preventDefault(); pick(p); },
    }, ...(p.emoji ? [h('span', {}, p.emoji), h('span', {}, p.name)] : [p.everyone ? h('span', { class: 'avatar xs more', html: ICONS.users }) : avatar(p.id, p.displayName, p.color), h('span', {}, p.displayName)]),
    p.everyone ? h('span', { class: 'muted small' }, T('alle mit Zugriff auf dieses Board')) : p.guest ? h('span', { class: 'muted small' }, T('Gast')) : null)));
    list.classList.remove('hidden');
  };
  input.addEventListener('input', show);
  input.addEventListener('blur', () => setTimeout(close, 150));
  // true = Taste wurde für die Vorschlagsliste verwendet
  const onKey = (e) => {
    if (!items.length || list.classList.contains('hidden')) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
      show();
      return true;
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      pick(items[active]);
      return true;
    }
    if (e.key === 'Escape') {
      close();
      return true;
    }
    return false;
  };
  // IDs der ausgewählten Personen, deren „@Name“ noch im Text steht
  const mentions = () => [...picked].filter(([, name]) => input.value.toLowerCase().includes('@' + name.toLowerCase())).map(([id]) => id);
  const reset = () => picked.clear();
  return { list, onKey, mentions, reset };
}

// Kommentartext mit hervorgehobenen Erwähnungen (eigene besonders)
function commentHtml(m) {
  const me = myId();
  if (!m.all && (!Array.isArray(m.mentions) || !m.mentions.length)) {
    // ältere Kommentare: „@Wort“ hervorheben
    const self = String(app.user.name).replace(/\s+/g, '').toLowerCase();
    return esc(m.text).replace(/@([\p{L}\p{N}._-]+)/gu, (all, n) => `<span class="mention${n.toLowerCase() === self ? T(' me') : ''}">@${n}</span>`);
  }
  const names = [...(m.mentions || []), ...(m.all ? Object.values(ALL_NAMES).map((name) => ({ name, id: me, all: true })) : [])].sort((a, b) => b.name.length - a.name.length);
  // „@Alle“ nur als ganzes Wort: „@Allerdings“ meint niemanden
  const re = new RegExp('@(' + names.map((x) => x.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + (x.all ? '(?![\\p{L}\\p{N}])' : '')).join('|') + ')', 'giu');
  let out = '', last = 0;
  for (const hit of String(m.text).matchAll(re)) {
    const who = names.find((x) => x.name.toLowerCase() === hit[1].toLowerCase());
    out += esc(m.text.slice(last, hit.index)) + `<span class="mention${who && who.id === me ? T(' me') : ''}">${esc(hit[0])}</span>`;
    last = hit.index + hit[0].length;
  }
  return out + esc(m.text.slice(last));
}

// Bilder am Entwurf: { file, url, info, failed } – info fehlt, solange hochgeladen wird; failed: Das ist gescheitert, die Datei bleibt für einen neuen Versuch
async function attachImages(files) {
  const pop = commentPop;
  if (!pop || pop.gone || !files.length) return;
  const free = MAX_IMAGES - pop.images.length;
  if (files.length > free) toast(T('Ein Beitrag kann höchstens 4 Bilder enthalten.'), 4000);
  const added = files.slice(0, Math.max(0, free)).map((file) => ({ file, url: URL.createObjectURL(file), info: null, failed: false }));
  pop.images.push(...added);
  pop.paintImages?.();
  await Promise.all(added.map((x) => sendImage(pop, x)));
}
async function sendImage(pop, x) {
  x.failed = false;
  pop.paintImages?.();
  try {
    const info = await uploadImage(x.file);
    // Inzwischen entfernt oder Fenster geschlossen
    if (!pop.images.includes(x)) return void discardImage(info);
    x.info = info;
  } catch (e) {
    if (!pop.images.includes(x)) return;
    toast(e.message, 5000);
    if (!e.sent) return dropImage(pop, x);
    x.failed = true;
  }
  pop.paintImages?.();
}
function dropImage(pop, x, sent = false) {
  if (x.info && !sent) discardImage(x.info);
  URL.revokeObjectURL(x.url);
  pop.images = pop.images.filter((y) => y !== x);
  pop.paintImages?.();
}
const dropImages = (pop, sent) => pop.images.slice().forEach((x) => dropImage(pop, x, sent));

// Sprachnachricht am Entwurf: { blob, url, ms, info, failed } wie bei den Bildern. Je Beitrag eine. Die Aufnahme gibt es nur hier, bis sie gesendet ist.
async function attachVoice() {
  const pop = commentPop;
  if (!pop || pop.gone || pop.voice) return;
  if (app.sync.incognito) return toast(T('Im Inkognito-Modus geht das nicht: Es würde zeigen, von wem es stammt.'), 4000);
  const got = await recordVoice();
  if (!got) return;
  if (commentPop !== pop || pop.gone) return rescueVoice(got); // Kommentar inzwischen gelöscht
  pop.voice = { ...got, url: URL.createObjectURL(got.blob), info: null, failed: false };
  await sendVoice(pop);
}
async function sendVoice(pop) {
  const v = pop.voice;
  v.failed = false;
  pop.paintImages?.();
  try {
    const info = await uploadVoice(v);
    if (pop.voice !== v) return void discardVoice(info); // Inzwischen entfernt oder Fenster geschlossen
    v.info = info;
  } catch (e) {
    if (pop.voice !== v) return;
    toast(e.message, 5000);
    v.failed = true;
  }
  pop.paintImages?.();
}
const saveVoice = (v) => download(`${T('Sprachnachricht')}.${/(ogg|mp4)/.exec(v.blob.type)?.[1] || 'webm'}`, v.blob);
// Aufnahme, zu der es keinen Kommentar mehr gibt: anhören und herunterladen
function rescueVoice(v) {
  const url = URL.createObjectURL(v.blob);
  modal(T('Sprachnachricht'), h('div', { class: 'form' },
    h('p', {}, T('Der Kommentar ist nicht mehr offen, deine Aufnahme wurde nicht gesendet. Du kannst sie herunterladen.')),
    h('div', { class: 'comment-voice' }, h('audio', { controls: true, src: url, 'aria-label': T('Deine Sprachnachricht') }), h('span', { class: 'muted small' }, clock(v.ms))),
    h('div', { class: 'form-actions' }, h('button', { class: 'btn primary', onclick: () => saveVoice(v) }, T('Als Datei herunterladen')))), { onClose: () => URL.revokeObjectURL(url) });
}
function dropVoice(pop, sent = false) {
  const v = pop.voice;
  if (!v) return;
  if (v.info && !sent) discardVoice(v.info);
  URL.revokeObjectURL(v.url);
  pop.voice = null;
  pop.paintImages?.();
}
// Alles, was am Entwurf hängt
const dropAttached = (pop, sent) => {
  dropImages(pop, sent);
  dropVoice(pop, sent);
};

// Vom Server abgelehnte oder beiseitegelegte Beiträge, die in ihrem Kommentar wieder im Eingabefeld stehen sollen: Kennung des Kommentars → [{ text, picked, images, voice }]
const SENT = Symbol('sent'); // an der Operation: der Entwurf, aus dem sie entstand. JSON lässt das Feld weg, und mit der Bestätigung ist es fort.
const refusedDrafts = new Map();
app.on('commentsRefused', ({ ops, error }) => {
  for (const op of ops) {
    const cur = getEl(op.id);
    refusedDrafts.set(op.id, [...(refusedDrafts.get(op.id) || []), { text: op.text || '', ...op[SENT] }]);
    // Ein neuer Kommentar ist mit der Ablehnung verschwunden: Er wird wieder zum Entwurf an seiner Stelle
    applyRemoteOp({ op: 'upsert', el: cur ? { ...cur, thread: (cur.thread || []).filter((m) => m.key !== op.key) } : { ...makeElement('comment', op.x, op.y, { ...(op.anchor ? { anchor: op.anchor } : {}), ...(op.labelId ? { labelId: op.labelId } : {}) }), id: op.id, draft: true } });
  }
  const { id } = ops.at(-1);
  // Das Fenster zeigt noch, dass der Kommentar gelöscht wurde: Er ist wieder ein Entwurf, der Text daraus kommt mit
  if (commentPop?.gone && refusedDrafts.has(commentPop.id)) {
    refusedDrafts.get(commentPop.id).push({ text: commentPop.box.querySelector('textarea')?.value || '' });
    commentPop.box.remove();
    commentPop = null;
  }
  if (!commentPop) openComment(id);
  else if (refusedDrafts.has(commentPop.id)) {
    giveBack(commentPop);
    commentPop.sig = null;
    renderCommentPop();
  }
  // Ein anderer Kommentar ist offen: nichts wegnehmen, aber den Weg zum Text zeigen
  const other = ops.find((o) => refusedDrafts.has(o.id));
  if (other) toast(error || T('Dein Kommentar wurde nicht gesendet.'), 15000, { label: T('Kommentar öffnen'), onClick: () => {
    openComment(other.id);
  } });
});
// Falls die Seite neu laden muss (collab.js)
let handedOver = 0;
app.on('drafts', (list) => {
  list.push(...[...refusedDrafts.values()].flat().map((d) => d.text), ...dialogTexts());
  handedOver = Date.now();
});
// Beiseitegelegtes hängt an diesem Tab. Lädt die Seite von selbst neu, ist der Text schon übergeben.
const begun = () => refusedDrafts.size > 0 || !!commentPop && (!!commentPop.box.querySelector('textarea')?.value.trim() || commentPop.images.length > 0 || !!commentPop.voice);
idleHooks.unsaved.push(begun);
// Bilder und Aufnahmen lassen sich nicht übergeben: Danach wird auch dann gefragt
const attached = () => [commentPop, ...[...refusedDrafts.values()].flat()].some((d) => d?.images?.length || d?.voice);
addEventListener('beforeunload', (e) => {
  if (attached() || ((begun() || dialogTexts().length || app.chatDraft?.()) && Date.now() - handedOver > 5000)) e.preventDefault();
});
// Verschwindet der Kommentar dazu, ließe es sich nie wieder öffnen
app.on('render', throttle(() => {
  for (const [id, list] of [...refusedDrafts]) {
    if (getEl(id)) continue;
    refusedDrafts.delete(id);
    const text = list.map((d) => d.text).filter(Boolean).join('\n\n');
    if (text.trim()) offerLost(text, 'gone');
    else if (list.some((d) => d.images?.length)) toast(T('Dieser Kommentar wurde gelöscht. Deine Antwort wurde nicht gesendet.'), 5000);
    for (const d of list) if (d.voice) rescueVoice(d.voice);
  }
}, 250));
// Angefangenes im offenen Kommentar aufheben, bis er wieder geöffnet wird
function setAside() {
  const pop = commentPop;
  if (!pop || pop.gone) return;
  const text = pop.box.querySelector('textarea')?.value || '';
  if (text.trim() || pop.images.length || pop.voice) refusedDrafts.set(pop.id, [{ text, picked: pop.picked, images: pop.images, voice: pop.voice }]);
}
function giveBack(pop) {
  for (const d of refusedDrafts.get(pop.id) || []) {
    pop.back = [pop.back, d.text].filter(Boolean).join('\n\n');
    pop.picked = new Map([...(pop.picked || []), ...(d.picked || [])]);
    // Anhänge neu hochladen: Der Server kann die alten schon weggeräumt haben. Scheitert es, bleiben sie mit „Erneut versuchen“ stehen.
    for (const x of d.images || []) {
      if (x.info) discardImage(x.info);
      const again = { file: x.file, url: URL.createObjectURL(x.file), info: null, failed: false };
      pop.images.push(again);
      sendImage(pop, again);
    }
    if (!d.voice) continue;
    if (d.voice.info) discardVoice(d.voice.info);
    if (pop.voice) {
      rescueVoice(d.voice); // Je Beitrag eine
      continue;
    }
    pop.voice = { ...d.voice, url: URL.createObjectURL(d.voice.blob), info: null };
    sendVoice(pop);
  }
  refusedDrafts.delete(pop.id);
}

// Mit jedem Beitrag wächst ein Thread. Eingeklappt bleiben der Anfang und die letzte Entscheidung stehen, ohne Entscheidung der letzte Beitrag.
const foldable = (thread) => thread.length > 2;
function shownMessages(thread, folded) {
  if (!folded || !foldable(thread)) return thread;
  const last = thread.findLast((m) => m.decision) || thread.at(-1);
  return thread.filter((m) => m === thread[0] || m === last);
}

const reactTo = (el, m, emoji) => commentOp('react', el.id, { msg: m.id, emoji, on: !m.reactions?.[emoji]?.[myId()] });

function commentMessage(el, m) {
  const acts = app.canComment && m.id && !m.pending && !el.draft;
  const act = (icon, key, title, onclick, o = {}) => h('button', { class: 'icon-btn small', 'data-act': key + m.id, title, 'aria-label': title, html: ICONS[icon], onclick, ...o });
  // Der Server verteilt die Reaktion an alle, auch zurück: Hier steht immer der gültige Stand
  const chips = Object.entries(m.reactions || {}).map(([emoji, who]) => {
    const n = Object.keys(who).length, on = !!who[myId()];
    const names = Object.values(who).map(guestName).join(', ');
    return h('button', { class: 'chat-chip' + (on ? ' on' : ''), 'data-act': 'chip' + emoji + m.id, disabled: !acts, 'aria-pressed': String(on), title: names, 'aria-label': `${emoji} ${n} – ${names}`, onclick: () => reactTo(el, m, emoji) }, `${emoji} ${n}`);
  });
  const bio = bioOf(m.uid);
  return h('div', { class: 'comment-msg' + (m.pending ? ' pending' : '') + (m.decision ? ' decision' : ''), 'data-msg': m.id || '' },
    h('div', { class: 'comment-meta' }, avatar(m.uid, m.author, m.color), h('b', bio ? { title: bio } : {}, guestName(m.author)), h('span', { class: 'muted' }, m.pending ? T('wird gesendet …') : relTime(m.ts)),
      h('span', { class: 'spacer' }),
      acts ? h('span', { class: 'comment-acts' },
        act('smile', 'react', T('Reagieren'), (e) => popover(e.currentTarget, h('div', { class: 'react-row chat-react' }, REACTIONS.map((r) => h('button', {
          class: 'emoji-btn' + (m.reactions?.[r]?.[myId()] ? ' active' : ''), title: T('Reagieren mit ') + r, 'aria-label': T('Reagieren mit ') + r, onclick: () => { closePop(); reactTo(el, m, r); },
        }, r))))),
        app.contributor ? null : act('flag', 'decide', m.decision ? T('Nicht mehr als Entscheidung kennzeichnen') : T('Als Entscheidung kennzeichnen'), () => commentOp('decide', el.id, { msg: m.id, on: !m.decision }), { 'aria-pressed': String(!!m.decision) })) : null),
    m.decision ? h('div', { class: 'comment-decision', title: T`Gekennzeichnet von ${guestName(m.decision.by)}` }, h('span', { html: ICONS.flag }), T('Entscheidung')) : null,
    m.text ? h('div', { class: 'comment-text', html: commentHtml(m) }) : null,
    messageImages(m, guestName(m.author)),
    messageVoice(m, guestName(m.author), commentPop.players),
    chips.length ? h('div', { class: 'chat-chips' }, chips) : null);
}

// Zeile unter dem Kopf: Label und Einklappen
function commentTools(el, folded) {
  const labels = commentLabels(), label = labelOf(el);
  const may = app.canComment && !app.contributor;
  const thread = el.thread || [];
  const pick = !labels.length || !(may || label) ? null : !may ? labelTag(label) : h('select', { class: 'comment-label-pick', 'data-act': 'label', 'aria-label': T('Label'), style: label ? { borderColor: label.color, borderLeftWidth: '6px' } : {}, onchange: (e) => {
    const labelId = e.target.value || null;
    // Am Entwurf gibt es noch nichts zu ändern: Das Label geht mit dem ersten Beitrag hinaus
    applyRemoteOp({ op: 'upsert', el: { ...getEl(el.id), labelId: labelId || undefined } });
    if (!el.draft) commentOp('label', el.id, { labelId });
    renderCommentPop();
  } }, h('option', { value: '' }, T('Kein Label')), labels.map((l) => h('option', { value: l.id, selected: l === label }, l.name)));
  const hidden = thread.length - shownMessages(thread, true).length;
  const fold = !foldable(thread) ? null : h('button', { class: 'btn small comment-fold', 'data-act': 'fold', 'aria-expanded': String(!folded), onclick: () => {
    commentPop.folded = !folded;
    renderCommentPop();
  } }, h('span', { html: ICONS[folded ? 'chevDown' : 'chevUp'] }), !folded ? T('Einklappen') : hidden === 1 ? T('1 weiterer Beitrag') : T`${hidden} weitere Beiträge`);
  return pick || fold ? h('div', { class: 'comment-tools' }, pick, h('span', { class: 'spacer' }), fold) : null;
}

function renderCommentPop() {
  if (!commentPop) return;
  const el = getEl(commentPop.id);
  if (!el) return commentGone();
  const thread = el.thread || [];
  const folded = commentPop.folded ?? !!el.resolved;
  const sig = JSON.stringify([thread.map((m) => [m.id, m.pending, m.reactions, m.decision]), el.resolved, el.task || null, commentPop.taskForm, follows && isFollowing(el), el.labelId, commentLabels(), folded, marksReady(), isPinned(el.id), app.canComment, bioRound]);
  if (commentPop.sig === sig) return;
  commentPop.sig = sig;
  const box = commentPop.box;
  // Entwurf, Fokus und Cursorposition über den Neuaufbau retten (z. B. wenn jemand anderes antwortet)
  const old = box.querySelector('textarea');
  const draft = [commentPop.back, old?.value].filter(Boolean).join('\n\n');
  commentPop.back = '';
  const focused = old && document.activeElement === old ? [old.selectionStart, old.selectionEnd].map((at) => at + draft.length - old.value.length) : null; // Zurückgelegtes steht davor
  const actKey = box.contains(document.activeElement) ? document.activeElement.dataset.act : null;
  // Zu Neuem ans Ende rollen, sonst (Reaktion, Kennzeichen) dort bleiben, wo gelesen wird
  const oldList = box.querySelector('.comment-list');
  const stay = oldList && commentPop.count === thread.length && commentPop.wasFolded === folded ? oldList.scrollTop : null;
  commentPop.count = thread.length;
  commentPop.wasFolded = folded;
  box.innerHTML = '';
  const max = globalThis.ElementLimits.MAX.comment;
  const input = h('textarea', { rows: 2, placeholder: thread.length ? T('Antworten … (@ erwähnt jemanden)') : T('Kommentar schreiben … (@ erwähnt jemanden)') }, draft);
  limitField(input, max);
  const mention = mentionInput(input, (commentPop.picked ||= new Map()), { all: !app.viewOnly && !app.guest });
  const send = () => {
    const t = input.value.trim();
    const images = commentPop.images;
    const voice = commentPop.voice;
    if (!t && !images.length && !voice) return;
    if (t.length > max) return tellMax(max);
    if (images.length > MAX_IMAGES) return toast(T('Ein Beitrag kann höchstens 4 Bilder enthalten.'), 4000);
    if (images.some((x) => x.failed) || voice?.failed) return toast(T('Ein Anhang ist noch nicht hochgeladen. Versuche es erneut oder entferne ihn.'), 5000);
    if (images.some((x) => !x.info)) return toast(T('Das Bild wird noch hochgeladen …'));
    if (voice && !voice.info) return toast(T('Die Sprachnachricht wird noch hochgeladen …'));
    // Angefangenes bleibt stehen und lässt sich nach dem Modus absenden
    if (app.sync.incognito) return toast(T('Kommentare tragen einen Namen. Dein Text bleibt hier stehen, bis der Inkognito-Modus endet.'), 5000);
    const cur = getEl(commentPop.id);
    const sent = images.map((x) => x.info), key = uid();
    commentPop.folded = false;
    // Sofort anzeigen; der Server ergänzt Autor und Zeitpunkt und schickt den gültigen Stand
    applyRemoteOp({ op: 'upsert', el: { ...cur, thread: [...(cur.thread || []), { author: app.user.name, uid: myId(), color: app.user.color, text: t, ts: Date.now(), pending: true, key, ...(sent.length ? { images: sent } : {}), ...(voice ? { voice: voice.info } : {}) }] } });
    commentOp('add', cur.id, { key, whole: true, [SENT]: { picked: new Map(commentPop.picked), images: images.slice(), voice }, x: cur.x, y: cur.y, anchor: cur.anchor, text: t, mentions: mention.mentions(), ...(cur.draft && cur.labelId ? { labelId: cur.labelId } : {}), ...(sent.length ? { images: sent.map((x) => x.id) } : {}), ...(voice ? { voice: voice.info.id } : {}) });
    dropAttached(commentPop, true);
    mention.reset();
    input.value = '';
    renderCommentPop();
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    // Enter bestätigt hier nur die Silbenkomposition (z. B. Japanisch), nicht den Kommentar
    if (composing(e)) return;
    if (mention.onKey(e)) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
    if (e.key === 'Escape') leaveComment();
  });
  const own = thread.length && thread.every((m) => m.uid === myId());
  const canDelete = !el.draft && (!app.viewOnly || (app.canComment && own));
  const setLocal = (patch) => applyRemoteOp({ op: 'upsert', el: { ...getEl(el.id), ...patch } });
  const pop = commentPop;
  const strip = h('div', { class: 'comment-attach' });
  pop.paintImages = () => {
    strip.replaceChildren(...pop.images.map((x) => h('span', { class: 'comment-attach-item' + (x.info ? '' : x.failed ? ' failed' : ' busy') },
      h('img', { src: x.url, alt: x.info ? T('Angehängtes Bild') : x.failed ? T('Dieses Bild ist nicht hochgeladen') : T('Das Bild wird noch hochgeladen …') }),
      x.failed ? h('button', { class: 'btn small', onclick: () => { sendImage(pop, x); input.focus(); } }, T('Erneut versuchen')) : null,
      iconBtn('close', T('Bild entfernen'), () => { dropImage(pop, x); input.focus(); }))), ...(pop.voice ? [h('span', { class: 'comment-attach-voice' + (pop.voice.info ? '' : pop.voice.failed ? ' failed' : ' busy') },
      h('audio', { controls: true, src: pop.voice.url, 'aria-label': T('Deine Sprachnachricht') }), h('span', { class: 'muted small' }, clock(pop.voice.ms)),
      iconBtn('trash', T('Sprachnachricht verwerfen'), () => { dropVoice(pop); input.focus(); }),
      ...(pop.voice.failed ? [h('span', { class: 'small' }, T('Nicht hochgeladen')), h('button', { class: 'btn small', onclick: () => { sendVoice(pop); input.focus(); } }, T('Erneut versuchen')),
        h('button', { class: 'btn small', onclick: () => saveVoice(pop.voice) }, T('Als Datei herunterladen'))] : []))] : []));
    if (commentPop === pop) positionComment();
  };
  const picker = h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'hidden', onchange: () => {
    attachImages(imageFiles(picker.files));
    picker.value = '';
    input.focus();
  } });
  append(box,
    h('div', { class: 'comment-head' },
      h('strong', {}, el.resolved ? T('Erledigt') : T('Kommentar')),
      h('span', { class: 'spacer' }),
      follows && !el.draft ? iconBtn(isFollowing(el) ? 'bell' : 'bellOff', isFollowing(el) ? T('Diesem Thread nicht mehr folgen') : T('Diesem Thread folgen'), () => setFollow(el.id, !isFollowing(getEl(el.id) || el)), { class: 'comment-follow' + (isFollowing(el) ? ' active' : '') }) : null,
      marksReady() && !el.draft ? iconBtn('pin', isPinned(el.id) ? T('Nicht mehr anheften') : T('Anheften: bleibt für dich auf dem Board offen'), () => setMark(el.id, { pinned: !isPinned(el.id) }), { class: 'comment-pin' + (isPinned(el.id) ? ' active' : ''), 'data-act': 'pin', 'aria-pressed': String(isPinned(el.id)) }) : null,
      marksReady() && !el.draft ? iconBtn('unread', T('Für mich als ungelesen merken'), async () => {
        if (await setMark(el.id, { unread: true }) && commentPop?.id === el.id && !commentPop.box.querySelector('textarea')?.value.trim() && !commentPop.images.length && !commentPop.voice) closeComment();
      }, { class: 'comment-mark-unread' }) : null,
      app.canComment && !app.contributor && !el.draft ? iconBtn(el.resolved ? 'undo' : 'check', el.resolved ? T('Wieder öffnen') : T('Als erledigt markieren'), () => {
        setLocal({ resolved: !el.resolved });
        commentOp('resolve', el.id, { resolved: !el.resolved });
        renderCommentPop();
      }) : null,
      canDelete ? iconBtn('trash', T('Kommentar löschen'), () => {
        commentOp('delete', el.id);
        app.sync.forget(el.id);
        applyRemoteOp({ op: 'delete', id: el.id });
        closeComment();
      }) : null,
      iconBtn('close', T('Schließen'), leaveComment)),
    taskRow(el),
    commentTools(el, folded),
    h('div', { class: 'comment-list' }, shownMessages(thread, folded).map((m) => commentMessage(el, m))),
    app.canComment ? strip : null,
    app.canComment ? h('div', { class: 'comment-input' }, canAttach() ? [picker, iconBtn('image', T('Bild anhängen'), () => picker.click())] : null, canSpeak() ? iconBtn('mic', T('Sprachnachricht aufnehmen'), attachVoice, { 'data-act': 'voice' }) : null, h('div', { class: 'mention-wrap' }, input, mention.list), h('button', { class: 'btn primary small', onclick: send }, T('Senden'))) : null,
  );
  pop.paintImages();
  const list = box.querySelector('.comment-list');
  list.scrollTop = stay ?? list.scrollHeight;
  if (actKey) [...box.querySelectorAll('[data-act]')].find((x) => x.dataset.act === actKey)?.focus();
  if (focused) {
    input.focus();
    input.setSelectionRange(focused[0], focused[1]);
  }
}

// Kommentar als Aufgabe: Zuständigkeit und Fälligkeit (erscheint unter „Meine Aufgaben“)
function taskRow(el) {
  if (el.draft) return null;
  const t = el.task;
  if (!commentPop.taskForm) {
    commentPop.taskDraft = null;
    if (!t) return app.canComment && !app.contributor && (el.thread || []).length ? h('div', { class: 'comment-task-row' }, h('button', { class: 'btn small', onclick: () => { commentPop.taskForm = true; renderCommentPop(); } }, h('span', { html: ICONS.tasks }), T('Als Aufgabe zuweisen'))) : null;
    // Heute in lokaler Zeit (wie in der Aufgabenliste): Das UTC-Datum ist kurz vor oder nach Mitternacht ein anderes
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const overdue = t.due && !el.resolved && t.due < today;
    return h('div', { class: 'comment-task' + (el.resolved ? ' done' : '') },
      h('span', { html: ICONS.tasks }),
      h('span', {}, h('b', {}, t.assignee), t.due ? h('span', { class: overdue ? 'overdue' : 'muted' }, T` · fällig ${fmtDate(t.due)}`) : null, el.resolved ? h('span', { class: 'muted' }, T(' · erledigt')) : null),
      h('span', { class: 'spacer' }),
      app.canComment && !app.contributor ? h('button', { class: 'btn small', onclick: () => { commentPop.taskForm = true; renderCommentPop(); } }, T('Ändern')) : null);
  }
  const who = h('select', { 'aria-label': T('Zuständige Person'), 'data-act': 'task-who' }, h('option', { value: '' }, T('Person wählen …')));
  // Eine fremde Antwort oder Reaktion baut das Fenster neu auf: Schon Gewähltes bleibt
  const pop = commentPop, chosen = (pop.taskDraft ||= { who: t?.assigneeId || '', due: t?.due || '' });
  who.addEventListener('change', () => (chosen.who = who.value));
  const due = h('input', { 'aria-label': T('Fällig am'), type: 'date', value: chosen.due, 'data-act': 'task-due', onchange: () => (chosen.due = due.value) });
  assignablePeople().then((people) => people.forEach((p) => who.append(h('option', { value: p.id, selected: chosen.who === p.id }, p.displayName + (p.id === myId() ? T(' (du)') : '') + (p.guest ? T(' (Gast)') : '')))));
  return h('form', { class: 'comment-task-form', onsubmit: (e) => {
    e.preventDefault();
    if (!who.value) return toast(T('Bitte eine Person wählen'));
    commentOp('task', el.id, { assigneeId: who.value, due: due.value });
    commentPop.taskForm = false;
    renderCommentPop();
  } },
  h('div', { class: 'row' }, who, due),
  h('div', { class: 'row' },
    h('button', { type: 'submit', class: 'btn primary small' }, T('Zuweisen')),
    t ? h('button', { type: 'button', class: 'btn small', onclick: () => { commentOp('task', el.id, { assigneeId: null }); commentPop.taskForm = false; renderCommentPop(); } }, T('Zuweisung entfernen')) : null,
    h('button', { type: 'button', class: 'btn small', onclick: () => { commentPop.taskForm = false; renderCommentPop(); } }, T('Abbrechen'))));
}

function positionComment() {
  if (!commentPop) return;
  const el = getEl(commentPop.id);
  if (!el) return commentGone();
  const sr = stageRect();
  const p = toScreen(el.x, el.y);
  const box = commentPop.box;
  let x = sr.left + p.x + 44, y = sr.top + p.y - 40;
  x = Math.min(innerWidth - box.offsetWidth - 8, x);
  y = Math.max(64, Math.min(innerHeight - box.offsetHeight - 8, y));
  box.style.left = x + 'px';
  box.style.top = y + 'px';
}

// Der Kommentar wurde gelöscht. Ein Entwurf bleibt lesbar, bis man ihn selbst wegklickt; sonst ginge er ohne Hinweis verloren.
function commentGone() {
  if (commentPop.gone) return;
  if (commentPop.voice) rescueVoice(commentPop.voice);
  const draft = commentPop.box.querySelector('textarea')?.value.trim();
  if (!draft) {
    if (commentPop.images.length || commentPop.voice) toast(T('Dieser Kommentar wurde gelöscht. Deine Antwort wurde nicht gesendet.'), 5000);
    closeComment();
    return;
  }
  commentPop.gone = true;
  dropAttached(commentPop);
  const text = h('textarea', { rows: 4, readOnly: true, 'aria-label': T('Dein nicht gesendeter Text') }, draft);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(draft);
      toast(T('Text kopiert'));
    } catch {
      text.select();
      toast(T('Der Browser erlaubt das Kopieren hier nicht: Bitte Strg+C drücken'), 4000);
    }
  };
  commentPop.box.replaceChildren(h('p', { role: 'alert' }, T('Dieser Kommentar wurde gelöscht. Deine Antwort wurde nicht gesendet.')), text,
    h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: copy }, T('Text kopieren')), h('button', { class: 'btn small', onclick: closeComment }, T('Schließen'))));
  text.focus();
  text.select();
}

function closeComment() {
  if (!commentPop) return;
  const el = getEl(commentPop.id);
  commentPop.box.remove();
  commentPop.paintImages = null;
  dropAttached(commentPop);
  const id = commentPop.id;
  commentPop = null;
  app.emit('commentOpen', null);
  // Nie abgeschickter Entwurf: lokalen Platzhalter entfernen, außer sein Text ist aufgehoben
  if (el && el.draft && !refusedDrafts.has(id) && !(el.thread || []).length) applyRemoteOp({ op: 'delete', id });
}

// Gezeichnet wird bei jeder Bewegung auf dem Board. Neu gebaut wird die Liste nur, wenn sich an den Kommentaren etwas geändert hat: Ein Knopf,
// der zwischen Drücken und Loslassen ersetzt wird, reagiert nicht.
let shownComments = '';
const commentsNow = () => JSON.stringify([...app.els.values()].filter((e) => e.type === 'comment').map((e) => [e.id, e.thread, e.resolved, e.task, e.labelId]));
const refreshCommentList = throttle(() => sidePanel === 'comments' && commentsNow() !== shownComments && renderSidePanel(), 250);
app.on('render', () => {
  renderCommentPop();
  if (sidePanel === 'comments') refreshCommentList();
});
app.on('commentMarks', () => {
  renderCommentPop();
  if (sidePanel === 'comments') renderSidePanel();
});
// Mit den Profilen kommen die Kurzbeschreibungen
let bioRound = 0;
app.on('profiles', () => {
  bioRound++;
  renderCommentPop();
});
app.on('session', (what) => {
  if (what !== 'all' && what !== 'commentLabels') return;
  renderCommentPop();
  if (sidePanel === 'comments') renderSidePanel();
});
app.on('view', positionComment);
app.on('overlay', positionComment);
document.addEventListener('pointerdown', (e) => {
  // Angefangener Text geht nicht durch einen Klick daneben verloren
  if (commentPop && [...commentPop.box.querySelectorAll('textarea')].some((t) => t.value.trim())) return;
  if (commentPop && (commentPop.images.length || commentPop.voice || e.target.closest?.('.modal-back, .popover'))) return;
  if (commentPop && !commentPop.gone && !commentPop.box.contains(e.target) && !(e.target.closest && e.target.closest('.el-comment'))) closeComment();
}, true);

/* ================================================================== */
/* Seitenpanel (Frames, Kommentare)                                    */
/* ================================================================== */

let sidePanel = null;
let labelFilter = ''; // gilt, solange das Board offen ist
const side = $('#sidepanel');

export function toggleSidePanel(kind) {
  sidePanel = sidePanel === kind ? null : kind;
  renderSidePanel();
  // Wer das Panel per Tastatur öffnet, landet darin
  if (sidePanel && document.activeElement?.dataset?.panel) document.querySelector('#sidepanel button')?.focus();
}

export function showSidePanel(kind) {
  sidePanel = kind;
  renderSidePanel();
}

export const currentSidePanel = () => sidePanel;

const renderSideThrottled = throttle(() => (sidePanel === 'frames' && refillOutline()) || renderSidePanel(), 500);
app.on('render', () => sidePanel === 'frames' && renderSideThrottled());
// Wer gerade sucht oder filtert, behält Feld und Auswahlliste: Nur die Abschnitte darunter werden neu gezeichnet
const refillOutline = () => {
  const ul = side.querySelector('.outline-tools')?.contains(document.activeElement) && side.querySelector('.frame-list');
  if (ul) fillOutline(ul, frames());
  return !!ul;
};

// Gliederung im Panel „Frames“ (outline.js). Was hier gesucht, gefiltert und eingeklappt ist, gilt, solange die Seite offen ist.
const outline = { q: '', filter: '', closed: new Set(), last: null };
const outlineFilters = () => [['', T('Alle Abschnitte')], ...Object.entries(STATUS).map(([v, [label]]) => [v, label]), ['none', T('Kein Status')], ...(app.baseViewOnly ? [] : [['off', T('Ausgeblendete Folien')]])];
const outlineKeep = () => (!outline.filter ? null : outline.filter === 'off' ? (f) => !!f.slideOff : outline.filter === 'none' ? (f) => !f.stage : (f) => f.stage === outline.filter);
const outlineRows = (list, tree = frameTree(list)) => visibleRows(tree, { closed: outline.closed, q: outline.q, keep: outlineKeep() });

function outlineTools(list, ul) {
  const refill = () => fillOutline(ul, frames());
  const many = h('button', { type: 'button', class: 'btn small outline-all', onclick: () => setSelection(outlineRows(frames()).filter((r) => !r.context).map((r) => r.f.id)) }, T('Alle auswählen'));
  return h('div', { class: 'side-actions outline-tools' },
    h('input', { type: 'search', class: 'outline-search', value: outline.q, placeholder: T('Abschnitt suchen'), 'aria-label': T('Abschnitt suchen'), oninput: (e) => { outline.q = e.target.value; refill(); } }),
    h('select', { 'aria-label': T('Abschnitte filtern'), onchange: (e) => { outline.filter = e.target.value; refill(); } }, outlineFilters().map(([v, label]) => h('option', { value: v, selected: v === outline.filter }, label))),
    app.viewOnly ? null : many);
}

// Klick wählt aus und springt hin. Mit Strg oder dem Kästchen kommt ein Abschnitt zur Auswahl dazu, mit Umschalt alles bis hierher.
function pickSection(e, f, rows) {
  const ids = rows.filter((r) => !r.context).map((r) => r.f.id);
  if (e.shiftKey && outline.last && ids.includes(outline.last) && !app.viewOnly) {
    const [a, b] = [ids.indexOf(outline.last), ids.indexOf(f.id)].sort((x, y) => x - y);
    return setSelection([...new Set([...app.sel, ...ids.slice(a, b + 1)])]);
  }
  outline.last = f.id;
  if ((e.ctrlKey || e.metaKey) && !app.viewOnly) return toggleSection(f);
  revealFolded(f.id);
  setSelection([f.id]);
  fitTo({ x: f.x, y: f.y, w: f.w, h: f.h }, { pad: 40, maxZ: 4 });
}
const toggleSection = (f) => setSelection(app.sel.has(f.id) ? [...app.sel].filter((id) => id !== f.id) : [...app.sel, f.id]);

function fillOutline(ul, list) {
  const focus = ul.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  const tree = frameTree(list), roots = tree.filter((r) => !r.parent), placeOf = new Map();
  for (const group of [roots, ...tree.map((r) => r.kids)]) group.forEach((r, k) => placeOf.set(r.no, [k, group.length]));
  const rows = outlineRows(list, tree), filtered = !!(outline.q.trim() || outline.filter);
  ul.replaceChildren();
  if (list.length && !rows.length) ul.append(h('p', { class: 'muted pad' }, T('Kein Abschnitt passt dazu.')));
  for (const row of rows) {
    const { f, no, level, kids } = row;
    const prev = h('div', { class: 'frame-thumb' });
    const inside = frameChildren(f);
    prev.innerHTML = renderSvgDocument([f, ...inside.filter((k) => !isFolded(k.id))], { bounds: { x: f.x, y: f.y, w: f.w, h: f.h }, padding: 0, board: boardBackground(app.session) }).svg;
    // Nach oben und unten geht es unter Geschwistern: Ein Unterabschnitt bleibt in seinem Abschnitt
    const [k, count] = placeOf.get(no);
    const shut = outline.closed.has(f.id), title = f.title || T('Frame');
    ul.append(h('div', { class: 'frame-item' + (app.sel.has(f.id) ? ' active' : '') + (f.slideOff && !app.baseViewOnly ? ' off' : '') + (row.context ? ' context' : ''), style: level ? { marginLeft: Math.min(level, 5) * 14 + 'px' } : null, 'data-level': level || null, onclick: (e) => pickSection(e, f, rows) },
    h('span', { class: 'frame-lead' },
      kids.length && !filtered ? iconBtn(shut ? 'chevRight' : 'chevDown', shut ? T`Unterabschnitte von „${title}“ ausklappen (${kids.length})` : T`Unterabschnitte von „${title}“ einklappen`, (e) => {
        e.stopPropagation();
        if (shut) outline.closed.delete(f.id);
        else outline.closed.add(f.id);
        fillOutline(ul, frames());
      }, { class: 'outline-fold', 'aria-expanded': String(!shut), 'data-key': 'fold' + f.id }) : null,
      h('span', { class: 'frame-no' }, no),
      app.viewOnly ? null : h('input', { type: 'checkbox', class: 'outline-pick', checked: app.sel.has(f.id), 'aria-label': T`Auswählen: ${title}`, 'data-key': 'pick' + f.id, onclick: (e) => e.stopPropagation(), onchange: () => { outline.last = f.id; toggleSection(f); } })), prev,
    // Der Klick gilt der ganzen Zeile; der Name macht sie mit der Tastatur erreichbar
    h('span', { class: 'frame-name' }, h('button', { type: 'button', class: 'text-btn', 'data-key': 'name' + f.id }, title), frameNotes(f), statusTag(f.stage)),
    app.viewOnly ? null : h('span', { class: 'frame-tools' },
      iconBtn('eyeOff', f.slideOff ? T('Folie einblenden') : T('Folie ausblenden'), (e) => { e.stopPropagation(); setSlideOff([f], !f.slideOff); }, { class: 'frame-off' + (f.slideOff ? ' active' : ''), disabled: !canHideSlide(f) }),
      h('span', { class: 'frame-ord' },
        iconBtn('chevUp', T('Nach oben'), (e) => { e.stopPropagation(); moveFrame(f.id, -1); }, { disabled: filtered || k <= 0 }),
        iconBtn('chevDown', T('Nach unten'), (e) => { e.stopPropagation(); moveFrame(f.id, 1); }, { disabled: filtered || k === count - 1 })))));
  }
  if (focus) ul.querySelector(`[data-key="${CSS.escape(focus)}"]`)?.focus();
}

export const renderSidePanel = () => keepFocus(side, drawSidePanel);
function drawSidePanel() {
  side.classList.toggle('hidden', !sidePanel);
  side.classList.toggle('left', sidePanel === 'shapes');
  document.querySelectorAll('[data-panel]').forEach((b) => {
    b.classList.toggle('active', b.dataset.panel === sidePanel);
    b.setAttribute('aria-pressed', String(b.dataset.panel === sidePanel));
  });
  if (!sidePanel) return;
  if (sidePanel === 'shapes') return mountShapesPanel(side, () => iconBtn('close', T('Schließen'), () => toggleSidePanel('shapes')));
  // Nicht neu aufbauen, während jemand in ein Textfeld des Panels tippt (Checkboxen sind unkritisch)
  const ae = document.activeElement;
  if (side.contains(ae) && ((ae.tagName === 'INPUT' && ae.type !== 'checkbox') || (ae.isContentEditable && !app.viewOnly))) return;
  const focused = sidePanel === 'frames' && side.contains(ae) ? ae.dataset.key : null;
  side.innerHTML = '';
  const close = iconBtn('close', T('Schließen'), () => toggleSidePanel(sidePanel));
  if (sidePanel === 'frames') {
    const list = frames();
    side.append(h('div', { class: 'side-head' }, h('h3', {}, T('Frames')), h('span', { class: 'spacer' }), close));
    side.append(h('div', { class: 'side-actions' },
      h('button', { class: 'btn primary small', disabled: !list.length, onclick: () => app.emit('present', null) }, h('span', { html: ICONS.present }), T('Präsentieren')),
      app.viewOnly ? null : h('button', { class: 'btn small', onclick: () => {
        const c = spotForNewFrame();
        const f = makeElement('frame', c.x, c.y);
        addElements([f]);
        fitTo({ x: f.x, y: f.y, w: f.w, h: f.h });
      } }, h('span', { html: ICONS.plus }), T('Frame'))));
    if (!list.length) side.append(h('p', { class: 'muted pad' }, T('Noch keine Frames. Frames gliedern dein Board in Bereiche und dienen als Folien im Präsentationsmodus.')));
    const ul = h('div', { class: 'frame-list' });
    if (list.length > 1) side.append(outlineTools(list, ul));
    fillOutline(ul, list);
    side.append(ul);
    app.emit('framesPanel', side);
    if (focused) side.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus();
  } else if (sidePanel === 'comments') {
    shownComments = commentsNow();
    const all = [...app.els.values()].filter((e) => e.type === 'comment' && (e.thread || []).length);
    const open = all.filter((e) => !e.resolved);
    const mine = all.filter((e) => e.task && e.task.assigneeId === String(app.user.id) && !e.resolved);
    side.append(h('div', { class: 'side-head' }, h('h3', {}, T`Kommentare (${open.length} offen)`), h('span', { class: 'spacer' }), close));
    const unread = all.filter((e) => isUnread(e.id));
    const filters = [['open', T('Offen')], ['mine', T`Mir zugewiesen${mine.length ? ` (${mine.length})` : ''}`], ...(marksReady() ? [['unread', T`Ungelesen${unread.length ? ` (${unread.length})` : ''}`]] : []), ['all', T('Alle')]];
    const chosen = app.settings.commentFilter || (app.settings.hideResolved ? 'open' : 'all');
    const f = filters.some(([k]) => k === chosen) ? chosen : 'open';
    side.append(h('div', { class: 'side-actions' }, h('div', { class: 'seg' }, filters.map(([k, l]) => h('button', { class: 'btn small' + (f === k ? ' active' : ''), 'data-focus': 'filter:' + k, onclick: () => {
      app.settings.commentFilter = k;
      if (k !== 'unread') app.settings.hideResolved = k !== 'all';
      saveSettings();
      renderSidePanel();
    } }, l)))));
    const labels = commentLabels();
    if (!labels.some((l) => l.id === labelFilter)) labelFilter = '';
    if (labels.length || mayManageLabels()) {
      side.append(h('div', { class: 'side-actions comment-label-filter' },
        labels.length ? h('select', { 'aria-label': T('Nach Label filtern'), onchange: (e) => {
          labelFilter = e.target.value;
          renderSidePanel();
          document.querySelector('.comment-label-filter select')?.focus();
        } }, h('option', { value: '' }, T('Alle Labels')), labels.map((l) => h('option', { value: l.id, selected: l.id === labelFilter }, l.name))) : null,
        mayManageLabels() ? h('button', { class: 'btn small', onclick: openLabels }, h('span', { html: ICONS.tag }), T('Labels …')) : null));
    }
    if (!followsAsked) loadFollows();
    if (follows) side.append(h('label', { class: 'check comment-follow-all' }, h('input', { type: 'checkbox', checked: follows.all, onchange: (e) => setFollow(null, e.target.checked) }), T('Über alle neuen Kommentare benachrichtigen')));
    const list = (f === 'mine' ? mine : f === 'open' ? open : f === 'unread' ? unread : all).filter((c) => !labelFilter || c.labelId === labelFilter).sort((a, b) => (b.thread.at(-1)?.ts || 0) - (a.thread.at(-1)?.ts || 0));
    if (!list.length) side.append(h('p', { class: 'muted pad' }, labelFilter ? T('Keine Kommentare mit diesem Label.') : f === 'unread' ? T('Du hast keinen Kommentar als ungelesen gemerkt.') : f === 'mine' ? T('Dir sind keine offenen Kommentare zugewiesen.') : (app.canComment ? T('Keine Kommentare. Mit dem Kommentar-Werkzeug (C) kannst du überall auf dem Board Feedback hinterlassen und mit @Name jemanden erwähnen.') : T('Noch keine Kommentare.'))));
    for (const c of list) {
      const first = c.thread[0], last = c.thread.at(-1);
      side.append(h('div', { class: 'comment-card' + (c.resolved ? ' resolved' : '') + (isUnread(c.id) ? ' unread' : ''), onclick: (e) => {
        revealFolded(c.id);
        const { x, y } = getEl(c.id) || c; // inzwischen vielleicht verschoben
        fitTo({ x: x - 200, y: y - 200, w: 400, h: 400 }, { maxZ: 1.5 });
        setTimeout(() => {
          openComment(c.id);
          // Mit der Tastatur geöffnet (detail 0): dort weiterschreiben oder lesen
          if (!e.detail) commentPop?.box.querySelector('textarea, button')?.focus();
        }, 320);
      } },
      h('div', { class: 'comment-meta' }, avatar(first.uid, first.author, first.color), h('b', {}, guestName(first.author)), h('span', { class: 'muted' }, relTime(last.ts)), labelOf(c) ? [h('span', { class: 'spacer' }), labelTag(labelOf(c))] : null),
      h('button', { type: 'button', class: 'comment-text text-btn', 'data-focus': 'comment:' + c.id }, messageLabel(first)),
      c.task ? h('div', { class: 'comment-task small' }, h('span', { html: ICONS.tasks }), h('span', {}, c.task.assignee + (c.task.due ? T` · fällig ${fmtDate(c.task.due)}` : ''))) : null,
      c.thread.length > 1 ? h('div', { class: 'muted small' }, T`Antworten: ${c.thread.length - 1}`) : null));
    }
  } else if (sidePanel === 'votes') {
    app.emit('renderVotesPanel', side, close);
  } else {
    app.emit('renderPanel', sidePanel, side, close);
  }
}

function moveFrame(id, d) {
  const list = frames(), arr = moveSection(list, id, d);
  if (!arr) return;
  if (list.some(layerLocked)) return toast(T('Ein Frame liegt auf einer gesperrten Ebene. Entsperre sie, um die Reihenfolge zu ändern.'), 4000);
  act(() => arr.forEach((fr, k) => fr.order !== k + 1 && setEl({ ...getEl(fr.id), order: k + 1 })));
  renderSidePanel();
}

/* ================================================================== */
/* Vorlagen                                                            */
/* ================================================================== */

export function openTemplates() {
  if (app.viewOnly) return toast(T('Das Bearbeiten ist gerade gesperrt'));
  const save = (selection) => {
    m.close();
    app.emit('saveTemplate', selection);
  };
  const gallery = templateGallery((t) => {
    m.close();
    insertTemplate(t);
  }, { showBlank: false });
  const actions = app.guest ? null : h('div', { class: 'tpl-save row wrap' },
    h('button', { class: 'btn small', onclick: () => save(false) }, h('span', { html: ICONS.template }), T('Board als Vorlage speichern …')),
    app.sel.size ? h('button', { class: 'btn small', onclick: () => save(true) }, T('Auswahl als Vorlage speichern …')) : null);
  const m = modal(T('Vorlage einfügen'), h('div', {}, actions, gallery), { wide: true });
}

export function insertTemplate(t) {
  if (!placeElements(t.build())) return;
  markTemplateUsed(t);
  toast(T`Vorlage „${t.name}“ eingefügt`);
  app.emit('templateOffer', t.offer);
}

// Eingefügtes bekommt immer neue Kennungen: Sonst träfe eine eigene Vorlage das Original auf diesem Board und überschriebe es
export function withNewIds(els) {
  const ids = new Map(els.map((e) => [e.id, uid()]));
  const groups = new Map();
  const end = (e) => (e && e.id && ids.has(e.id) ? { ...e, id: ids.get(e.id) } : e);
  // Eine Linie zu etwas, das nicht mitkam, hinge sonst am Original auf diesem Board oder bliebe unsichtbar
  const whole = (e) => e.type !== 'connector' || [e.from, e.to].every((x) => !x?.id || ids.has(x.id));
  const link = (runs) => globalThis.TextRuns.relink(runs, { to: app.boardId, ids, origin: location.origin });
  return els.filter(whole).map((e) => {
    const n = { ...e, id: ids.get(e.id) };
    if (n.runs) n.runs = link(n.runs);
    if (n.body?.runs) n.body = { ...n.body, runs: link(n.body.runs) };
    if (n.groupId) {
      if (!groups.has(n.groupId)) groups.set(n.groupId, uid());
      n.groupId = groups.get(n.groupId);
    }
    if (n.type === 'connector') Object.assign(n, { from: end(n.from), to: end(n.to) });
    if (n.type === 'chart' && ids.has(n.sourceId)) n.sourceId = ids.get(n.sourceId);
    if (n.linkTo) n.linkTo = ids.get(n.linkTo);
    if (n.anchor) n.anchor = ids.has(n.anchor.id) ? { ...n.anchor, id: ids.get(n.anchor.id) } : undefined;
    if (n.blockedBy) n.blockedBy = n.blockedBy.filter((id) => ids.has(id)).map((id) => ids.get(id));
    return n;
  });
}

/** Fügt fertige Elemente (Vorlage, Diagramm, Import) in der Ansichtsmitte ein, ohne Bestehendes zu überdecken. Liefert die eingefügten (left: wie viele fehlen) oder false. */
export function placeElements(source, { select = false } = {}) {
  const fits = withinLimits(source);
  if (!fits.length) return false;
  const els = withNewIds(fits);
  const b = unionRect(els.map((e) => elBounds(e, (id) => els.find((x) => x.id === id))));
  // Nicht über bestehende Inhalte legen
  const c = freeCenter(b.w, b.h);
  const tx = c.x - (b.x + b.w / 2), ty = c.y - (b.y + b.h / 2);
  // Folien kommen hinter die vorhandenen, untereinander in ihrer bisherigen Folge
  const pages = els.filter((e) => e.type === 'frame' && e.kind !== 'topic');
  const slides = pages.some((f) => f.order != null) ? pages.sort(bySlide) : [], first = nextFrameOrder();
  const moved = els.map((e) => {
    const n = { ...e, z: nextZ(), ...(slides.includes(e) ? { order: first + slides.indexOf(e) } : {}) };
    if (n.type === 'connector') {
      if (!n.from.id) n.from = { x: n.from.x + tx, y: n.from.y + ty };
      if (!n.to.id) n.to = { x: n.to.x + tx, y: n.to.y + ty };
      if (Array.isArray(n.waypoints)) n.waypoints = n.waypoints.map((p) => ({ ...p, x: p.x + tx, y: p.y + ty }));
    } else {
      n.x += tx;
      n.y += ty;
    }
    if (n.type === 'sticky') n.author = app.user.name || '';
    return n;
  });
  const placed = addElements(moved, { select: false });
  placed.left += fits.left;
  setSelection(select ? placed.filter((e) => e.type !== 'connector').map((e) => e.id) : []);
  fitTo({ x: b.x + tx, y: b.y + ty, w: b.w, h: b.h }, { maxZ: 1 });
  return placed.length ? placed : false;
}

/* ================================================================== */
/* Export / Import                                                     */
/* ================================================================== */

async function exportPng(selection = false) {
  try {
    const els = selection ? collectForCopy([...app.sel]) : [...app.els.values()];
    if (!els.length) return toast(T('Nichts zu exportieren'));
    toast(T('PNG wird erstellt …'));
    const url = await pngDataUrl(els, { scale: 2, board: boardBackground(app.session), look: exportLook() });
    download(safeName(app.name) + '.png', url);
    toast(T('PNG exportiert') + gapNote());
  } catch (e) {
    exportFailed(e);
  }
}

async function exportSvg() {
  try {
    const els = [...app.els.values()];
    if (!els.length) return toast(T('Nichts zu exportieren'));
    await iconsFor(els);
    download(safeName(app.name) + '.svg', new Blob([svgString(els, { look: exportLook(), board: boardBackground(app.session) })], { type: 'image/svg+xml' }));
    toast(T('SVG exportiert') + gapNote());
  } catch (e) {
    exportFailed(e);
  }
}

async function exportJson() {
  try {
    // Einheitliche Form und Reihenfolge: Sonst zeigte die Datei, welche Elemente hier entstanden
    const elements = [...app.els.values()].filter((e) => !e.hidden).sort(renderOrder).map(globalThis.ElementForm.tidy);
    if (!elements.length) return toast(T('Nichts zu exportieren'));
    let docs = 0; // Dokumente, deren Inhalt sich nicht holen ließ
    const boardNotes = await api(`/api/boards/${encodeURIComponent(app.boardId)}/board-notes`, { quiet: true }).catch(() => null);
    const data = { format: 'vibeboard', version: 1, name: app.name, exportedAt: new Date().toISOString(),
      ...(app.boardMeta?.description ? { description: app.boardMeta.description } : {}), ...(app.boardMeta?.icon ? { icon: app.boardMeta.icon } : {}), elements: await bringDocs(elements, null, (n) => (docs = n)),
      ...(app.session.cardFields?.length ? { cardFields: app.session.cardFields } : {}), ...(app.session.layers?.length ? { layers: app.session.layers } : {}),
      ...(app.session.commentLabels?.length ? { commentLabels: app.session.commentLabels } : {}),
      ...(boardBackground(app.session) ? { background: boardBackground(app.session) } : {}),
      ...(app.session.startView ? { startView: app.session.startView } : {}), ...(boardNotes?.text ? { boardNotes: { text: boardNotes.text, runs: boardNotes.runs } } : {}) };
    data.source = sourceOf(data, app.boardId);
    download(safeName(app.name) + '.vibeboard.json', new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
    // Sprechernotizen liest nur, wer bearbeitet; allen anderen verrät der Server nicht, ob es welche gibt
    const gaps = { ...gapsOf(elements), docs, boardNotes: !boardNotes }, ids = new Set(elements.map((e) => e.id));
    if (mayReadNotes()) {
      await api(`/api/boards/${encodeURIComponent(app.boardId)}/slide-notes`, { quiet: true }).then(({ notes }) => {
        gaps.speakerNotes = notes.filter((n) => n.text && ids.has(n.id)).length;
      }, () => (gaps.notesUnknown = 1));
    }
    if (!(await showGaps(T('JSON-Datei exportiert'), T('Die Datei enthält alle Elemente, die du siehst, aber nicht:'), gaps))) toast(T('JSON-Datei exportiert'));
  } catch (e) {
    exportFailed(e);
  }
}

// Bilddateien und Druck sehen aus wie die eigene Ansicht
const exportLook = () => ({ lineJumps: !!app.settings.lineJumps, colorSigns: !!app.settings.colorSigns, synced: app.syncedExport });

// Dateien verlassen die Anwendung: Privates und verborgene Bereiche bleiben außen vor
export function exportable() {
  const hidden = globalThis.ConcealOps ? globalThis.ConcealOps.concealedIds([...app.els.values()]) : new Set();
  // Eingeklappte Mindmap-Äste fehlen wie auf dem Board
  const open = (e) => !e.hidden && !e.priv && !hidden.has(e.id) && !isFolded(e.id);
  // Ein Diagramm trägt die Werte seiner Tabelle
  const usable = (e) => open(e) && e.type !== 'comment' && !(e.type === 'chart' && getEl(e.sourceId) && !open(getEl(e.sourceId)));
  return { usable, all: [...app.els.values()].filter(usable), slides: frames().filter((f) => usable(f) && !f.concealed) };
}

// Zusatz unter dem Namen im Panel „Frames“
function frameNotes(f) {
  const notes = [f.slideOff && !app.baseViewOnly ? T('ausgeblendet') : '', app.session.startView?.frame === f.id ? T('Startansicht') : ''].filter(Boolean);
  return notes.length ? h('small', {}, notes.join(' · ')) : null;
}

// PDF und Druck zeigen, was die Präsentation zeigt: Ausgeblendete Folien fehlen. PowerPoint kennt sie selbst und erhält sie ausgeblendet.
function shownPages() {
  const open = exportable();
  const slides = open.slides.filter((f) => !f.slideOff);
  return { ...open, slides, off: open.slides.length - slides.length };
}
const gapNote = () => {
  const n = takeMissing();
  return n ? T` · Nicht darstellbar und darum ausgelassen: ${n}` : '';
};
// Was dabei fehlte, gehört nicht zur nächsten Ausgabe
const exportFailed = (e) => {
  takeMissing();
  toast(T('Export fehlgeschlagen: ') + e.message);
};
const offNote = (n) => (!n ? '' : n === 1 ? T(' (1 ausgeblendete Folie ausgelassen)') : T` (${n} ausgeblendete Folien ausgelassen)`);
const ALL_OFF = T('Alle Folien sind ausgeblendet. Einblenden lassen sie sich im Panel „Frames“ und im Kontextmenü.');

// Je Frame eine Seite, ohne Frames das ganze Board. Bilder außerhalb der Seite kosten nur Speicher. Alles andere bleibt, Verbindungen brauchen ihre Ziele.
function pdfPages({ all, slides }) {
  const look = exportLook(), board = boardBackground(app.session);
  const onPage = (b) => all.filter((e) => e.type !== 'image' || rectsIntersect(bounds(e), b));
  return slides.length
    ? slides.map((f, i) => {
      const b = { x: f.x, y: f.y, w: f.w, h: f.h };
      return { bounds: b, padding: 0, look, board, elements: onPage(b), title: f.title || T`Folie ${i + 1}` };
    })
    : [{ padding: 40, look, board, elements: all, title: app.name }];
}

async function exportPdf() {
  try {
    const open = shownPages();
    if (!open.all.length) return toast(T('Nichts zu exportieren'));
    if (open.off && !open.slides.length) return toast(ALL_OFF, 5000);
    const pages = pdfPages(open);
    const file = await pdfFile(pages, app.name, (n, total) => toast(T`PDF wird erstellt: Seite ${n} von ${total}`, 60000));
    download(safeName(app.name) + '.pdf', file);
    toast((pages.length === 1 ? T('PDF mit 1 Seite exportiert') : T`PDF mit ${pages.length} Seiten exportiert`) + offNote(open.off) + gapNote());
  } catch (e) {
    exportFailed(e);
  }
}

// Nur die gewählten Frames, in der Reihenfolge des Panels: ein PDF mit einer Seite je Frame oder je Frame ein Bild.
// Wer eine ausgeblendete Folie eigens auswählt, bekommt sie auch.
const chosenFrames = () => (app.canCopy && selectedEls().some((e) => e.type === 'frame') ? exportable().slides.filter((f) => app.sel.has(f.id)) : []);
async function exportFrames(kind) {
  try {
    const slides = chosenFrames();
    if (!slides.length) return toast(T('Nichts zu exportieren'));
    const pages = pdfPages({ all: exportable().all, slides });
    const names = new Map();
    const fileName = (title) => {
      const base = safeName(`${app.name}_${title}`), n = (names.get(base.toLowerCase()) || 0) + 1;
      names.set(base.toLowerCase(), n);
      return n > 1 ? `${base}_${n}` : base;
    };
    if (kind === 'pdf') {
      const name = pages.length === 1 ? pages[0].title : app.name;
      const file = await pdfFile(pages, name, (n, total) => toast(T`PDF wird erstellt: Seite ${n} von ${total}`, 60000));
      download((pages.length === 1 ? fileName(name) : safeName(app.name)) + '.pdf', file);
      return toast((pages.length === 1 ? T('PDF mit 1 Seite exportiert') : T`PDF mit ${pages.length} Seiten exportiert`) + gapNote());
    }
    for (const [i, p] of pages.entries()) {
      toast(T`PNG wird erstellt: Bild ${i + 1} von ${pages.length}`, 60000);
      download(fileName(p.title) + '.png', await pngBlob(p.elements, { scale: 2, board: p.board, look: p.look, bounds: p.bounds, padding: 0 }));
      // Mehrere Dateien kurz nacheinander verschlucken manche Browser
      if (i < pages.length - 1) await new Promise((done) => setTimeout(done, 300));
    }
    return toast((pages.length === 1 ? T('PNG exportiert') : T`${pages.length} PNG-Dateien exportiert`) + gapNote());
  } catch (e) {
    return exportFailed(e);
  }
}

// Die geprüfte Fassung eines Frames als PDF: nach den Regeln für Exporte und nur mit dem, was zur Prüfung gehört. Was bloß in den Frame ragt, fehlt,
// denn seine Änderung hätte die Genehmigung nicht aufgehoben. false: Der Frame lässt sich nicht exportieren.
export async function exportReviewedPdf(id, name) {
  const open = exportable();
  const slides = open.slides.filter((f) => f.id === id);
  if (!slides.length || !app.canCopy) return false;
  toast(T('PDF wird vorbereitet …'), 60000);
  download(safeName(name) + '.pdf', await pdfFile(pdfPages({ all: globalThis.ReviewArea.content(slides[0], open.all, getEl), slides }), name));
  toast(T('PDF mit 1 Seite exportiert') + gapNote());
  return true;
}

// Dieselben Regeln wie bei PDF und PowerPoint: nichts Privates, Verborgenes oder Eingeklapptes, keine Kommentare
const usableSelection = () => {
  const { usable } = exportable();
  return collectForCopy([...app.sel]).filter((e) => usable(e) && !e.concealed);
};

function exportCsv(selection = false) {
  try {
    const { usable, all } = exportable();
    const open = (e) => usable(e) && !e.concealed;
    // Auch die Spalte „Frame“ nennt nur, was selbst in die Datei dürfte
    const { csv, count } = boardCsv(selection ? usableSelection() : all.filter(open), elementLabel, open, app.session.cardFields || []);
    if (!count) return toast(T('Nichts zu exportieren'));
    download(safeName(app.name) + '.csv', new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    toast(count === 1 ? T('CSV-Datei mit 1 Zeile exportiert') : T`CSV-Datei mit ${count} Zeilen exportiert`);
  } catch (e) {
    exportFailed(e);
  }
}

function exportTableCsv(id) {
  try {
    const el = getEl(id);
    if (!el || !exportable().usable(el)) return toast(T('Nichts zu exportieren'));
    download(safeName(`${app.name}_${T('Tabelle')}`) + '.csv', new Blob([tableCsv(el)], { type: 'text/csv;charset=utf-8' }));
    toast(T('Tabelle als CSV exportiert'));
  } catch (e) {
    exportFailed(e);
  }
}

async function copyAsImage() {
  const els = usableSelection();
  if (!els.length) return toast(T('Nichts zu kopieren'));
  const asFile = { label: T('Als PNG exportieren'), onClick: () => exportPng(true) };
  if (!navigator.clipboard?.write || !globalThis.ClipboardItem) return toast(T('Dieser Browser kann hier keine Bilder kopieren.'), 7000, asFile);
  let failed = null;
  // Der Browser bekommt das Bild als Versprechen: Safari und Firefox erlauben das Kopieren nur unmittelbar nach dem Klick
  const image = pngBlob(els, { scale: 2, board: boardBackground(app.session), look: exportLook() }).catch((e) => {
    failed = e;
    throw e;
  });
  image.catch(() => {});
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': image })]);
    toast(T('Als Bild kopiert') + gapNote());
  } catch {
    takeMissing();
    if (failed) toast(T('Kopieren nicht möglich: ') + failed.message, 5000);
    else toast(T('Der Browser hat das Kopieren nicht erlaubt.'), 7000, asFile);
  }
}

async function copyAsText() {
  const text = plainText(usableSelection());
  if (!text) return toast(T('Die Auswahl enthält keinen Text'));
  let done = false;
  if (navigator.clipboard?.writeText) done = await navigator.clipboard.writeText(text).then(() => true, () => false);
  toast(done || copyViaField(text) ? T('Als Text kopiert') : T('Der Browser hat das Kopieren nicht erlaubt.'));
}

/* ---------------- Startansicht des Boards ---------------- */

// Rechteck der Startansicht; null, wenn keine gilt oder der Frame für diese Person nicht (mehr) da ist
function startRect() {
  const v = app.session.startView;
  if (!v) return null;
  if (!v.frame) return [v.x, v.y, v.w, v.h].every(Number.isFinite) && v.w > 0 && v.h > 0 ? { rect: v, pad: 0 } : null;
  const f = getEl(v.frame);
  return f && f.type === 'frame' && !f.hidden ? { rect: { x: f.x, y: f.y, w: f.w, h: f.h }, pad: 40 } : null;
}

export function goToStart(animate = true) {
  const s = startRect();
  if (s) fitTo(s.rect, { pad: s.pad, maxZ: 8, animate });
  return !!s;
}

function setStartView(startView) {
  app.sync.op({ op: 'startView', startView });
  toast(startView ? T('Startansicht festgelegt. Sie gilt für alle, die das Board zum ersten Mal öffnen.') : T('Startansicht entfernt'), 4000);
}

// Ansichten und Fokus legt nur fest, wer das Board verwaltet; so lange ist auch die einfache Startansicht für andere gesperrt
const fixedStart = () => !!(app.session.startView?.view || app.session.startView?.focus);
const mayStartView = () => !app.viewOnly && (app.realRole === 'owner' || !fixedStart());

const startFrameItem = (f) => (app.session.startView?.frame === f.id
  ? { label: T('Startansicht entfernen'), icon: 'fit', onClick: () => setStartView(null) }
  : { label: T('Als Startansicht festlegen'), icon: 'fit', onClick: () => setStartView({ frame: f.id }) });

// Nur was alle sehen dürfen; der Server prüft dasselbe (isPublic)
export const isStartFrame = (e) => e?.type === 'frame' && e.kind !== 'topic' && !e.hidden && !e.priv && !e.concealed && !globalThis.ConcealOps.concealedIds(app.els).has(e.id);

function startViewItems() {
  const sel = selectedEls();
  const f = sel.length === 1 && isStartFrame(sel[0]) ? sel[0] : null;
  return [
    fixedStart() ? { label: T('Zur Standardansicht'), icon: 'fit', onClick: () => app.emit('showStartView') } : startRect() ? { label: T('Zur Startansicht'), icon: 'fit', onClick: () => goToStart() } : null,
    app.realRole === 'owner' && !app.viewOnly ? { label: T('Standardansicht …'), icon: 'settings', onClick: () => app.emit('openStartView') } : null,
    !mayStartView() ? null : { label: T('Aktuellen Ausschnitt als Startansicht'), icon: 'fit', onClick: () => {
      const { x, y, w, h: height } = visibleRect();
      setStartView({ x, y, w, h: height });
    } },
    f && mayStartView() && app.session.startView?.frame !== f.id ? { label: T('Gewählten Frame als Startansicht'), icon: 'frame', onClick: () => setStartView({ frame: f.id }) } : null,
    app.session.startView && mayStartView() ? { label: T('Startansicht entfernen'), icon: 'close', onClick: () => setStartView(null) } : null,
  ].filter(Boolean);
}

app.on('session', (what) => (what === 'startView' || what === 'all') && sidePanel === 'frames' && renderSidePanel());

async function printPdf() {
  try {
    // Dieselbe Auswahl wie die PDF-Datei: nichts Privates oder Verborgenes
    const open = shownPages();
    if (!open.all.length) return toast(T('Nichts zu exportieren'));
    if (open.off && !open.slides.length) return toast(ALL_OFF, 5000);
    if (open.off) toast(T('PDF drucken') + offNote(open.off), 5000);
    await printFrames(pdfPages(open), app.name);
    const gap = gapNote();
    if (gap) toast(T('PDF drucken') + gap, 5000);
  } catch (e) {
    takeMissing();
    toast(e.message);
  }
}

// Datei aus draw.io, PowerPoint oder Visio: wird zu normalen, bearbeitbaren Elementen
async function importForeign(file) {
  if (app.viewOnly) return toast(T('Du darfst dieses Board nur ansehen.'));
  toast(T`„${file.name}“ wird importiert …`);
  try {
    const { readForeign, showNotes } = await import('./import-file.js');
    const { elements, skipped, notes } = await readForeign(file);
    if (!elements.length) return toast(T('Keine Elemente gefunden'));
    const made = pasteElements(elements, viewCenter()), n = made.length;
    if (n) fitTo(selectionBounds(), { maxZ: 1 });
    if (notes?.length) return await showNotes(n, made.left ? [...notes, { text: T('Elemente mit zu langem Text, zu vielen Punkten oder einer Lage weit außerhalb'), n: made.left }] : notes);
    const missing = (skipped || 0) + made.left;
    toast(missing ? T`${n} Elemente importiert, ${missing} nicht übernommen (z. B. Diagramme oder SmartArt)` : n === 1 ? T('1 Element importiert') : T`${n} Elemente importiert`, 5000);
  } catch (e) {
    toast(e.message, 6000);
  }
}

async function exportPptx() {
  toast(T('PowerPoint-Datei wird erstellt …'));
  try {
    const { buildPptx } = await import('./pptx-export.js');
    const { usable, all, slides: list } = exportable();
    const slides = list.length
      ? list.map((f) => ({ bounds: { x: f.x, y: f.y, w: f.w, h: f.h }, elements: sortForRender(frameChildren(f).filter(usable)), title: f.title, off: !!f.slideOff, frame: f, board: boardBackground(app.session) }))
      : [{ bounds: unionRect(all.map(bounds)), elements: sortForRender(all), board: boardBackground(app.session) }];
    if (!all.length) return toast(T('Nichts zu exportieren'));
    download(safeName(app.name) + '.pptx', await buildPptx(slides, getEl));
    toast((slides.length === 1 ? T('1 Folie exportiert') : T`${slides.length} Folien exportiert`) + gapNote());
  } catch (e) {
    exportFailed(e);
  }
}

// Das ganze Board auf ein Zeichenblatt. Was fehlt (Privates, Verborgenes, Kommentare), entscheidet exportable wie bei den übrigen Formaten.
async function exportVsdx() {
  const all = exportable().all.filter((e) => !e.concealed);
  if (!all.length) return toast(T('Nichts zu exportieren'));
  toast(T('Visio-Datei wird erstellt …'));
  try {
    const { buildVsdx } = await import('./vsdx-export.js');
    const { blob, missing } = await buildVsdx(sortForRender(all), getEl, app.name, boardBackground(app.session));
    download(safeName(app.name) + '.vsdx', blob);
    toast(!missing ? T('Visio-Datei erstellt') : missing === 1 ? T('Visio-Datei erstellt, 1 Element ließ sich nicht übernehmen') : T`Visio-Datei erstellt, ${missing} Elemente ließen sich nicht übernehmen`, 4000);
  } catch (e) {
    exportFailed(e);
  }
}

// Prozessmodell: gewählte Frames mit ihrem Inhalt, sonst die Auswahl, sonst das ganze Board. Was hinausdarf, entscheidet exportable.
async function exportBpmn(selection = false) {
  if (!app.canCopy) return;
  const all = exportable().all.filter((e) => !e.concealed);
  const picked = selection ? new Set(usableSelection().map((e) => e.id)) : null;
  const chosen = selection ? chosenFrames() : [];
  try {
    const { buildBpmn } = await import('./bpmn-export.js');
    const name = chosen.length === 1 ? chosen[0].title || app.name : app.name;
    const { xml, count, notes } = buildBpmn(picked ? all.filter((e) => picked.has(e.id)) : all, name);
    if (!count) return toast(T('Keine BPMN-Formen gefunden. Sie stehen im Panel „Alle Formen“ unter „BPMN (Prozesse)“.'), 6000);
    download(safeName(chosen.length === 1 ? `${app.name}_${name}` : app.name) + '.bpmn', new Blob([xml], { type: 'application/xml' }));
    if (!notes.length) return toast(T('BPMN-Datei erstellt'));
    const m = modal(T('BPMN-Datei erstellt'), h('div', { class: 'form bpmn-notes' },
      h('p', {}, T('Nicht alles ließ sich in BPMN ausdrücken. Das fehlt in der Datei oder ist dort vereinfacht:')),
      h('ul', {}, notes.map((x) => h('li', {}, `${x.text}: ${x.n}`))),
      h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn primary', onclick: () => m.close() }, T('Schließen')))));
  } catch (e) {
    toast(T('Export fehlgeschlagen: ') + e.message, 6000);
  }
}

const importInput = h('input', { type: 'file', accept: '.json,application/json,.drawio,.pptx,.vsdx', style: { display: 'none' } });
document.body.append(importInput);
importInput.addEventListener('change', () => {
  if (importInput.files[0]) importFile(importInput.files[0]);
  importInput.value = '';
});

// Beschreibung und Symbol einer JSON-Datei, wie die Hintergrundfarbe: nur auf ein leeres Board, und nur, was es noch nicht hat
function importAbout(data) {
  if (app.guest || app.els.size) return;
  const body = {};
  for (const [k, max] of [['description', 300], ['icon', 40]]) if (typeof data[k] === 'string' && data[k] && !app.boardMeta?.[k]) body[k] = data[k].slice(0, max);
  if (Object.keys(body).length) api(`/api/boards/${encodeURIComponent(app.boardId)}`, { method: 'PATCH', body, quiet: true }).catch(() => {}); // Die Elemente zählen, nicht die Angaben
}

// Die Nummer einer Person an einer Karte gilt nur, wenn sie auf diesem Board zu demselben Namen gehört: Die Datei kann aus einer anderen Installation sein
async function withOwnPeople(list) {
  const co = (e) => (Array.isArray(e.coAssignees) ? e.coAssignees : []);
  if (!list.some((e) => e.type === 'card' && (e.assigneeId || co(e).some((p) => p?.id)))) return list;
  const people = new Map((await boardPeople({ hint: false })).map((p) => [String(p.id), p.displayName]));
  const fits = (id, name) => people.has(String(id)) && people.get(String(id)) === name;
  return list.map((e) => (e.type !== 'card' ? e : {
    ...e, assigneeId: fits(e.assigneeId, e.assignee) ? e.assigneeId : undefined,
    ...(co(e).length ? { coAssignees: co(e).map((p) => (p?.id && !fits(p.id, p.name) ? { ...p, id: undefined } : p)) } : {}),
  }));
}

async function importFile(file) {
  if (app.viewOnly) return toast(T('Du darfst dieses Board nur ansehen.'));
  if (/\.(drawio|pptx|vsdx)$/i.test(file.name)) return importForeign(file);
  try {
    const data = JSON.parse(await file.text());
    const list = Array.isArray(data) ? data : Array.isArray(data.elements) ? data.elements : Object.values(data.elements || {});
    // Eine JSON-Datei ohne Board-Elemente ist kein Export, sondern ein Dokument – als Dateianhang ablegen
    if (!list.length || !list.every((e) => e && typeof e === 'object' && typeof e.type === 'string')) return app.emit('dropFile', file);
    const wanted = list.filter((e) => e.type !== 'comment');
    if (!wanted.length) return toast(T('Keine Elemente gefunden (Kommentare werden nicht importiert)'));
    importAbout(data);
    const gaps = { config: importConfig(data), comments: list.length - wanted.length, boardNotes: !!data.boardNotes?.text, startView: !!data.startView };
    const made = pasteElements(await withOwnPeople(wanted), viewCenter(), { from: typeof data.source === 'string' ? data.source : null });
    const count = new Set(made.map((e) => e.id)).size; // gleiche Kennungen in der Datei ergeben ein Element
    gaps.tooLarge = made.left;
    gaps.invalid = wanted.length - made.left - count;
    if (count) fitTo(selectionBounds(), { maxZ: 1 });
    toast(count === 1 ? T('1 Element importiert') : T`${count} Elemente importiert`);
    // Ob ein Anhang auf diesem Board liegt und die Person ihn verwenden darf, entscheidet der Server. Erst danach steht fest, was fehlt.
    const filesOn = () => gapsOf(made.map((e) => getEl(e.id)).filter(Boolean)).files, files = filesOn();
    for (let i = 0; files && i < 100 && (app.sync.pending || app.sync.sending.length); i++) await new Promise((r) => setTimeout(r, 100));
    gaps.files = files - filesOn();
    await showGaps(T('Import abgeschlossen'), T('Das wurde nicht übernommen:'), gaps);
  } catch {
    toast(T('Datei konnte nicht importiert werden'));
  }
}
app.on('importFile', importFile);

const uploadLabel = () => (filesAllowed() ? T('Bild oder Datei hier einfügen …') : T('Bild hier einfügen …'));

const BPMN_KEYS = new Set(SHAPE_PACKS.find((p) => p.id === 'bpmn').keys.filter((k) => k !== 'roundrect' && k !== 'annotleft'));
const isBpmnShape = (e) => e.type === 'shape' && BPMN_KEYS.has(e.shape);

// Auch die Befehlssuche bietet diese Einträge an
export const exportItems = () => (!app.canCopy ? [] : [
  { header: T('Exportieren') },
  { label: T('Als PNG-Bild'), icon: 'image', onClick: () => exportPng(false) },
  app.sel.size ? { label: T('Auswahl als PNG'), icon: 'image', onClick: () => exportPng(true) } : null,
  { label: T('Als SVG-Vektorgrafik'), icon: 'shape', onClick: exportSvg },
  { label: T('Als PDF-Datei'), icon: 'present', onClick: exportPdf },
  chosenFrames().length ? { label: chosenFrames().length === 1 ? T('Gewählten Frame als PDF') : T('Gewählte Frames als PDF'), icon: 'present', onClick: () => exportFrames('pdf') } : null,
  chosenFrames().length ? { label: chosenFrames().length === 1 ? T('Gewählten Frame als PNG') : T('Gewählte Frames als PNG'), icon: 'image', onClick: () => exportFrames('png') } : null,
  { label: T('PDF drucken (Text markierbar)'), icon: 'present', onClick: printPdf },
  { label: T('Als PowerPoint-Datei'), icon: 'present', onClick: exportPptx },
  { label: T('Als Visio-Zeichnung'), icon: 'shape', onClick: exportVsdx },
  { label: T('Als BPMN-Datei (Prozessmodell)'), icon: 'diagram', onClick: () => exportBpmn(false) },
  app.sel.size ? { label: T('Auswahl als BPMN-Datei'), icon: 'diagram', onClick: () => exportBpmn(true) } : null,
  { label: T('Als CSV-Tabelle'), icon: 'table', onClick: () => exportCsv(false) },
  app.sel.size ? { label: T('Auswahl als CSV'), icon: 'table', onClick: () => exportCsv(true) } : null,
  { label: T('Als JSON-Datei (Backup)'), icon: 'download', onClick: exportJson },
]);

// Nur, wenn die Administration sie eingeschaltet hat. Inkognito bleibt sie aus: Der Suchtext ginge an einen Dritten.
const imageSearchItem = (at = null) => (app.features?.imageSearch && !app.sync?.incognito ? { label: T('Bilder im Web suchen …'), icon: 'search', onClick: () => app.emit('openImageSearch', at) } : null);

// KI-Funktionen (ai-tools.js). Ob sie wirklich erlaubt sind, prüft der Server bei jeder Anfrage.
export const aiOffered = () => !!app.features?.ai && !app.viewOnly && !app.sync?.incognito;

// Inkognito gesperrt wie andere neue Dateien
const cloudItem = (at = null) => (app.features?.cloudFiles && !app.sync?.incognito ? { label: T('Datei aus Nextcloud oder WebDAV …'), icon: 'folder', onClick: () => app.emit('openCloudFiles', at) } : null);

export const importItems = () => (app.viewOnly ? [] : [
  { header: T('Importieren') },
  { label: T('Inhalte aus Datei importieren (JSON, draw.io, PowerPoint, Visio) …'), icon: 'upload', onClick: () => importInput.click() },
  { label: T('Tabelle aus Datei (Excel, OpenDocument, CSV) …'), icon: 'table', onClick: () => app.emit('importTable') },
  { label: T('Karten aus CSV / Jira-Export …'), icon: 'card', onClick: () => app.emit('openCsvImport') },
  app.guest ? null : { label: T('Jira / Azure DevOps verbinden …'), icon: 'link', onClick: () => app.emit('openTracker') },
  { label: T('Diagramm aus Text (Mermaid, PlantUML) …'), icon: 'diagram', onClick: () => app.emit('openDiagramText') },
  { label: T('Dokument aus einer Markdown-Datei …'), icon: 'doc', onClick: () => app.emit('importDoc') },
  { label: T('Organigramm …'), icon: 'users', onClick: () => app.emit('openOrgChart') },
  aiOffered() ? { label: T('Diagramm oder Mindmap mit KI …'), icon: 'diagram', onClick: () => app.emit('openAiDiagram') } : null,
  '-',
  { header: T('Auf das Board legen') },
  { label: filesAllowed() ? T('Bild oder Datei einfügen') : T('Bild einfügen'), icon: 'image', onClick: () => pickFile() },
  filesAllowed() ? { label: T('Datei als Anhang einfügen (PDF, Office, Text, Ton, Video) …'), icon: 'file', onClick: () => app.emit('pickFile') } : null,
  app.features?.urlImports ? { label: T('Über Webadresse einfügen …'), icon: 'link', onClick: () => app.emit('insertFromUrl') } : null,
  cloudItem(),
  imageSearchItem(),
  { label: T('Layout-Baustein einfügen …'), icon: 'template', onClick: () => app.emit('openLayoutBlocks') },
]);

const templateItems = () => (app.guest || !app.canCopy ? [] : [
  { label: T('Board als Vorlage speichern …'), icon: 'template', onClick: () => app.emit('saveTemplate', false) },
  app.sel.size ? { label: T('Auswahl als Vorlage speichern …'), icon: 'template', onClick: () => app.emit('saveTemplate', true) } : null,
]);

// Für Bildschirmleser und Tastatur: Der Fokus landet im geöffneten Panel
function openPanel(kind) {
  showSidePanel(kind);
  side.querySelector('button')?.focus();
}

async function duplicateBoard() {
  try {
    const r = await api(`/api/boards/${encodeURIComponent(app.boardId)}/duplicate`, { method: 'POST' });
    toast(T('Board dupliziert – die Kopie gehört dir'), 6000, { label: T('Öffnen'), onClick: () => (location.href = '/board/' + r.id) });
  } catch (e) {
    toast(e.message);
  }
}

async function toggleFavorite() {
  const on = !app.boardMeta.favorite;
  if (await setFavorite(app.boardId, on)) app.boardMeta.favorite = on;
}

// Eingetragen wird die Antwort des Servers; andere Verbundene erfahren sie über die Echtzeit-Verbindung
const editBoardTags = () => openBoardTags({ id: app.boardId, name: app.name, tags: app.boardMeta.tags || [] }, { readOnly: app.viewOnly, onSaved: (tags) => (app.boardMeta.tags = tags) });

const editBoardInfo = () => openBoardInfo({ id: app.boardId, name: app.name, ...app.boardMeta }, { readOnly: app.viewOnly });

async function moveBoard() {
  try {
    const d = await api('/api/boards');
    const b = [...d.owned, ...d.shared].find((x) => String(x.id) === String(app.boardId)) || { id: app.boardId, team: app.boardMeta?.team || null, folders: [] };
    openFolderDialog({ ...b, name: app.name }, d.folderList.filter((f) => !f.teamId || d.teams.find((t) => t.id === f.teamId)?.role !== 'external'));
  } catch (e) {
    toast(e.message);
  }
}

async function deleteBoard() {
  if (!(await confirmDialog(T('Board löschen'), T`„${app.name}“ kommt in den Papierkorb und ist für alle Mitglieder nicht mehr erreichbar. Du kannst es dort wiederherstellen, bis es nach Ablauf der Frist endgültig gelöscht wird.`, T('In den Papierkorb'), true))) return;
  app.deleting = true;
  try {
    await api('/api/boards/' + encodeURIComponent(app.boardId), { method: 'DELETE' });
    location.href = '/';
  } catch (e) {
    app.deleting = false;
    toast(e.message);
  }
}

// Boardmenü neben dem Namen. Die Rechte prüft der Server; hier erscheint nur, was die Rolle überhaupt kann.
export const boardMenuItems = () => {
  const imports = importItems();
  return [
    app.canCopy ? { label: T('Exportieren'), icon: 'download', items: exportItems } : null,
    imports.length ? { label: T('Importieren'), icon: 'upload', items: importItems } : null,
    ...templateItems(),
    '-',
    app.viewOnly ? null : { label: T('Verlauf'), icon: 'history', key: 'versions', onClick: () => openPanel('versions') },
    { label: T('Aktivität'), icon: 'activity', key: 'activity', onClick: () => openPanel('activity') },
    app.guest || app.sync?.incognito ? null : { label: T('Neuigkeiten'), icon: 'bell', key: 'news', onClick: () => openPanel('news') },
    app.viewOnly && !app.session.layers?.length ? null : { label: T('Ebenen'), icon: 'layers', key: 'layers', onClick: () => openPanel('layers') },
    app.viewOnly ? null : { label: T('Kartenfelder …'), icon: 'card', onClick: () => app.emit('openCardFields') },
    { label: T('Notizen zum Board'), icon: 'edit', key: 'boardNotes', onClick: () => openPanel('boardNotes') },
    { label: T('Elementliste'), icon: 'list', onClick: openElementList },
    { label: T('Dateien auf diesem Board …'), icon: 'file', onClick: () => app.emit('openFiles') },
    { label: T('Barrierefreiheit prüfen'), icon: 'check', onClick: () => app.emit('openA11yCheck') },
    startViewItems().length ? { label: T('Startansicht'), icon: 'fit', items: startViewItems } : null,
    app.viewOnly ? null : { label: T('Hintergrundfarbe …'), icon: 'opacity', onClick: () => app.emit('openBackground') },
    '-',
    app.guest ? null : { label: app.boardMeta?.favorite ? T('Aus Favoriten entfernen') : T('Zu Favoriten hinzufügen'), icon: 'star', onClick: toggleFavorite },
    { label: app.viewOnly ? T('Schlagwörter des Boards') : T('Schlagwörter des Boards …'), icon: 'tag', onClick: editBoardTags },
    { label: app.viewOnly ? T('Beschreibung und Status') : T('Beschreibung und Status …'), icon: 'edit', key: 'boardInfo', onClick: editBoardInfo },
    app.guest || !app.canCopy ? null : { label: T('Board duplizieren'), icon: 'copy', onClick: duplicateBoard },
    app.guest ? null : { label: T('In Ordner verschieben …'), icon: 'folder', onClick: moveBoard },
    !app.guest && !app.archived && ['viewer', 'commenter'].includes(app.role) ? { label: T('Mehr Rechte anfragen …'), icon: 'share', onClick: () => openAccessRequestDialog(app.boardId, app.role) } : null,
    !app.guest && app.boardMeta?.needsPassword ? { label: T('Kennwort für den Link eingeben …'), icon: 'unlock', onClick: () => openLinkPasswordDialog(app.boardId) } : null,
    app.realRole === 'owner' ? (app.archived ? { label: T('Aus dem Archiv zurückholen'), icon: 'restore', onClick: () => unarchiveBoard(app.boardId) } : { label: T('Archivieren …'), icon: 'archive', onClick: () => archiveBoard(app.boardId, app.name, app.session.privateMode?.active ? T('Der private Modus läuft noch: Was verdeckt gesammelt wurde, bleibt im Archiv verdeckt. Decke es vorher auf, wenn es lesbar sein soll.') : '') }) : null,
    app.realRole === 'owner' && app.boardMeta?.mainOwner ? { label: T('Board löschen …'), icon: 'trash', danger: true, onClick: deleteBoard } : null,
  ];
};

/* ================================================================== */
/* Teilen, Profil, Einstellungen, Hilfe                                */
/* ================================================================== */

function openShare() {
  openShareDialog(app.boardId, { me: app.me });
}
app.on('rights', () => {
  buildCtx();
  renderSidePanel();
});
app.on('openShare', () => openShareDialog(app.boardId, { me: app.me }));

// Direktlink „#share“ (z. B. aus der Benachrichtigung über eine Zugriffsanfrage) öffnet den Teilen-Dialog
function shareFromHash() {
  if (location.hash !== '#share' || app.guest) return;
  history.replaceState(null, '', location.pathname + location.search);
  openShare();
}
let shareHashChecked = false;
app.on('loaded', () => {
  if (!shareHashChecked) shareFromHash();
  shareHashChecked = true;
});
window.addEventListener('hashchange', shareFromHash);

// Profil wurde gespeichert: Anzeige und Echtzeit-Identität aktualisieren
function profileSaved(user) {
  app.me = user;
  app.user = { id: user.id, name: user.displayName, color: user.color };
  app.sync.reconnectAs(app.user);
  app.emit('profileChanged');
  app.emit('peers');
}

let legal = {};
legalLinks().then((l) => (legal = l));

// Zahnrad: nur Ansicht und Bearbeitung. Konto, Hilfe und Rechtliches stehen im Kontomenü.
function settingsItems(reopen) {
  const s = app.settings;
  const t = (key, label) => ({ label, checked: !!s[key], keep: true, onClick: () => {
    s[key] = !s[key];
    saveSettings();
    reopen();
  } });
  return [
    { header: T('Ansicht') },
    t('grid', T('Raster anzeigen')),
    { label: T`Erscheinungsbild: ${schemeNames()[globalThis.ColorScheme.kind]}`, icon: 'moon', items: () => schemeItems(app.me) },
    t('showAuthor', T('Autor auf Notizen')),
    t('colorSigns', T('Farbzeichen auf Notizen (Unterscheiden ohne Farbe)')),
    t('lineJumps', T('Linienbrücken an Kreuzungen')),
    t('hideResolved', T('Erledigte Kommentare ausblenden')),
    t('hideCursors', T('Mauszeiger anderer ausblenden')),
    { header: T('Bearbeitung') },
    t('snap', T('Am Raster einrasten')),
    { label: T`Rastergröße: ${gridSize()} px`, icon: 'grid', keep: true, onClick: () => {
      const sizes = [10, 20, 40, 50];
      s.gridSize = sizes[(sizes.indexOf(gridSize()) + 1) % sizes.length];
      saveSettings();
      applyView(true);
      reopen();
    } },
    t('smartGuides', T('Intelligente Hilfslinien')),
    t('wheelPan', T('Mausrad verschiebt die Ansicht (statt zu zoomen)')),
    t('penOnly', T('Nur mit Stift zeichnen (Finger verschiebt und wählt)')),
    { header: T('Töne') },
    t('collabSounds', T('Töne, wenn andere etwas anlegen oder löschen')),
    { header: T('Tastatur') },
    t('noSingleKeys', T('Kürzel mit einzelnen Tasten ausschalten')),
  ];
}

function openSettings(anchor) {
  menu(anchor, settingsItems(() => openSettings(anchor)), { placement: 'bottom' });
}

function openAccount(anchor) {
  menu(anchor, [
    ...accountMenuItems(app.me, profileSaved),
    '-',
    { label: T('Tastenkürzel'), icon: 'keyboard', onClick: openShortcuts },
    legal.imprint ? { label: T('Impressum'), icon: 'link', onClick: () => window.open('/impressum', '_blank', 'noopener') } : null,
    legal.privacy ? { label: T('Datenschutz'), icon: 'link', onClick: () => window.open('/datenschutz', '_blank', 'noopener') } : null,
  ], { placement: 'bottom' });
}

async function copyElementLink() {
  const url = `${location.origin}/board/${encodeURIComponent(app.boardId)}#el=${encodeURIComponent([...app.sel][0])}`;
  try {
    await navigator.clipboard.writeText(url);
    toast(T('Link kopiert'));
  } catch {
    // Ohne HTTPS gibt es keinen Zugriff auf die Zwischenablage
    toast(url, 8000);
  }
}

export const openShortcuts = () => openHelp('keys');

/* ================================================================== */
/* Suche                                                               */
/* ================================================================== */

const searchBox = $('#search-box');

export function elementText(el) {
  return [textOf(el), el.alt].filter(Boolean).join(' ');
}

function textOf(el) {
  // Auch Formelergebnisse und Dateinamen findet man, nicht nur die Formel
  const shown = el.cells ? shownCells(el).flat() : [];
  return [el.text, el.back, el.title, el.low, el.high, el.description, el.label, ...assigneesOf(el).map((p) => p.name), el.status, ...cardValues(el).map((v) => v.text), el.name, ...(el.thread || []).map((m) => m.text), ...(el.cells || []).flat(), ...shown].filter(Boolean).join(' ');
}

/* ================================================================== */
/* Elementliste: Der Boardinhalt als Text, für Tastatur und Bildschirmleser */
/* ================================================================== */

const TYPE_NAMES = {
  chart: T('Diagramm'), scale: T('Zustimmungsskala'), synced: T('Synchronisierte Kopie'), sticky: T('Notiz'), text: T('Text'), shape: T('Form'), connector: T('Verbindung'), image: T('Bild'), pen: T('Zeichnung'), highlighter: T('Markierung'),
  frame: T('Frame'), comment: T('Kommentar'), card: T('Karte'), table: T('Tabelle'), code: T('Code'), emoji: T('Emoji'), file: T('Datei'), link: T('Link'), doc: T('Dokument'), mindmap: T('Mindmap-Knoten'),
};
export const typeName = (type) => TYPE_NAMES[type] || T('Element');
export const elementLabel = (el) => (headingLevel(el) ? T`Überschrift ${headingLevel(el)}` : null) || typeName(el.type);
export const describeEl = (el, max = 120) => {
  const full = (el.title || textOf(el) || '').trim().replace(/\s+/g, ' ');
  const text = full.length > max ? full.slice(0, max) + '…' : full;
  // Bilder: Die Beschreibung ist ihr Inhalt. Fehlt sie, sagt die Liste das, damit sie sich nachtragen lässt.
  const alt = el.type === 'image' || el.type === 'file' ? (el.alt || '').slice(0, 200) : '';
  const name = el.type === 'image' && !alt ? T('Bild ohne Beschreibung') : elementLabel(el);
  const files = attachmentsOf(el).length;
  const parts = [text, alt, files ? (files === 1 ? T('1 Anhang') : T`${files} Anhänge`) : ''].filter(Boolean).join(' – ');
  return `${name}${parts ? `: ${parts}` : ''}`;
};

function openElementList() {
  // Abschnitte: je Frame einer in der Reihenfolge des Panels, zuletzt, was in keinem Frame liegt. Der Text steht ganz da, hier wird gelesen.
  const sections = () => {
    const out = [];
    for (const { el, frame } of inOrder([...app.els.values()].filter((e) => !e.hidden))) {
      const isFrame = el.type === 'frame';
      const key = isFrame ? el.id : frame?.id ?? '';
      const row = [el.id, describeEl(el, 2000), el.linkTo || ''];
      if (isFrame || out.at(-1)?.key !== key) out.push({ key, head: isFrame ? row : null, rows: [] });
      if (!isFrame) out.at(-1).rows.push(row);
    }
    return out;
  };
  const list = h('div', { class: 'element-list' });
  const hint = h('p', { class: 'muted' });
  let sig = '';
  // Die Liste folgt dem Board, auch wenn andere gerade ändern. Der Fokus bleibt auf demselben Eintrag.
  const fill = () => {
    const now = sections();
    const next = JSON.stringify(now);
    if (next === sig) return;
    sig = next;
    const focus = document.activeElement?.closest?.('.element-list') ? document.activeElement.dataset.id : null;
    const entry = ([id, label, to]) => [h('button', { class: 'btn block', 'data-id': id, onclick: () => pick(id) }, label),
      to ? h('button', { class: 'btn small', 'aria-label': T`Link folgen: ${label}`, onclick: () => { m.close(); app.emit('followLink', to, id); } }, T('Link folgen')) : null];
    const count = (n) => h('span', { class: 'muted small' }, n === 1 ? T('1 Element') : T`${n} Elemente`);
    const framed = now.some((s) => s.key);
    // Überschriften nur, wenn es etwas zu gliedern gibt: Bildschirmleser springen mit ihnen von Abschnitt zu Abschnitt
    list.replaceChildren(...now.map((s) => h('section', {},
      s.head ? h('h3', {}, entry(s.head), count(s.rows.length)) : framed ? h('h3', {}, h('span', { class: 'section-name' }, T('Ohne Frame')), count(s.rows.length)) : null,
      s.rows.length ? h('ul', {}, s.rows.map((r) => h('li', {}, entry(r)))) : null)));
    hint.textContent = now.length ? (app.viewOnly ? T('Wähle ein Element aus, um dorthin zu springen.') : T('Wähle ein Element aus. Danach verschieben es die Pfeiltasten, Eingabe bearbeitet den Text, Entf löscht es.')) : T('Dieses Board ist noch leer.');
    if (focus) list.querySelector(`[data-id="${CSS.escape(focus)}"]`)?.focus();
  };
  const pick = (id) => {
    const el = getEl(id);
    if (!el || el.hidden) {
      toast(T('Dieses Element gibt es nicht mehr.'));
      return fill();
    }
    m.close();
    revealFolded(id); // In einem eingeklappten Mindmap-Ast wäre nichts zu wählen und nichts zu sehen
    setSelection([id]);
    fitTo(bounds(el), { maxZ: 1.5, pad: 200 });
    stage.focus({ preventScroll: true }); // Pfeiltasten und Eingabe wirken jetzt auf das Element
  };
  const watch = throttle(fill, 300);
  fill();
  const m = modal(T('Elementliste'), h('div', { class: 'form' }, hint, list), { onClose: () => app.off('render', watch) });
  app.on('render', watch);
}

// Geänderte Auswahl ansagen: Das Board selbst ist eine Zeichenfläche ohne lesbare Struktur
function selectionAnnouncer() {
  const live = h('div', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });
  document.body.append(live);
  app.on('selection', () => {
    const n = app.sel.size;
    const first = n === 1 ? getEl([...app.sel][0]) : null;
    const frame = first && inOrder([first])[0].frame;
    live.textContent = !n ? '' : first ? T`Ausgewählt: ${describeEl(first)}` + (frame ? T`, in Frame „${(frame.title || '').slice(0, 60)}“` : '') : T`${n} Elemente ausgewählt`;
  });
}
selectionAnnouncer();

let searchWatch = null;
// Einstellungen der Suche bleiben, solange die Seite offen ist
const find = { caseSens: false, word: false, kind: '', replace: false, by: '' };

const SEARCH_KINDS = () => [['', T('Alle Elementarten')], ['sticky', T('Notizen')], ['text', T('Texte')], ['shape', T('Formen')], ['mindmap', T('Mindmaps')],
  ['card', T('Karten')], ['table', T('Tabellen')], ['connector', T('Verbindungen')], ['code', T('Code')], ['frame', T('Frames')], ['comment', T('Kommentare')], ['image', T('Bilder und Dateien')], ['link', T('Links')], ['doc', T('Dokumente')]];
const kindOf = (el) => (el.mind ? 'mindmap' : el.type === 'file' ? 'image' : el.type);
const searchText = (el) => [textOf(el), el.alt, el.type === 'doc' ? el.excerpt : ''].filter(Boolean).join(' ');

// Suchbegriff als Muster: wörtlich, wahlweise mit Groß- und Kleinschreibung und nur als ganzes Wort (auch mit Umlauten)
function searchPattern(q, { caseSens, word }) {
  if (!q) return null;
  const src = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(word ? `(?<![\\p{L}\\p{N}_])${src}(?![\\p{L}\\p{N}_])` : src, caseSens ? 'gu' : 'giu');
}
const countIn = (text, re) => (re && text ? (String(text).match(re) || []).length : 0);
const isFormula = (v) => String(v ?? '').startsWith('=');

// Was diese Person an einem Element ersetzen darf: dieselben Regeln wie beim Bearbeiten (Rolle, Sperren, Moderation, eigene Beiträge).
// Der Server prüft jede Änderung noch einmal. Formeln in Tabellen bleiben unberührt: Ersetzen könnte Bezüge und Namen zerstören.
function replaceTargets(el) {
  if (!el || el.hidden) return [];
  const text = app.viewOnly ? ownNote(el) : canEdit(el);
  const free = !app.viewOnly && !isLocked(el);
  const out = [];
  if (text && ['sticky', 'shape', 'text', 'code'].includes(el.type)) out.push({ field: 'text' });
  if (text && el.type === 'frame') out.push({ field: 'title' });
  if (free && el.type === 'doc') out.push({ field: 'title', patch: true });
  if (text && el.type === 'connector') out.push({ field: 'label' });
  if (free && el.type === 'card') out.push({ field: 'title' }, { field: 'description', patch: true });
  if (free && typeof el.back === 'string') out.push({ field: 'back', patch: true });
  // Eine andere Frage löscht die Stimmen: Das soll beim Ersetzen nicht nebenbei geschehen
  if (free && el.type === 'scale' && !scaleState(el.id)?.n) out.push({ field: 'title', patch: true });
  if (free && (el.type === 'image' || el.type === 'file')) out.push({ field: 'alt', patch: true });
  if (free && el.type === 'link') out.push({ field: 'title', patch: true }, { field: 'description', patch: true });
  if (text && el.type === 'table') {
    (el.cells || []).forEach((row, r) => (row || []).forEach((v, c) => {
      const [r0, c0] = rectOf(el, r, c); // Text in verdeckten Zellen ist nicht zu sehen
      if (r < el.rows && c < el.cols && r0 === r && c0 === c && typeof v === 'string' && v && !isFormula(v)) out.push({ cell: [r, c] });
    }));
  }
  return out;
}
const targetValue = (el, t) => String((t.cell ? el.cells?.[t.cell[0]]?.[t.cell[1]] : el[t.field]) ?? '');
const replaceableIn = (el, re) => replaceTargets(el).reduce((n, t) => n + countIn(targetValue(el, t), re), 0);

// Eingabeschritte für „alle Stellen ersetzen“, von hinten: So verschiebt kein Schritt die Stellen der übrigen
function replaceSteps(text, re, by) {
  const ops = [];
  for (const m of [...String(text).matchAll(re)].reverse()) {
    if (!m[0].length) continue;
    ops.push({ p: m.index, d: m[0].length });
    if (by) ops.push({ p: m.index, i: by });
  }
  return ops;
}

// Alle Stellen in einem Element ersetzen; Texte laufen über den Text-Abgleich (stepText), übrige Felder als Änderung. Liefert die Anzahl.
// long: Stellen in Texten, die durch das Ersetzen zu lang würden. Sie bleiben, wie sie sind.
function replaceInElement(id, re, by) {
  let n = 0, long = 0;
  for (const t of replaceTargets(getEl(id))) {
    const cur = getEl(id);
    if (!cur) break;
    // Ohne Treffer in diesem Feld bzw. dieser Zelle gibt es nichts zu tun: Jede Text-Sitzung fragt sonst beim Server nach
    if (!countIn(targetValue(cur, t), re)) continue;
    if (t.patch) {
      const v = targetValue(cur, t);
      const k = countIn(v, re);
      if (!k) continue;
      let next = v.replace(re, () => by);
      if (t.field === 'alt') next = next.replace(/\s+/g, ' ').trim().slice(0, MAX_ALT);
      const el = { ...cur, [t.field]: next || (t.field === 'alt' ? undefined : '') }, { over, exceeds } = globalThis.ElementLimits;
      if (exceeds(el, over(cur))) {
        long += k;
        continue;
      }
      setEl(el);
      n += k;
      continue;
    }
    let hits = 0;
    const done = stepText(id, t, (text) => {
      if (t.cell && isFormula(text)) return [];
      const ops = replaceSteps(text, re, by);
      // Eine Zelle, die durch das Ersetzen mit „=“ begänne, würde zur Formel
      if (!ops.length || (t.cell && isFormula(globalThis.TextOps.apply(text, ops)))) return [];
      hits = countIn(text, re);
      return ops;
    });
    if (done) n += hits;
    else long += hits;
  }
  return { n, long };
}

// Einen Text ganz ersetzen, wenn er noch so lautet wie erwartet. key: Feld oder „Zeile.Spalte“ einer Tabelle. Gehört in eine Transaktion (act).
export function replaceWhole(id, key, from, to) {
  const cur = getEl(id), t = replaceTargets(cur).find((x) => (x.cell ? x.cell.join('.') : x.field) === key);
  if (!t || targetValue(cur, t) !== from || (t.cell && isFormula(to))) return false;
  if (t.patch) {
    const el = { ...cur, [t.field]: to }, { over, exceeds } = globalThis.ElementLimits;
    if (exceeds(el, over(cur))) return false;
    setEl(el);
    return true;
  }
  return stepText(id, t, (text) => (text === from ? [{ p: 0, d: text.length }, { p: 0, i: to }] : []));
}

export function openSearch() {
  if (searchWatch) app.off('render', searchWatch);
  searchBox.classList.remove('hidden');
  searchBox.innerHTML = '';
  const count = h('span', { class: 'muted small', role: 'status', 'aria-live': 'polite' });
  const input = h('input', { type: 'search', placeholder: T('Auf dem Board suchen …'), 'aria-label': T('Auf dem Board suchen') });
  const pattern = () => searchPattern(input.value.trim(), find);
  const findHits = () => {
    const re = pattern();
    return re ? [...app.els.values()].filter((e) => (!find.kind || kindOf(e) === find.kind) && countIn(searchText(e), re)).map((e) => e.id) : [];
  };
  const current = () => (app.searchIndex >= 0 ? getEl(app.searchHits[app.searchIndex]) : null);
  const showCount = () => {
    const n = app.searchHits.length;
    const el = current();
    const fixed = find.replace && el && !replaceableIn(el, pattern());
    count.textContent = (n && app.searchIndex >= 0 ? `${app.searchIndex + 1} / ${n}` : input.value.trim() ? T`${n} Treffer` : '') + (fixed ? T(' · nicht änderbar') : '');
    replaceOne.disabled = !el || !!fixed;
    replaceAll.disabled = !n;
  };
  // reveal: Nur bewusstes Springen (Enter, Pfeile, Ersetzen) klappt einen Mindmap-Ast auf – das ändert das Board für alle.
  // Beim Tippen ins Suchfeld bleibt ein verborgener Treffer zugeklappt, die Ansicht springt nicht ins Leere.
  const go = (d, reveal = true) => {
    if (!app.searchHits.length) return;
    app.searchIndex = (app.searchIndex + d + app.searchHits.length) % app.searchHits.length;
    const el = getEl(app.searchHits[app.searchIndex]);
    if (el && reveal) revealFolded(el.id);
    if (el && !isFolded(el.id)) fitTo(bounds(el), { maxZ: 1.5, pad: 200 });
    showCount();
    scheduleRender(true);
  };
  const refresh = () => {
    app.searchHits = findHits();
    app.searchIndex = -1;
    showCount();
    scheduleRender(true);
    if (app.searchHits.length) go(1, false);
  };
  input.addEventListener('input', refresh);
  // Treffer folgen dem Board, ohne die Ansicht zu bewegen: Der aktuelle Treffer bleibt aktuell, solange es ihn gibt
  searchWatch = throttle(() => {
    const hits = findHits();
    if (JSON.stringify(hits) === JSON.stringify(app.searchHits)) return showCount();
    const at = hits.indexOf(app.searchHits[app.searchIndex]);
    app.searchHits = hits;
    if (at >= 0) app.searchIndex = at;
    else if (app.searchIndex >= 0) app.searchIndex = hits.length ? Math.min(app.searchIndex, hits.length - 1) : -1;
    showCount();
    scheduleRender(true);
  }, 300);
  app.on('render', searchWatch);
  const keys = (field, onEnter) => field.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (composing(e)) return;
    if (e.key === 'Enter') onEnter(e);
    if (e.key === 'Escape') closeSearch();
  });
  keys(input, (e) => go(e.shiftKey ? -1 : 1));

  // Optionen: Groß-/Kleinschreibung, ganzes Wort, Elementart
  // Der sichtbare Text steckt im zugänglichen Namen (WCAG 2.5.3), die Erklärung steht im Tooltip
  const toggle = (label, tip, key, name = null) => {
    const b = h('button', { type: 'button', class: 'btn small search-opt', title: tip, 'aria-label': name, 'data-opt': key, 'aria-pressed': String(find[key]) }, label);
    b.addEventListener('click', () => {
      find[key] = !find[key];
      b.setAttribute('aria-pressed', String(find[key]));
      refresh();
    });
    return b;
  };
  const kind = h('select', { class: 'search-kind', 'aria-label': T('Nur in dieser Elementart suchen') }, SEARCH_KINDS().map(([v, l]) => h('option', { value: v, selected: v === find.kind }, l)));
  kind.addEventListener('change', () => {
    find.kind = kind.value;
    refresh();
  });

  // Ersetzen: nur in Elementen, die man bearbeiten darf. Alle ersetzen ist ein Schritt für Rückgängig.
  const by = h('input', { type: 'text', class: 'search-by', placeholder: T('Ersetzen durch …'), 'aria-label': T('Ersetzen durch'), value: find.by });
  by.addEventListener('input', () => (find.by = by.value));
  const run = (ids) => {
    const re = pattern();
    if (!re || !ids.length) return null;
    if (app.editing) finishEdit();
    let n = 0, touched = 0, long = 0;
    act(() => {
      for (const id of ids) {
        const r = replaceInElement(id, re, by.value);
        n += r.n;
        long += r.long;
        if (r.n) touched++;
      }
    });
    return { n, touched, long };
  };
  const replaceOne = h('button', { type: 'button', class: 'btn small' }, T('Ersetzen'));
  replaceOne.addEventListener('click', () => {
    const el = current();
    const r = el && run([el.id]);
    if (!r) return;
    if (r.long) toast(T('Nicht ersetzt: Der Text würde zu lang.'), 5000);
    else if (!r.n) toast(T('Dieser Treffer lässt sich nicht ändern'));
    // Der nächste Treffer wird aktuell: Der eben ersetzte fällt beim Neuberechnen heraus, wenn nichts mehr passt
    const next = app.searchHits.slice(app.searchIndex + 1).concat(app.searchHits.slice(0, app.searchIndex));
    app.searchHits = findHits();
    const to = next.find((id) => app.searchHits.includes(id));
    app.searchIndex = to ? app.searchHits.indexOf(to) - 1 : -1;
    if (app.searchHits.length) go(1);
    else {
      showCount();
      scheduleRender(true);
    }
  });
  const replaceAll = h('button', { type: 'button', class: 'btn small' }, T('Alle ersetzen'));
  replaceAll.addEventListener('click', () => {
    const ids = app.searchHits.filter((id) => getEl(id));
    const re = pattern();
    const fixed = ids.filter((id) => !replaceableIn(getEl(id), re)).length;
    const r = run(ids);
    if (!r) return;
    const done = r.n === 1 ? T('1 Stelle ersetzt') : T`${r.n} Stellen ersetzt`;
    const left = !fixed ? '' : fixed === 1 ? T(' · 1 Treffer lässt sich nicht ändern') : T` · ${fixed} Treffer lassen sich nicht ändern`;
    const long = !r.long ? '' : r.long === 1 ? T(' · 1 Stelle nicht: Der Text würde zu lang') : T` · ${r.long} Stellen nicht: Die Texte würden zu lang`;
    toast(done + left + long, 5000);
    refresh();
  });
  keys(by, (e) => (e.ctrlKey || e.metaKey ? replaceAll : replaceOne).click());

  const more = h('div', { class: 'search-more' + (find.replace ? '' : ' hidden') },
    h('div', { class: 'search-row' }, toggle('Aa', T('Groß-/Kleinschreibung beachten'), 'caseSens', T('Aa: Groß-/Kleinschreibung beachten')), toggle(T('Ganzes Wort'), T('Nur ganze Wörter finden'), 'word'), kind),
    app.viewOnly && !app.notesOpen ? null : h('div', { class: 'search-row' }, by, replaceOne, replaceAll));
  const expand = iconBtn('more', T('Optionen und Ersetzen'), () => {
    find.replace = !find.replace;
    more.classList.toggle('hidden', !find.replace);
    expand.setAttribute('aria-expanded', String(find.replace));
    showCount();
  }, { 'aria-expanded': String(find.replace), 'aria-controls': 'search-more' });
  more.id = 'search-more';
  searchBox.append(h('div', { class: 'search-row' }, h('span', { html: ICONS.search, class: 'muted' }), input, count,
    iconBtn('chevUp', T('Vorheriger'), () => go(-1)), iconBtn('chevDown', T('Nächster'), () => go(1)), expand, iconBtn('close', T('Schließen'), closeSearch)), more);
  showCount();
  input.focus();
  if (input.value) refresh();
}

function closeSearch() {
  if (searchWatch) app.off('render', searchWatch);
  searchWatch = null;
  searchBox.classList.add('hidden');
  app.searchHits = [];
  app.searchIndex = -1;
  scheduleRender(true);
}

/* ================================================================== */
/* Kontextmenü                                                         */
/* ================================================================== */

// Langes Drücken: iOS meldet dafür kein Kontextmenü. Android schon, dann entfällt das eigene.
let press = null;
const endPress = () => {
  if (press) clearTimeout(press.timer);
  press = null;
};
stage.addEventListener('pointerdown', (e) => {
  endPress();
  // Im Texteditor gehört langes Drücken dem Cursor und der Textauswahl
  if (e.pointerType !== 'touch' || !e.isPrimary || app.editing || !['select', 'hand'].includes(app.tool)) return;
  const { clientX, clientY, target } = e;
  press = { x: clientX, y: clientY, timer: setTimeout(() => {
    press = null;
    if (app.editing || !dropGesture()) return;
    target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY }));
  }, 550) };
}, true);
window.addEventListener('pointermove', (e) => press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10 && endPress(), true);
['pointerup', 'pointercancel', 'contextmenu'].forEach((k) => window.addEventListener(k, endPress, true));
window.addEventListener('pointerdown', (e) => e.pointerType === 'touch' && !e.isPrimary && endPress(), true);

// Das Menü erscheint unter dem Finger. Aus dem Loslassen macht der Browser sonst einen Klick, und der löste den Eintrag darunter aus. touchend geht immer an
// das Ziel der Berührung, auch wenn es inzwischen neu gezeichnet ist und nicht mehr auf der Seite steht: Darum hört es selbst darauf.
let menuUnderFinger = false;
const onRelease = (e) => {
  if (menuUnderFinger && e.cancelable) e.preventDefault();
};
stage.addEventListener('touchstart', (e) => {
  menuUnderFinger = false;
  e.target.addEventListener('touchend', onRelease, { once: true, passive: false });
}, { capture: true, passive: true });
stage.addEventListener('touchend', () => {}, { passive: false }); // Ohne diesen fragt der Browser beim Loslassen nicht nach

stage.addEventListener('contextmenu', (e) => {
  // Im Text, der gerade geschrieben wird, gilt das Menü des Browsers: Einfügen an der Schreibmarke, Rechtschreibung
  if (app.editing && !e.released && currentEditor().contains(e.target)) return;
  e.preventDefault();
  if (holdContextMenu(e)) return;
  menuUnderFinger = true;
  const g = e.target.closest && e.target.closest('g[data-id]');
  // Griffe gehören zum Gewählten
  const grip = !g && e.target.closest?.('[data-handle], [data-qc]');
  const el = g ? getEl(g.dataset.id) : grip ? selectedEls()[0] : null;
  // Betrachter: Reaktionen auf Elemente, bei Tabellen dazu die Ansicht, bei Karten die Anhänge
  if (app.viewOnly) {
    if (el && !el.hidden) app.emit('reactMenu', el, e);
    return;
  }
  const w = toWorld(e.clientX, e.clientY);
  if (el && !app.sel.has(el.id)) setSelection([el.id]);
  // Rechtsklick ins Leere meint die freie Fläche, nicht die alte Auswahl
  if (!el && app.sel.size) setSelection([]);
  const has = app.sel.size > 0;
  const canPaste = !!navigator.clipboard?.readText;
  const place = uploadLabel();
  const anchor = { getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY, width: 0, height: 0 }), contains: () => false };
  const items = has ? selectionMenu(anchor, { at: w }) : tidyMenu([
    { label: T('Notiz hier'), icon: 'sticky', onClick: () => addAndType(makeElement('sticky', w.x, w.y)) },
    { label: T('Text hier'), icon: 'text', onClick: () => addAndType(makeElement('text', w.x, w.y, toolLook('text'))) },
    { label: T('Kommentar hier'), icon: 'comment', onClick: () => newComment(w) },
    { label: place, icon: 'image', onClick: () => pickFile(w) },
    app.features?.urlImports ? { label: T('Über Webadresse einfügen …'), icon: 'link', onClick: () => app.emit('insertFromUrl', w) } : null,
    cloudItem(w),
    imageSearchItem(w),
    { label: T('Layout-Baustein einfügen …'), icon: 'template', onClick: () => app.emit('openLayoutBlocks', w) },
    { label: T('Vorlage einfügen …'), icon: 'template', onClick: openTemplates },
    canPaste ? { label: T('Einfügen'), hint: T('Strg+V'), onClick: () => pasteFromClipboard(w) } : null,
    '-',
    { label: T('Alles auswählen'), hint: T('Strg+A'), onClick: () => setSelection([...app.els.keys()]) },
    { label: T('Alles anzeigen'), icon: 'fit', hint: T('Umschalt+1'), onClick: () => fitAll() },
  ]);
  menuAt(e.clientX, e.clientY, items, 'context-menu');
});

// Menütaste oder Umschalt+F10: dasselbe Menü an der Auswahl, sonst in der Mitte der Fläche
let menuKey = 0; // Bis dahin gehört das Menü des Browsers zu dieser Taste. Firefox öffnet es sonst zusätzlich, auch nach preventDefault
window.addEventListener('contextmenu', (e) => {
  if (!e.isTrusted || e.button === 2 || performance.now() > menuKey) return;
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);
window.addEventListener('keyup', (e) => {
  if (menuKey === Infinity && ['ContextMenu', 'F10'].includes(e.key)) menuKey = performance.now() + 300;
}, true);
window.addEventListener('keydown', (e) => {
  if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return;
  if (app.editing || e.target.closest?.('input, textarea, select, .modal-back, .popover')) return;
  e.preventDefault();
  menuKey = Infinity;
  const id = [...app.sel][0];
  const g = id && stage.querySelector(`g[data-id="${CSS.escape(id)}"]`);
  const r = (g || stage).getBoundingClientRect();
  (g || stage).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
});

/* ================================================================== */
/* Minimap & Zoom                                                      */
/* ================================================================== */

const mini = $('#minimap canvas');
const mctx = mini.getContext('2d');
let miniState = null;
let miniSize = null;
new ResizeObserver(() => (miniSize = null)).observe(mini);

const drawMinimap = throttle(() => {
  if ($('#minimap').classList.contains('hidden')) return;
  // Größe nur nach Änderungen abfragen: clientWidth erzwingt sonst bei jedem Zeichnen ein neues Layout
  miniSize = miniSize || { w: mini.clientWidth, h: mini.clientHeight };
  const W = mini.width = miniSize.w * devicePixelRatio;
  const H = mini.height = miniSize.h * devicePixelRatio;
  const vr = visibleRect();
  const all = unionRect([...[...app.els.values()].map(bounds), vr]);
  const pad = Math.max(all.w, all.h) * 0.05;
  const wb = { x: all.x - pad, y: all.y - pad, w: all.w + pad * 2, h: all.h + pad * 2 };
  const s = Math.min(W / wb.w, H / wb.h);
  const ox = (W - wb.w * s) / 2 - wb.x * s, oy = (H - wb.h * s) / 2 - wb.y * s;
  miniState = { s, ox, oy };
  mctx.clearRect(0, 0, W, H);
  const list = [...app.els.values()].sort((a, b) => (a.type === 'frame' ? -1 : 0) - (b.type === 'frame' ? -1 : 0));
  for (const el of list) {
    if (el.type === 'connector' || el.type === 'comment' || isFolded(el.id)) continue;
    const r = rotOf(el);
    const b = r ? { x: el.x, y: el.y, w: el.w, h: el.h } : bounds(el);
    let fill = el.fill;
    if (el.type === 'frame') fill = globalThis.ColorScheme.dark ? '#3a3b42' : '#ffffff';
    else if (el.type === 'pen') fill = el.stroke;
    else if (el.type === 'card' || el.type === 'table' || el.type === 'image' || el.type === 'link' || el.type === 'doc') fill = el.type === 'image' ? '#adb5bd' : '#ffffff';
    else if (!fill || fill === 'transparent') fill = '#ced4da';
    mctx.fillStyle = fill;
    mctx.globalAlpha = alphaOf(el);
    if (r) {
      // Gedrehte Elemente auch hier gedreht
      const c = centerOfBox(b);
      mctx.save();
      mctx.translate(c.x * s + ox, c.y * s + oy);
      mctx.rotate((r * Math.PI) / 180);
      mctx.fillRect(-b.w * s / 2, -b.h * s / 2, Math.max(1, b.w * s), Math.max(1, b.h * s));
      mctx.restore();
      continue;
    }
    mctx.fillRect(b.x * s + ox, b.y * s + oy, Math.max(1, b.w * s), Math.max(1, b.h * s));
    if (el.type === 'frame') {
      mctx.strokeStyle = '#ced4da';
      mctx.strokeRect(b.x * s + ox, b.y * s + oy, b.w * s, b.h * s);
    }
  }
  mctx.globalAlpha = 1;
  // Ansichten der anderen Teilnehmenden
  mctx.lineWidth = 1.5 * devicePixelRatio;
  for (const p of app.peers.values()) {
    if (!p.view || p.away) continue;
    mctx.strokeStyle = p.color;
    mctx.strokeRect(p.view.x * s + ox, p.view.y * s + oy, p.view.w * s, p.view.h * s);
  }
  mctx.strokeStyle = '#4262ff';
  mctx.lineWidth = 2 * devicePixelRatio;
  mctx.fillStyle = 'rgba(66,98,255,0.08)';
  mctx.fillRect(vr.x * s + ox, vr.y * s + oy, vr.w * s, vr.h * s);
  mctx.strokeRect(vr.x * s + ox, vr.y * s + oy, vr.w * s, vr.h * s);
}, 120);

function miniNavigate(e) {
  if (!miniState) return;
  const r = mini.getBoundingClientRect();
  const px = (e.clientX - r.left) * devicePixelRatio, py = (e.clientY - r.top) * devicePixelRatio;
  const wx = (px - miniState.ox) / miniState.s, wy = (py - miniState.oy) / miniState.s;
  const sr = stageRect();
  app.view.x = sr.width / 2 - wx * app.view.z;
  app.view.y = sr.height / 2 - wy * app.view.z;
  applyView();
}

mini.addEventListener('pointerdown', (e) => {
  mini.setPointerCapture(e.pointerId);
  miniNavigate(e);
  const mv = (ev) => miniNavigate(ev);
  const up = () => {
    mini.removeEventListener('pointermove', mv);
    mini.removeEventListener('pointerup', up);
    mini.removeEventListener('pointercancel', up);
    mini.removeEventListener('lostpointercapture', up);
  };
  mini.addEventListener('pointermove', mv);
  mini.addEventListener('pointerup', up);
  mini.addEventListener('pointercancel', up);
  mini.addEventListener('lostpointercapture', up);
});

app.on('render', drawMinimap);
app.on('view', drawMinimap);
app.on('peers', drawMinimap);

function buildZoom() {
  const z = $('#zoomctl');
  const pct = h('button', { class: 'zoom-pct', title: T('Zoomstufe') }, '100 %');
  z.append(
    iconBtn('minus', T('Verkleinern (Strg −)'), () => zoomBy(1 / 1.25)),
    pct,
    iconBtn('plus', T('Vergrößern (Strg +)'), () => zoomBy(1.25)),
    iconBtn('fit', T('Alles anzeigen (Umschalt+1)'), () => fitAll()),
    iconBtn('layers', T('Minimap ein/aus'), () => {
      $('#minimap').classList.toggle('hidden');
      drawMinimap();
    }),
  );
  pct.onclick = () => menu(pct, [25, 50, 100, 150, 200, 400].map((p) => ({ label: p + ' %', onClick: () => {
    const r = stageRect();
    zoomAt(r.left + r.width / 2, r.top + r.height / 2, p / 100);
  } })).concat(['-', { label: T('Alles anzeigen'), onClick: () => fitAll() }]), { placement: 'top' });
  app.on('view', () => (pct.textContent = Math.round(app.view.z * 100) + ' %'));
}

/* ================================================================== */
/* Kopfzeile                                                           */
/* ================================================================== */

function buildTopbar() {
  const top = $('#topbar');
  const nameInput = h('input', { 'aria-label': T('Name des Boards'), id: 'board-name', type: 'text', value: app.name, title: T('Board umbenennen'), readonly: app.viewOnly });
  limitField(nameInput, 200); // wie boardName in lib/boards.js
  nameInput.addEventListener('change', () => {
    // Sperre kam, während getippt wurde: Der Server lehnt das ab, also gar nicht erst so tun
    if (app.viewOnly) {
      nameInput.value = app.name;
      return;
    }
    const n = nameInput.value.trim() || T('Unbenanntes Board');
    nameInput.defaultValue = nameInput.value; // ab hier wartet es im Abgleich
    app.name = n;
    document.title = n + T(' – vibeboard');
    app.sync.op({ op: 'rename', name: n });
  });
  nameInput.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && !composing(e)) nameInput.blur();
  });
  app.on('name', () => {
    nameInput.value = nameInput.defaultValue = app.name;
    document.title = app.name + T(' – vibeboard');
  });
  const status = saveIndicator();
  const strip = h('div', { class: 'top-strip' },
    iconBtn('search', T('Suchen (Strg+F)'), openSearch),
    iconBtn('command', T('Befehle (Strg+K)'), () => app.emit('openPalette')),
    iconBtn('comment', T('Kommentare'), () => toggleSidePanel('comments'), { 'data-panel': 'comments' }),
    iconBtn('frame', T('Frames'), () => toggleSidePanel('frames'), { 'data-panel': 'frames' }),
    iconBtn('tasks', T('Aufgaben auf diesem Board'), () => toggleSidePanel('tasks'), { 'data-panel': 'tasks' }),
    iconBtn('kanban', T('Kanban, Zeitleiste und Matrix'), () => app.emit('openCardViews')),
    app.guest ? null : iconBtn('check', T('Prüfungen'), () => toggleSidePanel('reviews'), { 'data-panel': 'reviews' }));
  const moreBtn = iconBtn('more', T('Mehr'), (e) => menu(e.currentTarget, topMoreItems(), { placement: 'bottom' }), { id: 'btn-top-more', class: 'folded' });
  append(top,
    h('a', { href: '/', class: 'icon-btn brand', 'aria-label': T('Alle Boards'), 'data-tip': T('Alle Boards'), html: '<svg viewBox="0 0 32 32" width="26" height="26"><rect x="2" y="2" width="28" height="28" rx="7" fill="#4262ff"/><rect x="8" y="8" width="9" height="9" rx="1.5" fill="#fff9b1"/><rect x="15" y="15" width="9" height="9" rx="1.5" fill="#ffcee0"/></svg>' }),
    nameInput,
    iconBtn('chevDown', T('Boardmenü'), (e) => menu(e.currentTarget, boardMenuItems(), { placement: 'bottom' }), { id: 'btn-board-menu', 'aria-haspopup': 'menu' }),
    status,
    app.guest ? h('span', { class: 'badge guest', title: T('Du bist als Gast auf diesem Board') }, T('Gast')) : null,
    app.archived ? h('span', { class: 'badge', title: T('Dieses Board ist archiviert und schreibgeschützt.') }, T('Archiviert')) : app.role === 'contributor' ? h('span', { class: 'badge', title: T('Du kannst eigene Notizen anlegen und ändern, kommentieren und abstimmen') }, T('Beiträge')) : app.role === 'viewer' ? h('span', { class: 'badge' }, T('Nur ansehen')) : app.role === 'commenter' ? h('span', { class: 'badge', title: T('Du kannst ansehen und kommentieren') }, T('Kommentieren')) : null,
    h('span', { id: 'top-class', class: 'hidden' }),
    h('span', { class: 'top-sep' }),
    strip, moreBtn,
  );
  applyBrand(top);
  const showClass = () => $('#top-class').replaceWith(classTag(app.boardMeta?.class, { id: 'top-class' }) || h('span', { id: 'top-class', class: 'hidden' }));
  showClass();
  app.on('rights', showClass);
  const right = $('#topright');
  const moderateBtn = h('button', { class: 'btn small top-label', id: 'btn-moderate', 'aria-haspopup': 'menu', onclick: () => menu(moderateBtn, moderateItems(moderateBtn), { placement: 'bottom' }) }, h('span', { html: ICONS.shield }), T('Moderieren'));
  const account = h('button', { class: 'avatar', id: 'btn-account', 'aria-haspopup': 'menu', onclick: () => openAccount(account) });
  const showAccount = () => {
    const name = app.user.name || T('Gast');
    account.textContent = initials(name);
    if (!app.guest) withAvatar(account, app.user.id);
    account.style.background = app.user.color;
    account.style.color = readableOn(app.user.color);
    account.dataset.tip = T`${name} – Konto`;
    account.setAttribute('aria-label', account.dataset.tip);
  };
  showAccount();
  app.on('peers', showAccount);
  const bell = app.guest ? null : bellButton({ open: (n) => app.emit('openNotification', n) });
  if (bell) {
    bell.removeAttribute('title');
    bell.dataset.tip = T('Benachrichtigungen');
  }
  append(right, moderateBtn, h('div', { id: 'avatars' }), bell,
    iconBtn('settings', T('Einstellungen'), (e) => openSettings(e.currentTarget), { id: 'btn-settings' }),
    account,
    h('button', { class: 'btn small top-label', id: 'btn-present', onclick: () => app.emit('present', null) }, h('span', { html: ICONS.present }), T('Präsentieren')),
    app.guest ? null : h('button', { class: 'btn primary small share-btn', onclick: openShare }, h('span', { html: ICONS.share }), T('Teilen')));
  if (!app.guest) {
    refreshBell().then(() => boardSeen(app.boardId));
    app.on('loaded', () => boardSeen(app.boardId));
    setInterval(refreshBell, 60000);
  }
  app.emit('buildCollabTools', strip);
  refreshModerate();
  // Was nicht passt, wandert hinter „Mehr“: Nichts verschwindet und nichts muss gescrollt werden
  new ResizeObserver(fitHeader).observe(right);
  addEventListener('resize', fitHeader);
  fitHeader();
}

// Moderieren: Die Module tragen ihre Einträge selbst bei und entscheiden nach Rolle und Stand, ob es sie gibt
export function moderateItems(anchor) {
  const list = [];
  app.emit('moderateItems', list);
  return list.sort((a, b) => a.order - b.order).map((it) => ({ ...it, checked: undefined, onClick: it.onClick && (() => it.onClick(anchor)) }));
}

const moderateAnchor = () => {
  const b = $('#btn-moderate');
  return b && !b.classList.contains('folded') ? b : $('#btn-top-more');
};

// Für die Befehlssuche: Die Einträge öffnen ihre Menüs am gerade sichtbaren Knopf
export const headerCommands = () => [{ header: T('Board') }, ...boardMenuItems(), { header: T('Moderieren') }, ...moderateItems(moderateAnchor())];

function refreshModerate() {
  const b = $('#btn-moderate');
  if (!b) return;
  const list = [];
  app.emit('moderateItems', list);
  b.classList.toggle('none', !list.length);
  b.classList.toggle('active', list.some((it) => it.active));
  b.setAttribute('aria-label', list.some((it) => it.active) ? T('Moderieren (läuft gerade)') : T('Moderieren'));
}
app.on('session', refreshModerate);
app.on('moderation', refreshModerate);
app.on('render', throttle(refreshModerate, 1000));

function topMoreItems() {
  const folded = [...document.querySelectorAll('#topbar .top-strip .folded')];
  const set = $('#btn-settings');
  const mod = $('#btn-moderate');
  return [
    ...folded.map((b) => ({ label: b.dataset.tip, icon: b.querySelector('svg')?.outerHTML, hint: b.dataset.key, onClick: () => b.click() })),
    mod.classList.contains('folded') && !mod.classList.contains('none') ? { label: T('Moderieren'), icon: 'shield', items: () => moderateItems($('#btn-top-more')) } : null,
    set.classList.contains('folded') ? { label: T('Einstellungen'), icon: 'settings', items: () => settingsItems(() => openSettings($('#btn-top-more'))) } : null,
  ];
}

let fitting = false;
function fitHeader() {
  if (fitting) return;
  fitting = true;
  const top = $('#topbar'), right = $('#topright'), more = $('#btn-top-more');
  const strip = [...top.querySelectorAll('.top-strip > *')].reverse();
  const side = [$('#btn-settings'), $('#btn-moderate')].filter((b) => !b.classList.contains('none'));
  [...strip, ...side, more].forEach((b) => b.classList.remove('folded'));
  const stacked = getComputedStyle(right).top !== getComputedStyle(top).top;
  const tooWide = () => {
    top.style.maxWidth = stacked ? '' : `${innerWidth - right.offsetWidth - 36}px`;
    return top.scrollWidth > top.clientWidth + 1;
  };
  const fold = (b) => b.classList.add('folded');
  // Zwei Zeilen: Jede Leiste räumt für sich; eine Zeile: Erst die Symbole, dann die rechte Seite
  if (stacked) while (side.length && right.scrollWidth > right.clientWidth + 1) fold(side.shift());
  const queue = stacked ? strip : [...strip, ...side];
  let any = stacked && [$('#btn-settings'), $('#btn-moderate')].some((b) => b.classList.contains('folded'));
  if (!tooWide() && !any) more.classList.add('folded');
  else {
    for (const b of queue) {
      if (!tooWide()) break;
      fold(b);
      any = true;
    }
    tooWide();
  }
  top.querySelector('.top-sep')?.classList.toggle('folded', strip.every((b) => b.classList.contains('folded')));
  fitting = false;
}

// Speicherstatus: zeigt, ob alle eigenen Änderungen auf dem Server gespeichert sind.
// „Wird gespeichert …“ erscheint erst nach kurzer Verzögerung, damit die Anzeige bei schnellen Antworten nicht flackert;
// Bildschirmleser bekommen nur die wichtigen Wechsel (offline, Fehler, wieder gespeichert) angesagt.
function saveIndicator() {
  const dot = h('span', { class: 'save-dot', 'aria-hidden': 'true' });
  const text = h('span', { class: 'save-text' });
  const chip = h('span', { id: 'conn-status', class: 'save-chip connecting', role: 'group', 'aria-label': T('Speicherstatus'), tabindex: '0' }, dot, text);
  const live = h('span', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });
  chip.append(live);
  let shown = null, prev = null, delay = null;
  const clock = (t) => new Date(t).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
  const LABEL = {
    connecting: [T('Verbinde …'), T('Verbindung zum Server wird aufgebaut …')],
    offline: [T('Offline'), T('Keine Verbindung zum Server – wird automatisch wiederhergestellt. Änderungen werden gesendet, sobald die Verbindung steht.')],
    saving: [T('Wird gespeichert …'), T('Deine Änderungen werden gerade gespeichert.')],
    error: [T('Speichern verzögert'), T('Die letzten Änderungen sind noch nicht gespeichert – es wird automatisch erneut versucht. Bitte die Seite noch nicht schließen.')],
    saved: [T('Gespeichert'), T('Alle Änderungen sind auf dem Server gespeichert.')],
    live: [T('Verbunden'), T('Verbunden – du siehst Änderungen anderer live.')],
  };
  const paint = (st) => {
    let kind = st.state;
    if (kind === 'saved' && app.viewOnly && !app.canComment) kind = 'live';
    shown = kind;
    chip.className = 'save-chip ' + kind;
    let [label, title] = LABEL[kind];
    if (kind === 'offline' && st.pending) label = T`Offline – ${st.pending} ausstehend`;
    if (kind === 'saved' && st.at) title += T` Zuletzt gespeichert um ${clock(st.at)} Uhr.`;
    text.textContent = label;
    chip.title = title;
    chip.setAttribute('aria-label', title);
    // Ansage nur bei wichtigen Wechseln: Verbindung/Speichern gestört und wieder in Ordnung
    const bad = kind === 'offline' || kind === 'error';
    if (kind !== prev && (bad || ((kind === 'saved' || kind === 'live') && (prev === 'offline' || prev === 'error')))) {
      live.textContent = bad ? title : T('Alle Änderungen gespeichert.');
    }
    if (kind !== 'saving') prev = kind;
  };
  app.on('saveState', (st) => {
    clearTimeout(delay);
    if (st.state === 'saving' && shown === 'saved') delay = setTimeout(() => paint(app.sync.saveState()), 400);
    else paint(st);
  });
  paint({ state: 'connecting' });
  return chip;
}

function buildBottomLeft() {
  const bl = $('#bottom-left');
  bl.append(
    iconBtn('undo', T('Rückgängig (Strg+Z)'), undo, { id: 'btn-undo', disabled: true }),
    iconBtn('redo', T('Wiederholen (Strg+Y)'), redo, { id: 'btn-redo', disabled: true }),
    h('span', { class: 'top-sep' }),
    iconBtn('help', T('Hilfe (?)'), () => openHelp(), { id: 'btn-help' }),
  );
  if (app.viewOnly && !app.contributor) bl.querySelectorAll('#btn-undo,#btn-redo').forEach((b) => b.remove());
}

app.on('key', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    openSearch();
  } else if (e.key === '?') {
    e.preventDefault();
    openHelp('keys');
  }
});

export function initUI() {
  buildTopbar();
  buildTools();
  buildZoom();
  buildBottomLeft();
  syncToolButtons();
  window.addEventListener('resize', () => {
    positionCtx();
    drawMinimap();
    fitTools();
  });
}

