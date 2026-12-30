// Ergänzungen im Board: Reaktionen auf Elemente, Schlagwörter und Filteransicht, verborgene Bereiche,
// Speichern als eigene Vorlage
import { TEMPLATE_LANGS } from './gallery.js';
import { T, LOCALE } from './i18n.js';
import { h, api, ICONS, toast, modal, colorName, listFits } from './util.js';
import { app, getEl, act, updateEl, rerenderAll, collectForCopy, freeLooseEnds, $ } from './core.js';
import { signIcon, popover, closePop, showSidePanel, toggleSidePanel, currentSidePanel, renderSidePanel, tableViewItem } from './ui.js';
import { REACTIONS, REACT_TYPES, cardTags } from './render.js';
import { bringDocs } from './doc-copy.js';
import { cardFilesItem } from './card-files.js';
import { showGaps } from './json-file.js';

/* ================================================================== */
/* Reaktionen                                                          */
/* ================================================================== */

function react(el, emoji) {
  app.sync.op({ op: 'react', id: el.id, emoji });
}

function reactPicker(anchor, el, item = null) {
  const row = h('div', { class: 'react-row' }, REACTIONS.map((r) => h('button', {
    class: 'emoji-btn' + (el.reactions && el.reactions[r] && el.reactions[r][String(app.user.id)] ? ' active' : ''), title: T('Reagieren mit ') + r,
    onclick: () => {
      react(el, r);
      closePop();
    },
  }, r)));
  return popover(anchor, item ? [row, h('button', { class: 'menu-item', onclick: () => {
    closePop();
    item.onClick();
  } }, h('span', { class: 'mi-icon', html: ICONS[item.icon] }), h('span', { class: 'mi-label' }, item.label))] : row);
}

app.on('reactMenu', (el, e) => {
  if (!REACT_TYPES.has(el.type)) return;
  // Unsichtbarer Anker an der Mausposition
  const a = h('span', { style: { position: 'fixed', left: e.clientX + 'px', top: e.clientY + 'px', width: '1px', height: '1px' } });
  document.body.append(a);
  const pop = reactPicker(a, el, el.type === 'table' ? tableViewItem(el) : cardFilesItem(el));
  if (!e.isTrusted) pop.querySelector('button').focus(); // mit der Tastatur geöffnet
  setTimeout(() => a.remove(), 0);
});

// Klick auf eine Reaktion schaltet die eigene an oder ab
$('#stage').addEventListener('click', (e) => {
  const chip = e.target.closest && e.target.closest('.reaction-chip');
  const g = chip && chip.closest('g[data-id]');
  const el = g && getEl(g.dataset.id);
  if (el) react(el, chip.dataset.emoji);
});

/* ================================================================== */
/* Schlagwörter                                                        */
/* ================================================================== */

function allTags() {
  const set = new Map();
  for (const el of app.els.values()) for (const t of cardTags(el)) set.set(t.toLowerCase(), t);
  return [...set.values()].sort((a, b) => a.localeCompare(b, LOCALE));
}

function tagEditor(anchor, sel) {
  const common = cardTags(sel[0]).filter((t) => sel.every((e) => cardTags(e).includes(t)));
  const input = h('input', { type: 'text', value: common.join(', '), placeholder: T('z. B. Bug, Idee, Prozess'), 'aria-label': T('Schlagwörter, durch Komma getrennt') });
  const save = (list) => {
    const tags = [...new Set(list.map((t) => t.trim()).filter(Boolean))];
    const next = sel.map((e) => [e.id, [...new Set([...cardTags(e).filter((t) => !common.includes(t)), ...tags])]]);
    // Bei mehreren gewählten Elementen zählen auch die Schlagwörter, die nur eines davon trägt
    const most = Math.max(...next.map(([, list]) => list.length));
    if (sel.length > 1 && tags.length <= 8 && most > 8) {
      toast(T`Ein gewähltes Element hätte dann ${most} Schlagwörter, möglich sind 8.`, 6000);
      return false;
    }
    if (!next.every(([, list]) => listFits(list, 8, Infinity))) return false;
    act(() => next.forEach(([id, list]) => updateEl(id, { tags: list })));
    return true;
  };
  const known = allTags().filter((t) => !common.includes(t)).slice(0, 20);
  popover(anchor, h('form', { class: 'tag-pop', onsubmit: (e) => {
    e.preventDefault();
    if (save(input.value.split(','))) closePop();
  } },
  h('div', { class: 'pop-title' }, T('Schlagwörter')),
  input,
  known.length ? h('div', { class: 'tag-chips' }, known.map((t) => h('button', { type: 'button', class: 'tag-chip', onclick: () => {
    input.value = [...input.value.split(',').map((x) => x.trim()).filter(Boolean), t].join(', ');
  } }, '+ ' + t))) : null,
  h('div', { class: 'row' }, h('span', { class: 'muted small' }, T('Bis zu 8, durch Komma getrennt')), h('span', { class: 'spacer' }), h('button', { type: 'submit', class: 'btn small primary' }, T('Übernehmen')))), { placement: 'top' });
  setTimeout(() => input.focus(), 0);
}

