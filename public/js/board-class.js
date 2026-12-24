// Vertraulichkeitsstufe eines Boards: Marke für Übersicht und Board, Auswahl im Teilen-Dialog. Die Grenzen setzt der Server durch (lib/board-classes.js).
import { T } from './i18n.js';
import { h, api, confirmDialog, toast } from './util.js';

const RULES = [
  ['noLinks', T('Keine Link-Freigaben, Einbettungen und Vorlagenlinks')],
  ['noGuests', T('Keine Gäste und keine Einbettungen')],
  ['noCopy', T('Kopieren und Exportieren nur für Besitzer, keine Vorlagenlinks')],
  ['noAi', T('Keine KI-Funktionen')],
];
export const classRules = (k) => RULES.filter(([key]) => k?.[key]).map(([, text]) => text);

// Fällt beim Wechsel eine Grenze weg, oder liegt die neue Stufe tiefer? Dann ist es Herabstufen; es entscheidet der Server (loosens in lib/board-classes.js).
export const dropsRule = (was, next) => RULES.some(([key]) => was?.[key] && !next?.[key]);

export const classTag = (k, attrs = {}) => (k ? h('span', { class: 'tag status-tag class-tag', 'data-class': k.id, title: [T`Vertraulichkeit: ${k.name}`, ...classRules(k)].join('\n'), ...attrs },
  h('span', { class: 'status-dot', style: { background: k.color }, 'aria-hidden': 'true' }), k.name) : null);

// Stufen eines Boards für Besitzer. null: Funktion nicht genutzt oder gerade nicht erreichbar
export async function loadClass(boardId) {
  try {
    const info = await api(`/api/boards/${boardId}/class`, { quiet: true });
    return info.classes.length ? { ...info, now: info.classes.find((k) => k.id === info.current) || null } : null;
  } catch {
    return null;
  }
}

export function classSection(boardId, info, done) {
  const rank = (id) => info.classes.findIndex((k) => k.id === id); // ohne Stufe: -1
  const cur = rank(info.current);
  const loosens = (id) => rank(id) < cur || dropsRule(info.now, info.classes.find((k) => k.id === id));
  // Stufen, die niedriger liegen oder weniger verbieten, stehen nur zur Wahl, wenn die Person herabstufen darf
  const select = h('select', { class: 'board-class', 'aria-label': T('Vertraulichkeitsstufe') },
    info.lower || cur < 0 ? h('option', { value: '', selected: cur < 0 }, T('Keine Stufe')) : null,
    info.classes.filter((k) => info.lower || k.id === info.current || !loosens(k.id)).map((k) => h('option', { value: k.id, selected: k.id === info.current }, k.name)));
  select.onchange = async () => {
    const next = info.classes.find((k) => k.id === select.value) || null, rules = classRules(next);
    const back = () => (select.value = info.current || '');
    if ((rank(select.value) > cur || dropsRule(next, info.now)) && (rules.length || !info.lower) && !(await confirmDialog(T('Vertraulichkeitsstufe ändern'),
      [rules.length ? T`Für „${next.name}“ gilt: ${rules.join('. ')}. Bestehende Freigaben, die dem widersprechen, enden sofort und leben später nicht wieder auf.` : '', info.lower ? '' : T('Zurück auf eine niedrigere Stufe kannst du das Board danach nicht mehr setzen.')].filter(Boolean).join(' '), T('Ändern')))) return back();
    try {
      await api(`/api/boards/${boardId}/class`, { method: 'PUT', body: { classId: select.value || null } });
      toast(T('Vertraulichkeitsstufe geändert'));
      done();
    } catch (e) {
      back();
      toast(e.message, 5000);
    }
  };
  const rules = classRules(info.now);
  return h('div', { class: 'share-block', id: 'class-share' }, h('div', { class: 'label' }, T('Vertraulichkeitsstufe')),
    h('div', { class: 'row' }, info.now ? h('span', { class: 'status-dot', style: { background: info.now.color }, 'aria-hidden': 'true' }) : null, select),
    rules.length ? h('ul', { class: 'muted small class-rules' }, rules.map((r) => h('li', {}, r))) : null,
    info.lower ? null : h('p', { class: 'muted small' }, T('Du kannst das Board höher einstufen, aber nicht niedriger. Stufen, die eine Grenze aufheben, zählen als niedriger.')));
}
