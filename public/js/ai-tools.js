// KI-Funktionen: zusammenfassen, Notizen gruppieren, übersetzen, Diagramm oder Mindmap aus einer Beschreibung.
// Der Browser nennt dem Server nur Kennungen (lib/ai.js). Ablauf immer gleich: zeigen, was an welchen Host geht, erst nach einem Klick senden, Ergebnis als
// Vorschau zeigen, erst nach einem weiteren Klick einfügen, und das über die gewöhnlichen Operationen. Ergebnisse sind reiner Text, nie HTML.
import { T, LANG, LOCALE } from './i18n.js';
import { h, api, toast, modal, debounce, unionRect, loadPref, savePref } from './util.js';
import { renderSvgDocument } from './render.js';
import { app, getEl, bounds, act, setEl, setSelection, fitTo, freeCenter, isLocked, collectForCopy, duplicateEls, makeElement, autoHeight } from './core.js';
import { aiOffered, placeElements, replaceWhole } from './ui.js';
import { readDiagram } from './diagram-parse.js';
import { orgElements } from './org-parse.js';

const READABLE = new Set(['sticky', 'text', 'shape', 'frame', 'card', 'connector', 'table']);
const url = (what) => `/api/boards/${encodeURIComponent(app.boardId)}/ai/${what}`;
const MOODS = { positive: T('Positiv'), neutral: T('Neutral'), negative: T('Negativ') };
const count = (n, one, many) => (n === 1 ? one : many);

const errorLine = () => h('div', { class: 'form-error hidden', role: 'alert' });
const showError = (el, text) => {
  el.textContent = text || '';
  el.classList.toggle('hidden', !text);
};

// Eine laufende Anfrage mit „Abbrechen“. Schließt jemand den Dialog, endet sie ebenfalls, auch beim Anbieter.
function runner() {
  let stop = null;
  return {
    get on() { return !!stop; },
    cancel: () => stop?.abort(),
    /** null: abgebrochen */
    async send(what, body) {
      const mine = (stop = new AbortController());
      try {
        const out = await api(url(what), { method: 'POST', body, signal: mine.signal });
        return mine.signal.aborted ? null : out;
      } catch (e) {
        if (mine.signal.aborted) return null;
        throw e;
      } finally {
        if (stop === mine) stop = null;
      }
    },
  };
}
const waiting = (run) => h('div', { class: 'row wrap ai-wait', role: 'status' }, h('span', { class: 'spinner sm', 'aria-hidden': 'true' }), h('span', {}, T('Der KI-Dienst arbeitet. Das kann einen Moment dauern.')),
  h('button', { type: 'button', class: 'btn small ai-cancel', onclick: () => run.cancel() }, T('Abbrechen')));

/* ---------------- Auswahl: zeigen, senden, Vorschau ---------------- */

// extra: Angaben vor dem Senden ({ el, body() }), show(ergebnis, m, zurück): Vorschau mit den Knöpfen zum Übernehmen
function selectionDialog({ title, action, ids, intro, extra, show }) {
  const run = runner(), box = h('div', { class: 'form ai-dialog' }), err = errorLine();
  let open = true, info = null;
  const m = modal(title, box, { wide: true, onClose: () => {
    open = false;
    run.cancel();
  } });
  const ask = (message) => {
    showError(err, message);
    const texts = info.texts.length;
    const options = extra?.(info);
    box.replaceChildren(h('p', { class: 'muted' }, intro), ...(options ? [options.el] : []),
      h('div', { class: 'notice ai-consent' },
        h('p', {}, h('b', {}, T`Diese Texte gehen an ${info.host} (Modell ${info.model}).`)),
        h('p', {}, count(texts, T`1 Text mit ${info.chars.toLocaleString(LOCALE)} Zeichen.`, T`${texts} Texte mit zusammen ${info.chars.toLocaleString(LOCALE)} Zeichen.`), ' ',
          T('Nicht dabei sind Namen von Personen aus eigenen Feldern, der Name des Boards, private und verborgene Inhalte, Dokumente, Dateien und Bilder. Was in den Texten selbst steht, geht mit, auch Namen.')),
        h('details', {}, h('summary', {}, T('Diese Texte ansehen')), h('ul', { class: 'ai-texts' }, info.texts.map((t) => h('li', {}, t))))),
      err,
      h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')),
        h('button', { type: 'button', class: 'btn primary ai-send', onclick: () => send(options?.body() || {}) }, T('Senden'))));
    box.querySelector('.ai-send').focus();
  };
  const load = async (message) => {
    box.replaceChildren(h('p', { class: 'muted', role: 'status' }, T('Wird geladen …')));
    try {
      info = await run.send('preview', { action, ids });
      if (open && info) ask(message);
    } catch (e) {
      if (!open) return;
      showError(err, e.message);
      box.replaceChildren(err, h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Schließen'))));
    }
  };
  const send = async (options) => {
    if (run.on) return;
    showError(err, '');
    box.replaceChildren(waiting(run));
    try {
      const out = await run.send('run', { action, ids, stand: info.stand, service: info.service, ...options });
      if (!open) return;
      if (!out) return ask('');
      box.replaceChildren(...show(out, m, options));
    } catch (e) {
      if (!open) return;
      // Hat sich die Auswahl geändert, muss die Person erst sehen, was jetzt gesendet würde
      if (e.code === 'ai_changed') load(e.message);
      else ask(e.message);
    }
  };
  load();
}
const HINT = () => h('p', { class: 'muted small' }, T('Von einer KI erzeugt. Bitte prüfe das Ergebnis, es kann Fehler enthalten.'));
const editable = () => aiOffered() || (toast(T('Das Bearbeiten ist gerade gesperrt')), false);