/* ================================================================== */
/* Filter: nicht passende Elemente abblenden (nur in der eigenen Ansicht) */
/* ================================================================== */

const filter = { tags: new Set(), colors: new Set(), authors: new Set(), statuses: new Set(), reactions: false, actions: false };
const statusOf = (el) => String(el.status || '').trim();
const active = () => filter.tags.size || filter.colors.size || filter.authors.size || filter.statuses.size || filter.reactions || filter.actions;

function matches(el) {
  if (filter.tags.size && !cardTags(el).some((t) => filter.tags.has(t.toLowerCase()))) return false;
  if (filter.colors.size && !filter.colors.has(String(el.fill || el.color || '').toLowerCase())) return false;
  if (filter.authors.size && !(el.author && !el.anon && filter.authors.has(el.author))) return false;
  if (filter.statuses.size && !(el.type === 'card' && filter.statuses.has(statusOf(el)))) return false;
  if (filter.reactions && !(el.reactions && Object.keys(el.reactions).length)) return false;
  if (filter.actions && !(el.type === 'card' && el.action)) return false;
  return true;
}

function applyFilter() {
  app.filter = active() ? matches : null;
  document.getElementById('btn-filter')?.classList.toggle('active', !!app.filter);
  rerenderAll();
  renderFilterBanner();
}

const fbanner = h('div', { id: 'filter-banner', class: 'panel chrome hidden', role: 'status' });
document.body.append(fbanner);

function renderFilterBanner() {
  fbanner.classList.toggle('hidden', !app.filter);
  if (!app.filter) return;
  const list = [...app.els.values()].filter((e) => !['frame', 'connector'].includes(e.type) && !e.hidden);
  const n = list.filter(matches).length;
  fbanner.innerHTML = '';
  fbanner.append(h('span', { html: ICONS.filter }), h('span', {}, h('b', {}, T('Filter aktiv')), T` · ${n} von ${list.length} Elementen passen`),
    h('button', { class: 'btn small', onclick: () => showSidePanel('filter') }, T('Ändern')),
    h('button', { class: 'btn small', onclick: reset }, T('Aufheben')));
}

function reset() {
  filter.tags.clear();
  filter.colors.clear();
  filter.authors.clear();
  filter.statuses.clear();
  filter.reactions = false;
  filter.actions = false;
  applyFilter();
  if (currentSidePanel() === 'filter') renderSidePanel();
}

