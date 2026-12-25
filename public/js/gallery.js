// Vorlagen-Galerie (wird im Board und im Dashboard verwendet)
import { T, LANG } from './i18n.js';
import { h, api, toast, confirmDialog, design, esc, modal, ICONS } from './util.js';
import { renderSvgDocument } from './render.js';
import { TEMPLATES, CATEGORIES } from './templates.js';
import { isIconKey, iconReady } from './icons.js';
import { keepFocus } from './keep-focus.js';

const previewCache = new Map();
export const hideBuiltin = () => !!design().hideBuiltin;
const OWN = 'Eigene Vorlagen';
const ORG = 'Unsere Vorlagen';
const FEATURED = 'Hervorgehoben';
// Namen in ihrer eigenen Sprache, wie bei einer Sprachwahl üblich
export const TEMPLATE_LANGS = [['', T('ohne Angabe')], ['de', 'Deutsch'], ['en', 'English'], ['es', 'Español'], ['fr', 'Français']];

export function templatePreview(t, els) {
  if (!previewCache.has(t.id)) {
    const list = els || t.build();
    const svg = list.length ? renderSvgDocument(list, { padding: 30, background: '#ffffff' }).svg : '<div class="tpl-blank">+</div>';
    // Noch ohne Symboldatei zeigt die Vorschau Platzhalter: Die darf sie sich nicht merken
    if (list.every((e) => e.type !== 'shape' || !isIconKey(e.shape) || iconReady(e.shape))) previewCache.set(t.id, svg);
    return svg;
  }
  return previewCache.get(t.id);
}

// Eigene und Team-Vorlagen (vom Server) samt den zuletzt verwendeten; Elemente werden erst bei Bedarf geladen
export async function loadCustom() {
  try {
    const r = await api('/api/templates', { quiet: true });
    return {
      recent: r.recent,
      custom: r.templates.map((t) => ({
        id: 'u' + t.id, remoteId: t.id, name: t.name, icon: t.icon || '⭐', category: t.scope === 'org' ? ORG : OWN, custom: true, canDelete: t.canDelete,
        lang: t.lang, tags: t.tags, featured: t.featured, org: t.scope === 'org', note: t.description,
        description: (t.description || (t.scope === 'org' ? T('Zentrale Vorlage') : t.scope === 'team' ? T`Team „${t.teamName}“` : T('Persönliche Vorlage'))) + (t.by ? T` · von ${t.by}` : ''),
      })),
    };
  } catch {
    return { recent: [], custom: [] };
  }
}

// Sortiert zuletzt verwendete Vorlagen nach vorn, der Rest behält seine Reihenfolge.
// „Leeres Board“ ist keine Vorlage im eigentlichen Sinn und bleibt daher immer an erster Stelle.
export function byRecent(list, recent) {
  const rank = (t) => (t.id === 'blank' ? -1 : recent.includes(t.id) ? recent.indexOf(t.id) : recent.length);
  return [...list].sort((a, b) => rank(a) - rank(b));
}

export function markTemplateUsed(t) {
  if (t.id === 'blank') return Promise.resolve();
  return api('/api/templates/used', { method: 'POST', body: { id: t.id }, quiet: true }).catch(() => {});
}

// Eigene Vorlagen erhalten ihr build() erst nach dem Laden der Elemente
export async function loadTemplate(t) {
  if (!t.custom) return t;
  const els = await elementsOf(t);
  return { ...t, build: () => JSON.parse(JSON.stringify(els)) };
}

export function fillPreview(prev, t) {
  if (t.custom) {
    prev.innerHTML = previewCache.get(t.id) || `<div class="tpl-blank">${esc(t.icon)}</div>`;
    if (!previewCache.has(t.id)) elementsOf(t).then((els) => (prev.innerHTML = templatePreview(t, els))).catch(() => {});
  } else prev.innerHTML = templatePreview(t);
}

const customEls = new Map();
async function elementsOf(t) {
  if (!customEls.has(t.remoteId)) customEls.set(t.remoteId, (await api('/api/templates/' + t.remoteId)).elements);
  return customEls.get(t.remoteId);
}