/* ---------------- Zusammenfassen ---------------- */

const asText = ({ themes, steps }) => [
  ...themes.map((t) => [t.title, ...t.points.map((p) => `• ${p}`)].filter(Boolean).join('\n')),
  steps.length ? [T('Nächste Schritte'), ...steps.map((s) => `• ${s}`)].join('\n') : '',
].filter(Boolean).join('\n\n');

function summarize(ids) {
  selectionDialog({ title: T('Zusammenfassen'), action: 'summary', ids, intro: T('Fasst die ausgewählten Inhalte nach Themen zusammen und nennt nächste Schritte.'), show: (out, m) => {
    const text = h('textarea', { rows: 16, class: 'ai-result', 'aria-label': T('Zusammenfassung') }, asText(out));
    return [HINT(), text, h('div', { class: 'form-actions' },
      h('button', { type: 'button', class: 'btn', onclick: () => navigator.clipboard.writeText(text.value).then(() => toast(T('Kopiert')), () => toast(T('Kopieren nicht möglich'))) }, T('Kopieren')),
      h('button', { type: 'button', class: 'btn primary ai-apply', onclick: () => {
        if (!text.value.trim() || !editable()) return;
        placeElements([autoHeight(makeElement('text', 0, 0, { w: 520, fontSize: 18, text: text.value.trim() }))], { select: true });
        m.close();
      } }, T('Als Text einfügen')))];
  } });
}

/* ---------------- Notizen gruppieren ---------------- */

const GAP = 20, HEAD = 60, PAD = 40, SPACE = 80;

// Je Gruppe ein Frame, die Notizen darin als Raster. Ein Schritt: „Rückgängig“ bringt alles zurück.
function arrange(groups) {
  const free = groups.map((g) => ({ title: g.title, notes: g.ids.map(getEl).filter((e) => e && e.type === 'sticky' && !e.hidden && !isLocked(e)) })).filter((g) => g.notes.length);
  const lost = groups.reduce((n, g) => n + g.ids.length, 0) - free.reduce((n, g) => n + g.notes.length, 0);
  if (!free.length) return toast(T('Diese Notizen lassen sich nicht mehr verschieben'));
  for (const g of free) {
    const cols = Math.ceil(Math.sqrt(g.notes.length));
    const cw = Math.max(...g.notes.map((s) => bounds(s).w)), ch = Math.max(...g.notes.map((s) => bounds(s).h));
    Object.assign(g, { cols, cw, ch, w: Math.max(360, cols * (cw + GAP) - GAP + 2 * PAD), h: Math.ceil(g.notes.length / cols) * (ch + GAP) - GAP + HEAD + PAD });
  }
  const perRow = Math.ceil(Math.sqrt(free.length));
  let y = 0, width = 0;
  for (let i = 0; i < free.length; i += perRow) {
    const row = free.slice(i, i + perRow);
    let x = 0;
    for (const g of row) {
      Object.assign(g, { x, y });
      x += g.w + SPACE;
    }
    width = Math.max(width, x - SPACE);
    y += Math.max(...row.map((g) => g.h)) + SPACE;
  }
  const height = y - SPACE, c = freeCenter(width, height), x0 = Math.round(c.x - width / 2), y0 = Math.round(c.y - height / 2);
  act(() => {
    for (const g of free) {
      setEl(makeElement('frame', 0, 0, { x: x0 + g.x, y: y0 + g.y, w: g.w, h: g.h, title: g.title }));
      g.notes.forEach((s, i) => {
        const b = bounds(s), cur = getEl(s.id);
        setEl({ ...cur, x: cur.x + x0 + g.x + PAD + (i % g.cols) * (g.cw + GAP) - b.x, y: cur.y + y0 + g.y + HEAD + Math.floor(i / g.cols) * (g.ch + GAP) - b.y });
      });
    }
  });
  setSelection([]);
  fitTo({ x: x0, y: y0, w: width, h: height }, { maxZ: 1 });
  toast(lost ? count(lost, T('Gruppiert. 1 Notiz blieb, wo sie ist: Sie ist gesperrt oder nicht mehr da.'), T`Gruppiert. ${lost} Notizen blieben, wo sie sind: Sie sind gesperrt oder nicht mehr da.`) : count(free.length, T('1 Gruppe angelegt'), T`${free.length} Gruppen angelegt`), 5000);
}