app.on('renderPanel', (kind, side, close) => {
  if (kind !== 'filter') return;
  side.append(h('div', { class: 'side-head' }, h('h3', {}, T('Filter')), h('span', { class: 'spacer' }), close));
  side.append(h('p', { class: 'muted pad small' }, T('Blendet nicht passende Elemente ab – nur in deiner Ansicht. Innerhalb einer Gruppe genügt ein Treffer, zwischen den Gruppen müssen alle passen.')));
  const toggle = (set, key) => {
    if (set.has(key)) set.delete(key);
    else set.add(key);
    applyFilter();
    renderSidePanel();
  };
  const tags = allTags();
  side.append(h('div', { class: 'filter-group' }, h('div', { class: 'label' }, T('Schlagwörter')),
    tags.length ? h('div', { class: 'tag-chips' }, tags.map((t) => h('button', { class: 'tag-chip' + (filter.tags.has(t.toLowerCase()) ? ' active' : ''), 'aria-pressed': String(filter.tags.has(t.toLowerCase())), onclick: () => toggle(filter.tags, t.toLowerCase()) }, t)))
      : h('p', { class: 'muted small' }, (app.viewOnly ? T('Noch keine Schlagwörter.') : T('Noch keine Schlagwörter. Notiz auswählen → Etikett-Symbol.')))));
  const colors = [...new Set([...app.els.values()].filter((e) => e.type === 'sticky' && !e.hidden).map((e) => String(e.fill || '#fff9b1').toLowerCase()))];
  if (colors.length) {
    side.append(h('div', { class: 'filter-group' }, h('div', { class: 'label' }, T('Farbe (Notizen)')),
      h('div', { class: 'tag-chips' }, colors.map((c) => h('button', { class: 'swatch' + (filter.colors.has(c) ? ' active' : ''), title: colorName(c), 'aria-label': colorName(c), 'aria-pressed': String(filter.colors.has(c)), style: { background: c }, html: app.settings.colorSigns ? signIcon(c) : '', onclick: () => toggle(filter.colors, c) })))));
  }
  const authors = [...new Set([...app.els.values()].filter((e) => e.author && !e.anon && !e.hidden).map((e) => e.author))].sort();
  if (authors.length) {
    side.append(h('div', { class: 'filter-group' }, h('div', { class: 'label' }, T('Erstellt von')),
      h('div', { class: 'tag-chips' }, authors.map((a) => h('button', { class: 'tag-chip' + (filter.authors.has(a) ? ' active' : ''), onclick: () => toggle(filter.authors, a) }, a)))));
  }
  const statuses = [...new Set([...app.els.values()].filter((e) => e.type === 'card' && !e.hidden).map(statusOf).filter(Boolean))].sort();
  if (statuses.length) {
    side.append(h('div', { class: 'filter-group' }, h('div', { class: 'label' }, T('Status (Karten)')),
      h('div', { class: 'tag-chips' }, statuses.map((s) => h('button', { class: 'tag-chip' + (filter.statuses.has(s) ? ' active' : ''), onclick: () => toggle(filter.statuses, s) }, s)))));
  }
  side.append(h('div', { class: 'filter-group' }, h('div', { class: 'label' }, T('Weitere')),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: filter.reactions, onchange: (e) => { filter.reactions = e.target.checked; applyFilter(); renderSidePanel(); } }), T('Nur mit Reaktionen')),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: filter.actions, onchange: (e) => { filter.actions = e.target.checked; applyFilter(); renderSidePanel(); } }), T('Nur Maßnahmen'))));
  if (active()) side.append(h('div', { class: 'side-actions' }, h('button', { class: 'btn small', onclick: reset }, T('Filter aufheben'))));
});

app.on('render', () => app.filter && renderFilterBanner());

app.on('buildCollabTools', (box) => {
  const b = h('button', { class: 'icon-btn', id: 'btn-filter', 'aria-label': T('Filter (Schlagwörter, Farbe, Person, Status)'), 'data-tip': T('Filter'), html: ICONS.filter, 'data-panel': 'filter', onclick: () => toggleSidePanel('filter') });
  box.append(b);
});

/* ================================================================== */
/* Kontextleiste: Schlagwörter, Reaktion, verborgener Bereich          */
/* ================================================================== */

app.on('ctxItems', (items, sel, { locked, one }) => {
  if (!locked && sel.length && sel.every((e) => e.type === 'sticky' || e.type === 'card' || e.type === 'shape')) {
    items.push({ label: T('Schlagwörter'), icon: 'tag', group: 'format', onClick: (anchor) => tagEditor(anchor, sel) });
  }
  if (one && REACT_TYPES.has(one.type)) items.push({ label: T('Reagieren'), icon: 'smile', group: 'collab', onClick: (anchor) => reactPicker(anchor, one) });
  if (one && one.type === 'frame' && app.isFacilitator) {
    items.push({ label: one.concealed ? T('Bereich für Teilnehmende aufdecken') : T('Bereich für Teilnehmende verbergen'), icon: 'eyeOff', group: 'collab', onClick: () => {
      act(() => updateEl(one.id, { concealed: !one.concealed || undefined }));
      toast(one.concealed ? T('Bereich aufgedeckt – alle sehen den Inhalt') : T('Bereich verborgen – nur Moderierende sehen den Inhalt'), 3500);
    } });
  }
});