// onPick erhält eine Vorlage mit build() – bei eigenen Vorlagen erst nach dem Laden der Elemente
export function templateGallery(onPick, { showBlank = true } = {}) {
  let cat = 'Alle', q = '', lang = 'all';
  let custom = [], recent = [];
  const grid = h('div', { class: 'tpl-grid' });
  const cats = h('div', { class: 'tpl-cats' });
  const search = h('input', { type: 'search', placeholder: T('Vorlagen durchsuchen …'), class: 'tpl-search', oninput: (e) => { q = e.target.value.toLowerCase(); render(); } });
  const langs = h('select', { class: 'tpl-lang', 'aria-label': T('Sprache der Vorlagen'), onchange: (e) => { lang = e.target.value; render(); } });
  // Mitgelieferte Vorlagen legt die Oberfläche in ihrer eigenen Sprache an
  const langOf = (t) => (t.custom ? t.lang : LANG);
  const edit = (t) => editTemplate(t, async () => {
    ({ custom, recent } = await loadCustom());
    render();
  });
  const pick = async (t) => {
    try {
      onPick(await loadTemplate(t));
    } catch (e) {
      toast(e.message);
    }
  };
  const render = () => keepFocus(cats, draw);
  const draw = () => {
    cats.innerHTML = '';
    const count = (c) => custom.filter((t) => t.category === c).length;
    const special = [ORG, OWN].filter(count), starred = custom.some((t) => t.featured);
    if (cat === FEATURED && !starred) cat = 'Alle';
    const has = new Set([...custom, ...(hideBuiltin() ? [] : TEMPLATES)].map(langOf));
    if (!has.has(lang)) lang = 'all';
    langs.replaceChildren(...[['all', T('Alle Sprachen')], ...TEMPLATE_LANGS.filter(([v]) => v && has.has(v))].map(([v, l]) => h('option', { value: v, selected: v === lang }, l)));
    langs.classList.toggle('hidden', langs.options.length < 3);
    const builtin = hideBuiltin() ? [] : CATEGORIES.slice(1);
    const list = [CATEGORIES[0], ...(starred ? [FEATURED] : []), ...special, ...builtin];
    list.forEach((c) => cats.append(h('button', { class: 'tpl-cat' + (c === cat ? ' active' : ''), 'data-focus': 'cat:' + c, 'aria-pressed': String(c === cat), onclick: () => { cat = c; render(); } }, special.includes(c) ? `⭐ ${T(c)} (${count(c)})` : T(c))));
    grid.innerHTML = '';
    const all = byRecent([...custom, ...(hideBuiltin() ? TEMPLATES.filter((t) => t.id === 'blank') : TEMPLATES)], recent);
    // Hervorgehobene gleich nach dem leeren Board, sonst bleibt die Reihenfolge
    all.sort((a, b) => (b.id === 'blank') - (a.id === 'blank') || !!b.featured - !!a.featured);
    const shown = all.filter((t) => (showBlank || t.id !== 'blank') && (cat === 'Alle' || t.category === cat || (cat === FEATURED && t.featured)) && (lang === 'all' || t.id === 'blank' || langOf(t) === lang)
      && (!q || (t.name + ' ' + t.description + ' ' + (t.tags || []).join(' ')).toLowerCase().includes(q)));
    if (!shown.length) grid.append(h('p', { class: 'muted' }, q ? T('Keine passende Vorlage gefunden.') : T('Noch keine Vorlagen vorhanden.')));
    shown.forEach((t) => {
      const prev = h('div', { class: 'tpl-prev' });
      fillPreview(prev, t);
      const del = t.custom && t.canDelete ? h('button', { class: 'tpl-del icon-btn small', title: T('Vorlage löschen'), 'aria-label': T`Vorlage „${t.name}“ löschen`, onclick: async (e) => {
        e.stopPropagation();
        if (!(await confirmDialog(T('Vorlage löschen'), T`Die Vorlage „${t.name}“ wird gelöscht. Boards, die daraus entstanden sind, bleiben erhalten.`, T('Löschen'), true))) return;
        try {
          await api('/api/templates/' + t.remoteId, { method: 'DELETE' });
          custom = custom.filter((x) => x !== t);
          if (![ORG, OWN].some((c) => c === cat && custom.some((x) => x.category === c)) && [ORG, OWN].includes(cat)) cat = 'Alle';
          render();
        } catch (ex) {
          toast(ex.message);
        }
      } }, '×') : null;
      const more = t.id === 'blank' ? null : h('button', { class: 'tpl-more icon-btn small', title: T('Vorschau'), 'aria-label': T`Vorschau von „${t.name}“`, html: ICONS.zoom, onclick: () => showTemplate(t, { pick: () => pick(t), edit: t.custom && t.canDelete ? () => edit(t) : null }) });
      grid.append(h('div', { class: 'tpl-card-wrap' }, h('button', { class: 'tpl-card', onclick: () => pick(t) }, prev,
        h('div', { class: 'tpl-info' }, h('div', { class: 'tpl-name' }, `${t.icon}  ${t.name}`), h('div', { class: 'tpl-desc' }, t.description), t.tags?.length ? h('div', { class: 'board-tags' }, t.tags.map((x) => h('span', { class: 'tag board-tag' }, x))) : null, recent.includes(t.id) ? h('div', { class: 'tpl-recent' }, T('Zuletzt verwendet')) : null)),
      t.featured ? h('span', { class: 'tpl-badge' }, '★ ' + T('Hervorgehoben')) : null, more, del));
    });
  };
  render();
  loadCustom().then((r) => {
    custom = r.custom;
    recent = r.recent;
    if (custom.length || recent.length) render();
  });
  return h('div', { class: 'tpl-wrap' }, h('div', { class: 'tpl-side' }, search, langs, cats), grid);
}