function group(ids) {
  selectionDialog({ title: T('Notizen gruppieren'), action: 'group', ids, intro: T('Ordnet die ausgewählten Notizen in Gruppen. Jede Notiz bleibt erhalten und unverändert, sie bekommt nur einen neuen Platz.'),
    extra: () => {
      const by = h('select', {}, h('option', { value: 'theme' }, T('Nach Thema')), h('option', { value: 'mood' }, T('Nach Stimmung')));
      return { el: h('label', {}, T('Ordnen'), by), body: () => ({ by: by.value }) };
    },
    show: (out, m, { by }) => {
      const groups = [...out.groups.map((g) => ({ ids: g.ids, title: by === 'mood' ? MOODS[g.title] : g.title })), ...(out.rest.length ? [{ ids: out.rest, title: T('Ohne Gruppe') }] : [])];
      const rows = groups.map((g) => {
        const title = h('input', { type: 'text', value: g.title, maxlength: 200, 'aria-label': T('Titel der Gruppe') });
        return { g, title, el: h('div', { class: 'ai-group' }, title, h('ul', { class: 'ai-texts' }, g.ids.map((id) => h('li', {}, String(getEl(id)?.text || '…'))))) };
      });
      return [HINT(), h('div', { class: 'ai-groups' }, rows.map((r) => r.el)), h('div', { class: 'form-actions' },
        h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Verwerfen')),
        h('button', { type: 'button', class: 'btn primary ai-apply', onclick: () => {
          if (!editable()) return;
          m.close();
          arrange(rows.map((r) => ({ ids: r.g.ids, title: r.title.value.trim() || r.g.title })));
        } }, T('Gruppen anlegen')))];
    } });
}

/* ---------------- Übersetzen ---------------- */

const langName = (code) => {
  try {
    return new Intl.DisplayNames([LOCALE], { type: 'language' }).of(code) || code;
  } catch {
    return code;
  }
};

// Kopie der Auswahl mit den übersetzten Texten. Was inzwischen anders lautet, bleibt, wie es ist.
function translatedCopy(ids, texts) {
  const list = collectForCopy(ids.filter((id) => getEl(id))), byId = new Map(list.map((e) => [e.id, e]));
  const hits = [];
  for (const { id, key, from, text } of texts) {
    const el = byId.get(id), cell = /^(\d+)\.(\d+)$/.exec(key);
    if (!el || (cell ? el.cells?.[cell[1]]?.[cell[2]] : el[key]) !== from) continue;
    if (cell) {
      if (text.startsWith('=')) continue; // sonst würde aus dem Text eine Formel
      el.cells[cell[1]][cell[2]] = text;
    } else {
      el[key] = text;
      if (key === 'text') delete el.runs; // Die Formatierung einzelner Wörter passt nicht mehr
    }
    hits.push(id);
  }
  if (!hits.length) return 0;
  const area = unionRect(list.filter((e) => e.type !== 'connector').map(bounds)) || unionRect(list.map(bounds));
  duplicateEls(list.map((e) => (e.type === 'text' ? autoHeight(e) : e)), Math.round(area.w + 80), 0);
  fitTo({ ...area, x: area.x + area.w + 80 }, { maxZ: 1 });
  return hits.filter((id) => !globalThis.ElementLimits.over(byId.get(id))).length;
}