/* ================================================================== */
/* Als eigene Vorlage speichern                                        */
/* ================================================================== */

app.on('saveTemplate', async (selectionOnly) => {
  const els = selectionOnly ? collectForCopy([...app.sel]) : [...app.els.values()];
  const fit = els.filter((e) => !e.hidden && !e.priv && !['comment', 'file'].includes(e.type)), kept = new Set(fit.map((e) => e.id));
  // Eine Linie zu einem Dateianhang behält dort ein freies Ende. Eine zu Privatem bleibt weg: Ihre Beschriftung gehört zu dessen Inhalt.
  const there = (end) => {
    const at = end?.id && !kept.has(end.id) && getEl(end.id);
    return !end?.id || kept.has(end.id) || (!!at && at.type === 'file' && !at.hidden && !at.priv);
  };
  const usable = fit.filter((e) => e.type !== 'connector' || (there(e.from) && there(e.to))).map((e) => freeLooseEnds(e, kept));
  if (!usable.length) return toast(T('Nichts zum Speichern – Kommentare und Dateianhänge werden nicht in Vorlagen übernommen.'));
  let teams = [];
  try {
    teams = (await api('/api/teams')).teams.filter((t) => t.role !== 'external');
  } catch {}
  const name = h('input', { type: 'text', required: true, maxlength: 80, value: selectionOnly ? '' : app.name });
  const desc = h('input', { type: 'text', maxlength: 200, placeholder: T('Wofür ist die Vorlage gedacht?') });
  const icon = h('input', { type: 'text', maxlength: 4, value: '⭐', style: { width: '64px' } });
  const lang = h('select', { id: 'template-lang' }, TEMPLATE_LANGS.map(([v, l]) => h('option', { value: v }, l)));
  const tags = h('input', { type: 'text', id: 'template-tags', autocomplete: 'off', placeholder: T('durch Komma getrennt') });
  const scope = h('select', {}, h('option', { value: '' }, T('Nur für mich')), app.me?.role === 'admin' ? h('option', { value: 'org' }, T('Alle in dieser Installation (zentrale Vorlage)')) : null, teams.map((t) => h('option', { value: t.id }, T`Team „${t.name}“`)));
  const form = h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    try {
      // Inhalte ohne Autorschaft, Reaktionen und Zuweisungen speichern
      const clean = usable.map(({ reactions, author, anon, task, modLock, concealed, ...rest }) => rest);
      const gaps = {};
      const elements = await bringDocs(clean, null, (n) => (gaps.docs = n));
      const { skipped } = await api('/api/templates', { method: 'POST', body: { boardId: app.boardId, name: name.value.trim(), description: desc.value.trim(), lang: lang.value, tags: tags.value.split(',').map((t) => t.trim()).filter(Boolean), icon: icon.value.trim(), teamId: scope.value === 'org' ? null : scope.value || null, org: scope.value === 'org', elements } });
      m.close();
      toast(scope.value === 'org' ? T`Vorlage „${name.value.trim()}“ gespeichert – sie erscheint in der Vorlagengalerie unter „Unsere Vorlagen“` : T`Vorlage „${name.value.trim()}“ gespeichert – sie erscheint in der Vorlagengalerie unter „Eigene Vorlagen“`, 4500);
      await showGaps(T('Vorlage gespeichert'), T('Das fehlt darin:'), { ...gaps, ...skipped });
    } catch (ex) {
      toast(ex.message, 5000);
    }
  } },
  h('p', { class: 'muted' }, T`Elemente: ${usable.length}. Kommentare, Dateianhänge, Reaktionen und Namen der Autorinnen und Autoren werden nicht übernommen.`),
  h('div', { class: 'form-row' }, h('label', {}, T('Name'), name), h('label', {}, T('Symbol'), icon)),
  h('label', {}, T('Beschreibung'), desc),
  h('div', { class: 'form-row' }, h('label', {}, T('Sprache der Vorlage'), lang), h('label', {}, T('Schlagwörter'), tags)),
  h('label', {}, T('Sichtbar für'), scope),
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Vorlage speichern'))));
  const m = modal(selectionOnly ? T('Auswahl als Vorlage speichern') : T('Board als Vorlage speichern'), form);
  setTimeout(() => name.focus(), 0);
});
