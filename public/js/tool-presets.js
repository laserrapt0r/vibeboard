// Persönliche Vorgaben der Werkzeuge: Schriftgröße für neue Notizen, Formen und Texte (in diesem Browser) und benannte Voreinstellungen (am Konto).
// Welche Angaben eine Voreinstellung haben darf, prüft lib/tool-presets.js.
import { T } from './i18n.js';
import { api, h, ICONS, promptDialog, toast } from './util.js';
import { app, isLocked, saveToolOpts } from './core.js';
import { closePop } from './menu.js';
import { headingLevel } from './render.js';
import { isIconKey } from './icons.js';
import { shapeUsable, shapeName } from './shapes-panel.js';

const TOOLS = ['pen', 'highlighter', 'sticky', 'shape', 'text'];
const SIZES = [10, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64, 80, 96, 128];
const API = '/api/auth/me/tool-presets';

let list = null, loading = null;
function load() {
  if (app.guest || list) return Promise.resolve();
  loading ||= api(API, { quiet: true }).then((r) => (list = r.presets), () => {}).finally(() => (loading = null));
  return loading;
}

const defined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));

/* ---------------- Vorgaben lesen und setzen ---------------- */

function current(tool) {
  const o = app.toolOpts;
  switch (tool) {
    case 'pen': return { color: o.penColor, width: o.penWidth };
    case 'highlighter': return { color: o.hlColor };
    case 'sticky': return { color: o.stickyColor, shape: o.stickyShape === 'wide' ? 'wide' : 'square', fontSize: o.stickySize || 'auto' };
    case 'shape': return defined({ shape: isIconKey(o.shape) ? undefined : o.shape, ...o.shapeStyle });
    default: return defined({ ...o.textStyle });
  }
}

function apply(tool, s) {
  const o = app.toolOpts;
  if (tool === 'pen') Object.assign(o, defined({ penColor: s.color, penWidth: s.width }));
  else if (tool === 'highlighter') Object.assign(o, defined({ hlColor: s.color }));
  else if (tool === 'sticky') Object.assign(o, defined({ stickyColor: s.color, stickyShape: s.shape, stickySize: s.fontSize }));
  else if (tool === 'shape') {
    const { shape, ...look } = s;
    if (shape && shapeUsable(shape)) o.shape = shape;
    o.shapeStyle = look;
  } else o.textStyle = { ...s };
  saveToolOpts();
}

// Vom Element abgelesen: nur, was die Voreinstellung kennt
function fromElement(el) {
  switch (el.type) {
    case 'pen': return { color: el.stroke, width: el.strokeWidth };
    case 'highlighter': return { color: el.stroke };
    case 'sticky': return { color: el.fill, shape: el.w > el.h * 1.3 ? 'wide' : 'square', fontSize: el.fontSize ?? 'auto' };
    case 'shape': return defined({ shape: el.shape || 'rect', fill: el.fill, stroke: el.stroke, strokeWidth: el.strokeWidth, dash: el.dash || false, fontSize: el.fontSize });
    default: return defined({ color: el.color, fontSize: typeof el.fontSize === 'number' ? el.fontSize : undefined, bold: !!el.bold, italic: !!el.italic, font: el.font || undefined, level: headingLevel(el) || undefined });
  }
}

/* ---------------- Merken und löschen ---------------- */

async function store(tool, settings) {
  if (!Object.keys(settings).length) return toast(T('Es gibt noch keine eigenen Einstellungen zum Merken.'));
  const name = await promptDialog(T('Voreinstellung merken'), T('Name der Voreinstellung'), tool === 'shape' && settings.shape ? shapeName(settings.shape) : '');
  if (name === null) return undefined;
  if (!name.trim()) return toast(T('Bitte gib einen Namen an.'));
  try {
    list = (await api(API, { method: 'POST', body: { tool, name, settings } })).presets;
    return toast(T('Voreinstellung gemerkt. Du findest sie beim Werkzeug.'), 4000);
  } catch (e) {
    return toast(e.message, 5000);
  }
}

/* ---------------- Fenster der Werkzeuge ---------------- */