function translate(ids) {
  selectionDialog({ title: T('Übersetzen'), action: 'translate', ids, intro: T('Übersetzt die Texte der ausgewählten Elemente. Formeln und Tabellenspalten mit festem Feldtyp bleiben, wie sie sind.'),
    extra: ({ langs }) => {
      const wish = loadPref('aiLang', LANG);
      const lang = h('select', {}, langs.map((c) => [c, langName(c)]).sort((a, b) => a[1].localeCompare(b[1], LOCALE)).map(([c, name]) => h('option', { value: c, selected: c === wish }, name)));
      return { el: h('label', {}, T('Zielsprache'), lang), body: () => {
        savePref('aiLang', lang.value);
        return { lang: lang.value };
      } };
    },
    show: (out, m) => {
      const changed = out.texts.filter((t) => t.text !== t.from);
      const done = (n) => {
        m.close();
        const left = changed.length - n;
        toast(!left ? T('Übersetzung übernommen') : count(left, T('Übernommen. 1 Text blieb unverändert: Er ist gesperrt, wurde inzwischen geändert oder würde zu lang.'), T`Übernommen. ${left} Texte blieben unverändert: Sie sind gesperrt, wurden inzwischen geändert oder würden zu lang.`), 5000);
      };
      return [HINT(), out.missing ? h('p', { class: 'warn-text', role: 'status' }, count(out.missing, T('Für 1 Text kam keine brauchbare Übersetzung. Er bleibt, wie er ist.'), T`Für ${out.missing} Texte kam keine brauchbare Übersetzung. Sie bleiben, wie sie sind.`)) : '',
        changed.length ? h('div', { class: 'table-wrap ai-table' }, h('table', { class: 'admin-table' }, h('thead', {}, h('tr', {}, h('th', {}, T('Bisher')), h('th', {}, T('Übersetzung')))),
          h('tbody', {}, changed.map((t) => h('tr', {}, h('td', {}, t.from), h('td', {}, t.text)))))) : h('p', {}, T('Alle Texte sind schon in dieser Sprache.')),
        h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Verwerfen')),
          !changed.length ? null : h('button', { type: 'button', class: 'btn ai-replace', onclick: () => {
            if (!editable()) return;
            done(act(() => changed.filter((t) => replaceWhole(t.id, t.key, t.from, t.text)).length));
          } }, T('Texte ersetzen')),
          !changed.length ? null : h('button', { type: 'button', class: 'btn primary ai-apply', onclick: () => {
            if (!editable()) return;
            done(translatedCopy(ids, changed));
          } }, T('Als Kopie daneben')))];
    } });
}

/* ---------------- Diagramm oder Mindmap ---------------- */

const DRAWN = [['flow', T('Flussdiagramm')], ['mindmap', T('Mindmap')], ['sequence', T('Sequenzdiagramm')], ['state', T('Zustandsdiagramm')], ['class', T('Klassendiagramm')], ['er', T('Datenmodell (ER)')]];

