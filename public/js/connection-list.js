// Verbindungen eines Elements als Liste: wohin führt welche Linie, mit Sprung zum Gegenstück oder zur Linie selbst. Für Tastatur und Bildschirmleser,
// denn auf der Zeichenfläche sind Linien nur zu sehen.
import { T } from './i18n.js';
import { h, modal, throttle, toast } from './util.js';
import { app, stage, getEl, bounds, fitTo, hasMindKids, revealFolded, selectedEls, setSelection } from './core.js';
import { headType } from './render.js';
import { describeEl } from './ui.js';

// Eine Linie aus Sicht des Endes key: Spitze am anderen Ende führt hin, Spitze am eigenen Ende kommt her
function direction(c, key) {
  const start = headType(c.arrowStart, 'none') !== 'none', end = headType(c.arrowEnd, 'arrow') !== 'none';
  const [here, there] = key === 'from' ? [start, end] : [end, start];
  return here && there ? T('In beide Richtungen verbunden mit') : there ? T('Führt zu') : here ? T('Kommt von') : T('Verbunden mit');
}

// Gegenstück einer Linie: Ziel oder ein Hinweis, warum es keines gibt
function target(end) {
  if (!end?.id) return { text: T('freies Ende') };
  const el = getEl(end.id);
  return !el || el.hidden ? { text: T('ein für dich nicht sichtbares Element') } : { id: el.id, text: describeEl(el) };
}

/** Zeilen der Liste: [{ line: Kennung der Linie, id: Ziel (fehlt: kein Sprung), text }] */
export function connectionsOf(id) {
  const el = getEl(id);
  if (!el || el.hidden) return [];
  if (el.type === 'connector') {
    return [['from', T('Anfang')], ['to', T('Ende')]].map(([k, name]) => {
      const t = target(el[k]);
      return { line: null, id: t.id, text: `${name}: ${t.text}` };
    });
  }
  const out = [];
  for (const c of app.els.values()) {
    if (c.type !== 'connector' || c.hidden) continue;
    const key = c.from?.id === id ? 'from' : c.to?.id === id ? 'to' : null;
    if (!key) continue;
    const to = target(c[key === 'from' ? 'to' : 'from']), label = String(c.label || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    out.push({ line: c.id, id: to.id, text: `${direction(c, key)} ${to.text}${label ? ` – ${T`Beschriftung: ${label}`}` : ''}` });
  }
  return out.sort((a, b) => a.text.localeCompare(b.text));
}

export function openConnections(id) {
  if (!getEl(id) || getEl(id).hidden) return;
  const list = h('ul', { class: 'connection-list' });
  const hint = h('p', { class: 'muted' });
  let sig = null, m = null;
  const jump = (to) => {
    const el = getEl(to);
    if (!el || el.hidden) {
      toast(T('Dieses Element gibt es nicht mehr.'));
      return fill();
    }
    m.close();
    revealFolded(to);
    setSelection([to]);
    fitTo(bounds(el), { maxZ: 1.5, pad: 200 });
    return stage.focus({ preventScroll: true });
  };
  // Die Liste folgt dem Board, der Fokus bleibt auf derselben Zeile
  const fill = () => {
    const rows = connectionsOf(id), next = JSON.stringify(rows);
    if (next === sig) return;
    sig = next;
    const focus = document.activeElement?.closest?.('.connection-list') ? document.activeElement.dataset.key : null;
    list.replaceChildren(...rows.map((r, i) => h('li', {},
      r.id ? h('button', { type: 'button', class: 'btn block', 'data-key': `${r.line}:${r.id}`, onclick: () => jump(r.id) }, r.text) : h('span', { class: 'btn-like' }, r.text),
      r.line ? h('button', { type: 'button', class: 'btn small', 'data-key': `line:${r.line}`, 'aria-label': T`Linie ${i + 1} auswählen: ${r.text}`, onclick: () => jump(r.line) }, T('Linie')) : null)));
    const el = getEl(id), n = rows.length;
    hint.textContent = !el ? T('Dieses Element gibt es nicht mehr.')
      : el.type === 'connector' ? T('Wähle ein Ende, um dorthin zu springen.')
        : !n ? T`${describeEl(el)} hat keine Verbindungen.`
          : `${n === 1 ? T`${describeEl(el)} hat 1 Verbindung.` : T`${describeEl(el)} hat ${n} Verbindungen.`} ${T('Wähle ein Ziel, um dorthin zu springen. Die Pfeiltasten wechseln die Zeile.')}`;
    if (focus) (list.querySelector(`[data-key="${CSS.escape(focus)}"]`) || list.querySelector('button'))?.focus();
  };
  list.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const rows = [...list.children], at = rows.findIndex((li) => li.contains(document.activeElement));
    for (let i = at + (e.key === 'ArrowDown' ? 1 : -1); rows[i]; i += e.key === 'ArrowDown' ? 1 : -1) {
      const b = rows[i].querySelector('button');
      if (b) return b.focus();
    }
  });
  const watch = throttle(fill, 300);
  fill();
  m = modal(T('Verbindungen'), h('div', { class: 'form' }, hint, list), { onClose: () => app.off('render', watch) });
  app.on('render', watch);
  list.querySelector('button')?.focus();
}
app.on('openConnections', openConnections);

// Strg+. klappt an Mindmap-Knoten weiter den Ast (core.js), sonst öffnet es die Liste. Mit Umschalt öffnet es sie immer.
app.on('key', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.code !== 'Period' || document.body.classList.contains('presenting')) return;
  const sel = selectedEls().filter((el) => !el.hidden);
  if (!e.shiftKey && !app.viewOnly && sel.some(hasMindKids)) return;
  e.preventDefault();
  if (sel.length !== 1) return toast(T('Wähle zuerst genau ein Element aus.'));
  return openConnections(sel[0].id);
});
