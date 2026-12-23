// Am Bildschirmrand anheften: Miniaturen bleiben beim Navigieren stehen, ein Klick springt zum Original. Gilt nur für diese Person in diesem
// Browser. Gemerkt werden Kennungen, gezeichnet wird, was das Board dieser Person gerade zeigt: Privates anderer, Verborgenes, eingeklappte
// Äste und ausgeblendete Ebenen verschwinden damit auch hier.
import { T } from './i18n.js';
import { h, ICONS, loadPref, savePref, throttle, toast, boardBackground } from './util.js';
import { app, getEl, setSelection, fitTo, bounds, frameChildren, isFolded, revealFolded } from './core.js';
import { closePop, describeEl } from './ui.js';
import { renderSvgDocument, isFlipCard, faceOf } from './render.js';

const MAX_PINS = 12;
const SIDES = ['right', 'bottom', 'left', 'top'];
const MOVE = { right: T('An den rechten Rand legen'), bottom: T('An den unteren Rand legen'), left: T('An den linken Rand legen'), top: T('An den oberen Rand legen') };
const key = () => 'pins.' + app.boardId;

const read = () => {
  const p = loadPref(key(), null);
  return { side: SIDES.includes(p?.side) ? p.side : 'right', open: p?.open !== false, ids: Array.isArray(p?.ids) ? p.ids.filter((x) => typeof x === 'string').slice(0, MAX_PINS) : [] };
};
const write = (p) => {
  savePref(key(), p);
  drawn = '';
  draw();
};

const shown = (id) => {
  const el = getEl(id);
  return el && !el.hidden && !isFolded(id) ? el : null;
};
const pinnable = (el) => el && !el.hidden && !['comment', 'connector'].includes(el.type) && el.w > 0 && el.h > 0;

function toggle(ids) {
  const p = read();
  if (ids.every((id) => p.ids.includes(id))) return write({ ...p, ids: p.ids.filter((id) => !ids.includes(id)) });
  // Was es nicht mehr gibt, macht zuerst Platz
  let next = [...new Set([...p.ids, ...ids])];
  if (next.length > MAX_PINS) next = next.filter((id) => getEl(id));
  if (next.length > MAX_PINS) return toast(T`Höchstens ${MAX_PINS} Elemente lassen sich anheften`);
  write({ ...p, open: true, ids: next });
  toast(T('Am Bildschirmrand angeheftet – nur für dich in diesem Browser'));
}

function jump(id) {
  if (!shown(id)) return;
  revealFolded(id);
  setSelection([id]);
  fitTo(bounds(getEl(id)), { maxZ: 1.5, pad: 120 });
}

const bar = h('aside', { id: 'edge-pins', class: 'panel chrome hidden', 'aria-label': T('Angeheftete Elemente') });
document.body.append(bar);

const contentOf = (el) => (el.type === 'frame' ? [el, ...frameChildren(el).filter((k) => !isFolded(k.id))] : el.type === 'chart' && shown(el.sourceId) ? [el, shown(el.sourceId)] : [el]);

let drawn = '', parts = [];
function draw() {
  const p = read(), list = p.ids.map(shown).filter(Boolean);
  bar.classList.toggle('hidden', !list.length);
  if (!list.length) return void ((drawn = ''), (parts = []), bar.replaceChildren());
  // Elemente werden bei jeder Änderung ersetzt, nie verändert: Gleiche Objekte bedeuten ein gleiches Bild
  const now = p.open ? list.flatMap(contentOf) : [], sig = JSON.stringify([p, list.map((e) => e.id)]);
  if (sig === drawn && now.length === parts.length && now.every((e, i) => e === parts[i])) return;
  drawn = sig;
  parts = now;
  const focus = bar.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  bar.className = `panel chrome at-${p.side}${p.open ? '' : ' closed'}`;
  const side = SIDES[(SIDES.indexOf(p.side) + 1) % SIDES.length];
  const icon = (name, title, k, onclick, more = {}) => h('button', { type: 'button', class: 'icon-btn small', title, 'aria-label': title, 'data-key': k, html: ICONS[name], onclick, ...more });
  bar.replaceChildren(h('div', { class: 'edge-head' },
    icon('pin', p.open ? T('Angeheftete Elemente ausblenden') : T`Angeheftete Elemente einblenden (${list.length})`, 'open', () => write({ ...read(), open: !p.open }), { 'aria-expanded': String(p.open) }),
    p.open ? icon('swap', MOVE[side], 'side', () => write({ ...read(), side })) : null),
  ...(p.open ? list.map((el) => {
    const name = describeEl(isFlipCard(el) ? { ...faceOf(el), back: undefined } : el, 60), b = bounds(el);
    const { svg } = renderSvgDocument(contentOf(el), { bounds: b, padding: Math.max(2, Math.max(b.w, b.h) * 0.03), board: boardBackground(app.session) });
    return h('div', { class: 'edge-pin' },
      h('button', { type: 'button', class: 'edge-jump', title: name, 'aria-label': T`Springen zu: ${name}`, 'data-key': 'j' + el.id, html: svg, onclick: () => jump(el.id) }),
      icon('close', T`Lösen: ${name}`, 'x' + el.id, () => toggle([el.id])));
  }) : []));
  if (focus) (bar.querySelector(`[data-key="${CSS.escape(focus)}"]`) || bar.querySelector('button')).focus();
}

app.on('loaded', draw);
app.on('render', throttle(draw, 700));

app.on('ctxItems', (items, sel) => {
  const ids = sel.filter(pinnable).map((e) => e.id);
  if (!ids.length) return;
  const on = ids.every((id) => read().ids.includes(id));
  items.push({ label: on ? T('Vom Bildschirmrand lösen') : T('Am Bildschirmrand anheften'), icon: 'pin', onClick: () => { closePop(); toggle(ids); } });
});