app.on('openAiDiagram', async () => {
  if (!editable()) return;
  const run = runner(), err = errorLine(), wrong = errorLine(), skipped = h('p', { class: 'muted small', role: 'status' }), wait = h('div', {});
  let info = null, open = true, els = [], drawn = null;
  const kind = h('select', { onchange: () => sync() }, DRAWN.map(([v, l]) => h('option', { value: v }, l)));
  const wish = h('textarea', { rows: 4, maxlength: 4000, class: 'ai-wish' });
  const wishLabel = h('span', {}), where = h('div', { class: 'notice ai-consent' });
  const source = h('textarea', { rows: 14, class: 'mono', spellcheck: false, 'aria-label': T('Diagrammtext') });
  const preview = h('div', { class: 'diagram-preview' });
  const result = h('div', { class: 'hidden' }, HINT(), h('div', { class: 'diagram-split' }, source, preview), wrong, skipped);
  const make = h('button', { type: 'button', class: 'btn primary ai-send', disabled: true, onclick: () => send() });
  const insert = h('button', { type: 'button', class: 'btn primary ai-apply hidden', onclick: () => {
    draw();
    if (!els.length || !editable()) return;
    placeElements(els.map((x) => (x.type === 'shape' ? { ...x, author: app.user.name || '' } : x)), { select: true });
    m.close();
  } }, T('Einfügen'));
  const refining = () => drawn === kind.value && !!source.value.trim();
  // Eine andere Art beginnt von vorn: Der vorhandene Text passt nicht zu ihr
  const sync = () => {
    const again = refining();
    wishLabel.textContent = again ? T('Was soll sich ändern?') : T('Beschreibung');
    make.textContent = again ? T('Anpassen') : T('Erzeugen');
    if (info) where.textContent = again ? T`Deine Beschreibung und der Diagrammtext unten gehen an ${info.host} (Modell ${info.model}). Vom Board selbst geht nichts mit.` : T`Deine Beschreibung geht an ${info.host} (Modell ${info.model}). Vom Board selbst geht nichts mit.`;
  };
  const draw = () => {
    try {
      const read = drawn === 'mindmap' ? { els: orgElements(source.value, { mind: true }), notes: [] } : readDiagram(source.value);
      els = read.els;
      skipped.textContent = read.notes.length ? T`Nicht übernommen: ${read.notes.map((n) => n.text).join(', ')}` : '';
      preview.innerHTML = renderSvgDocument(els, { padding: 30 }).svg;
      showError(wrong, '');
    } catch (e) {
      els = [];
      preview.innerHTML = '';
      skipped.textContent = '';
      showError(wrong, e.message);
    }
  };
  source.addEventListener('input', debounce(() => {
    draw();
    sync();
  }, 250));
  const send = async () => {
    if (run.on || !info) return;
    showError(err, '');
    if (!wish.value.trim()) {
      showError(err, T('Bitte beschreibe, was entstehen soll.'));
      return wish.focus();
    }
    wait.replaceChildren(waiting(run));
    [wish, kind, source, insert].forEach((el) => (el.disabled = true));
    try {
      const out = await run.send('diagram', { kind: kind.value, text: wish.value, service: info.service, ...(refining() ? { previous: source.value } : {}) });
      if (!open || !out) return;
      drawn = out.kind;
      source.value = out.source;
      wish.value = '';
      result.classList.remove('hidden');
      insert.classList.remove('hidden');
      make.classList.remove('primary');
      draw();
    } catch (e) {
      if (!open) return;
      if (e.code === 'ai_changed') info = (await run.send('preview', { action: 'diagram' }).catch(() => null)) || info;
      showError(err, e.message);
    } finally {
      wait.replaceChildren();
      [wish, kind, source, insert].forEach((el) => (el.disabled = false));
      sync();
    }
  };
  const m = modal(T('Diagramm oder Mindmap mit KI'), h('div', { class: 'form ai-dialog' },
    h('p', { class: 'muted' }, T('Beschreibe in eigenen Worten, was entstehen soll. Eingefügt werden gewöhnliche Formen und Verbindungen, erst nach deinem Klick.')),
    h('label', {}, T('Art'), kind), h('label', {}, wishLabel, wish), where, err, wait, result,
    h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Schließen')), make, insert)), { wide: true, onClose: () => {
    open = false;
    run.cancel();
  } });
  sync();
  wish.focus();
  try {
    info = await run.send('preview', { action: 'diagram' });
    make.disabled = !info;
    sync();
  } catch (e) {
    showError(err, e.message);
  }
});

/* ---------------- Menü ---------------- */

app.on('ctxItems', (items, sel) => {
  if (!aiOffered() || app.canCopy === false) return;
  const ids = collectForCopy(sel.map((e) => e.id)).filter((e) => READABLE.has(e.type)).map((e) => e.id);
  if (!ids.length) return;
  const notes = ids.filter((id) => getEl(id).type === 'sticky');
  items.push({ label: T('KI-Funktionen'), icon: 'magic', group: 'actions', onClick: () => {}, items: () => [
    { label: T('Zusammenfassen …'), icon: 'text', onClick: () => summarize(ids) },
    notes.length > 1 ? { label: T('Notizen gruppieren …'), icon: 'grid', onClick: () => group(notes) } : null,
    { label: T('Übersetzen …'), icon: 'comment', onClick: () => translate(ids) },
  ].filter(Boolean) });
});