const swatchOf = (p) => {
  const c = p.settings.color || p.settings.fill || p.settings.stroke;
  return h('span', { class: 'color-dot' + (c === 'transparent' ? ' transparent' : ''), style: { background: /^#[0-9a-f]{6}$/i.test(c || '') ? c : '' } });
};

function sizeRow(tool) {
  if (!['sticky', 'shape', 'text'].includes(tool)) return null;
  const o = app.toolOpts, key = tool === 'shape' ? 'shapeStyle' : 'textStyle';
  const cur = tool === 'sticky' ? o.stickySize || 'auto' : o[key]?.fontSize ?? '';
  const values = [...new Set([...SIZES, ...(typeof cur === 'number' ? [cur] : [])])].sort((a, b) => a - b);
  // Notizen passen ihre Schrift von sich aus ein. Text wächst mit seinem Inhalt, dort hat „Auto“ beim Anlegen keinen Sinn.
  const options = [...(tool === 'sticky' ? [] : [['', T('Standard')]]), ...(tool === 'text' ? [] : [['auto', T('Auto')]]), ...values.map((n) => [String(n), String(n)])];
  const pick = h('select', { onchange: () => {
    const v = pick.value === '' ? undefined : pick.value === 'auto' ? 'auto' : Number(pick.value);
    if (tool === 'sticky') o.stickySize = v;
    else o[key] = defined({ ...o[key], fontSize: v });
    saveToolOpts();
  } }, options.map(([v, l]) => h('option', { value: v, selected: v === String(cur) }, l)));
  return h('label', { class: 'preset-size' }, T('Schriftgröße für neue Elemente'), pick);
}

function presetRows(tool, done) {
  const mine = (list || []).filter((p) => p.tool === tool);
  const box = h('div', { class: 'preset-list' }, mine.map((p) => h('div', { class: 'preset-row' },
    h('button', { type: 'button', class: 'btn small', 'data-preset': p.id, onclick: () => {
      apply(tool, p.settings);
      done();
    } }, swatchOf(p), h('span', { class: 'preset-name' }, p.name)),
    h('button', { type: 'button', class: 'icon-btn', title: T`Voreinstellung „${p.name}“ löschen`, 'aria-label': T`Voreinstellung „${p.name}“ löschen`, html: ICONS.close, onclick: async () => {
      try {
        list = (await api(`${API}/${encodeURIComponent(p.id)}`, { method: 'DELETE' })).presets;
      } catch (e) {
        return toast(e.message);
      }
      const next = presetRows(tool, done);
      box.replaceWith(next);
      return next.querySelector('button')?.focus();
    } }))));
  if (!mine.length) box.append(h('p', { class: 'muted small' }, T('Noch keine. Merke dir die Einstellungen des Werkzeugs oder über „Mehr“ die eines Elements.')));
  return box;
}

app.on('toolFlyout', (tool, content, done) => {
  if (!TOOLS.includes(tool) || !content) return;
  const o = app.toolOpts, key = { shape: 'shapeStyle', text: 'textStyle' }[tool];
  const own = key && Object.keys(o[key] || {}).some((k) => k !== 'fontSize');
  const parts = [sizeRow(tool)];
  // Sonst bliebe unklar, warum neue Elemente anders aussehen als gewohnt
  if (own) parts.push(h('button', { type: 'button', class: 'btn small preset-reset', onclick: () => {
    delete o[key];
    done();
  } }, T('Aussehen auf Standard zurücksetzen')));
  if (!app.guest) {
    const rows = h('div', {}, presetRows(tool, done));
    if (!list) load().then(() => rows.isConnected && rows.replaceChildren(presetRows(tool, done)));
    parts.push(h('div', { class: 'pop-title' }, T('Voreinstellungen')), rows, h('button', { type: 'button', class: 'btn small', onclick: () => {
      closePop();
      store(tool, current(tool));
    } }, T('Aktuelle Einstellungen merken …')));
  }
  content.append(h('div', { class: 'tool-presets' }, parts));
});

app.on('ctxItems', (items, sel, { one }) => {
  if (app.guest || app.viewOnly || !one || one.hidden || isLocked(one) || !TOOLS.includes(one.type) || (one.type === 'shape' && isIconKey(one.shape))) return;
  items.push({ label: T('Als Voreinstellung merken …'), icon: 'brush', group: 'format', onClick: () => store(one.type, fromElement(one)) });
});