// Große Vorschau mit Beschreibung, bevor man sich entscheidet
function showTemplate(t, { pick, edit }) {
  const prev = h('div', { class: 'tpl-prev' }), lang = TEMPLATE_LANGS.find(([v]) => v && v === t.lang);
  fillPreview(prev, t);
  const m = modal(`${t.icon}  ${t.name}`, h('div', { class: 'form tpl-detail', id: 'tpl-detail' }, prev, h('p', {}, t.description),
    lang ? h('p', { class: 'muted small' }, T`Sprache: ${lang[1]}`) : null,
    t.tags?.length ? h('div', { class: 'board-tags' }, t.tags.map((x) => h('span', { class: 'tag board-tag' }, x))) : null,
    h('div', { class: 'form-actions' }, edit ? h('button', { type: 'button', class: 'btn', id: 'tpl-edit', onclick: () => {
      m.close();
      edit();
    } }, T('Angaben ändern …')) : null,
    h('button', { type: 'button', class: 'btn primary', id: 'tpl-use', onclick: () => {
      m.close();
      return pick();
    } }, T('Vorlage verwenden')))), { wide: true });
}

// Angaben einer eigenen Vorlage; der Inhalt bleibt. Hervorheben gibt es nur bei zentralen Vorlagen, das prüft auch der Server.
function editTemplate(t, done) {
  const name = h('input', { type: 'text', required: true, maxlength: 80, value: t.name });
  const desc = h('input', { type: 'text', maxlength: 200, value: t.note || '' });
  const lang = h('select', { id: 'template-lang' }, TEMPLATE_LANGS.map(([v, l]) => h('option', { value: v, selected: v === t.lang }, l)));
  const tags = h('input', { type: 'text', id: 'template-tags', autocomplete: 'off', value: (t.tags || []).join(', ') });
  const star = h('input', { type: 'checkbox', id: 'template-featured', checked: t.featured });
  const err = h('div', { class: 'form-error hidden', role: 'alert' });
  const m = modal(T('Vorlage ändern'), h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    err.classList.add('hidden');
    try {
      await api('/api/templates/' + t.remoteId, { method: 'PATCH', body: { name: name.value, description: desc.value, lang: lang.value, tags: tags.value.split(',').map((x) => x.trim()).filter(Boolean), ...(t.org ? { featured: star.checked } : {}) } });
      m.close();
      toast(T('Gespeichert'));
      await done();
    } catch (ex) {
      err.textContent = ex.message;
      err.classList.remove('hidden');
    }
  } },
  h('label', {}, T('Name'), name), h('label', {}, T('Beschreibung'), desc),
  h('div', { class: 'form-row' }, h('label', {}, T('Sprache der Vorlage'), lang), h('label', {}, T('Schlagwörter'), tags)),
  t.org ? h('label', { class: 'check' }, star, T('In der Galerie hervorheben (für alle)')) : null, err,
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Speichern')))));
}
