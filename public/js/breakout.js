// Gruppenarbeit: Anwesende auf Frames verteilen, jede Person springt zu ihrem. Der Server verteilt und prüft; Teilnehmende erfahren nur den
// eigenen Frame. „Ansicht festhalten“ wirkt nur hier im Browser und ist kein Zugriffsschutz.
import { T } from './i18n.js';
import { h, modal, toast, confirmDialog } from './util.js';
import { app, getEl, frames, fitTo, fitAll, holdView, applyView, animateView, finishEdit, gestureActive } from './core.js';
import { toolsReserved } from './moderation.js';

const MAX_FRAMES = 50;
const OFFLINE_MS = 8000;
const banner = h('div', { id: 'breakout-banner', class: 'panel chrome hidden', role: 'status' });
document.body.append(banner);

let mine = null; // { key, frame, back }: laufende Gruppenarbeit als teilnehmende Person, back ist die Ansicht davor
let leadKey = null;
let offlineSince = 0;
let jumpTimer = 0;

const running = () => (app.session.breakout?.active ? app.session.breakout : null);
const leading = () => !!running()?.assign;
const presenting = () => document.body.classList.contains('presenting');
const titleOf = (id) => getEl(id)?.title || T('Frame');
const storeKey = 'breakout.' + app.boardId;

function remember(v) {
  try {
    if (v) sessionStorage.setItem(storeKey, JSON.stringify(v));
    else sessionStorage.removeItem(storeKey);
  } catch {}
}
function remembered(key) {
  try {
    const v = JSON.parse(sessionStorage.getItem(storeKey));
    return v?.key === key && [v.back?.x, v.back?.y, v.back?.z].every(Number.isFinite) ? v.back : null;
  } catch {
    return null;
  }
}

const rectOf = (id) => {
  const f = id && getEl(id);
  return f && f.type === 'frame' ? { x: f.x, y: f.y, w: f.w, h: f.h } : null;
};

function jump(animate = true) {
  clearTimeout(jumpTimer);
  const r = rectOf(mine?.frame);
  if (!r || presenting()) return;
  // Einem laufenden Ziehen nichts unter den Händen wegnehmen
  if (gestureActive()) {
    jumpTimer = setTimeout(jump, 300);
    return;
  }
  if (app.editing) finishEdit();
  app.following = null;
  fitTo(r, { pad: 24, maxZ: 4, animate });
}

function leaveGroup() {
  const back = mine?.back;
  mine = null;
  remember(null);
  clearTimeout(jumpTimer);
  holdView(null);
  app.heldFrame = null;
  return back;
}

function update(first) {
  const b = running();
  if (!b || leading()) {
    if (mine) {
      const back = leaveGroup();
      if (!b) {
        toast(T('Die Gruppenarbeit ist beendet'), 3500);
        if (!presenting()) {
          if (back) animateView(back);
          else fitAll();
        }
      }
    }
    if (!b && leadKey) leadKey = null;
    if (b) leadKey = b.startedAt;
    return render();
  }
  if (mine?.key !== b.startedAt) {
    mine = { key: b.startedAt, frame: null, back: remembered(b.startedAt) || (first ? null : { ...app.view }) };
    remember(mine);
  }
  const hold = !!b.hold && !!b.mine;
  const held = app.heldFrame;
  app.heldFrame = hold ? b.mine : null;
  holdView(hold ? () => (presenting() || (offlineSince && Date.now() - offlineSince > OFFLINE_MS) ? null : rectOf(mine?.frame)) : null);
  if (mine.frame !== b.mine) {
    mine.frame = b.mine;
    if (b.mine) {
      jump(!first);
      toast(T`Gruppenarbeit: Du bist in „${titleOf(b.mine)}“`, 4000);
    }
  } else if (hold && held !== b.mine) applyView(true);
  render();
}

let seen = false;
app.on('session', (what) => {
  if (what === 'all' || what === 'breakout') {
    update(what === 'all' && !seen);
    if (what === 'all') seen = true;
  } else if (what === 'presentation' && mine && !app.session.presentation) setTimeout(() => app.heldFrame && jump(), 0);
});
app.on('moderation', render);
app.on('peers', render);
app.on('status', () => {
  if (app.sync.connected) offlineSince = 0;
  else offlineSince = offlineSince || Date.now();
});

/* ---------------- Leiste ---------------- */

// Wer sich verteilen lässt: alle Anwesenden außer mir und den Moderierenden, jede Person einmal
function people() {
  const fac = app.session.moderation?.active ? app.session.moderation.facilitators || [] : [];
  const out = new Map();
  for (const p of app.peers.values()) {
    const id = String(p.userId);
    if (id !== String(app.user.id) && id !== running()?.byId && p.role !== 'owner' && !(fac.includes(id) && p.role !== 'contributor')) out.set(id, p.name);
  }
  return [...out].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

let shownSig = '';
function render() {
  const b = running();
  banner.classList.toggle('hidden', !b);
  if (!b) {
    shownSig = '';
    return;
  }
  const lead = leading();
  const n = lead ? people().filter((p) => b.assign[p.id]).length : 0;
  const text = lead ? T`${n} zugeteilt, Frames: ${b.frames.length}` : b.mine ? T`Dein Frame: „${titleOf(b.mine)}“` : T('Du bist gerade keinem Frame zugeteilt.');
  // Bei unverändertem Inhalt stehen lassen: Ein ersetzter Knopf verlöre den Klick, der gerade läuft
  const sig = JSON.stringify([text, lead, b.hold, b.mine]);
  if (sig === shownSig) return;
  shownSig = sig;
  banner.replaceChildren(h('b', {}, T('Gruppenarbeit')), h('span', {}, text),
    ...(b.hold ? [h('span', { class: 'muted small' }, lead ? T('Ansicht festgehalten') : T('Deine Ansicht bleibt in diesem Frame.'))] : []),
    ...(lead ? [h('button', { class: 'btn small', onclick: openBreakout }, T('Verteilung …')), h('button', { class: 'btn small', onclick: stop }, T('Beenden'))]
      : b.mine ? [h('button', { class: 'btn small', onclick: () => jump() }, T('Zu meinem Frame'))] : []));
}

async function stop() {
  if (await confirmDialog(T('Gruppenarbeit beenden'), T('Alle kehren zu der Ansicht zurück, die sie davor hatten.'), T('Beenden'))) app.sync.op({ op: 'breakout', action: 'stop' });
}

/* ---------------- Dialog ---------------- */

function usableFrames() {
  const hidden = globalThis.ConcealOps.concealedIds([...app.els.values()]);
  return frames().filter((f) => f.kind !== 'topic' && !f.hidden && !f.priv && !f.concealed && !hidden.has(f.id));
}

const HOLD_HINT = T('Das hält nur die Ansicht fest und schützt nichts: Wer will, kommt weiter an die übrigen Inhalte. Um etwas vor anderen zu verbergen, gibt es verborgene Bereiche an Frames.');

export function openBreakout() {
  const box = h('div', { class: 'form breakout-form' });
  const picked = new Set(usableFrames().slice(0, MAX_FRAMES).map((f) => f.id));
  const byHand = new Map();
  let hand = false, hold = false;
  const frameSelect = (list, value, p, onchange) => h('select', { 'aria-label': T`Frame für ${p.name}`, 'data-key': 'p' + p.id, onchange: (e) => onchange(e.target.value) },
    h('option', { value: '' }, T('– kein Frame –')), list.map((f) => h('option', { value: f.id, selected: f.id === value }, f.title || T('Frame'))));
  const personRows = (list, value, change) => {
    const all = people();
    return all.length ? h('ul', { class: 'config-list' }, all.map((p) => h('li', {}, h('span', { class: 'config-name' }, p.name), frameSelect(list, value(p.id), p, (v) => change(p.id, v)))))
      : h('p', { class: 'muted' }, T('Noch ist niemand da, der sich verteilen lässt. Wer später kommt, wird automatisch zugeteilt.'));
  };
  const setup = () => {
    const list = usableFrames();
    const chosen = list.filter((f) => picked.has(f.id));
    // Von Hand: zu Beginn reihum vorbelegt, damit niemand vergessen wird
    if (hand) people().forEach((p, i) => (byHand.has(p.id) && (byHand.get(p.id) === '' || picked.has(byHand.get(p.id)))) || byHand.set(p.id, chosen[i % chosen.length]?.id || ''));
    const radio = (v, label) => h('label', { class: 'check' }, h('input', { type: 'radio', name: 'breakout-mode', checked: hand === v, 'data-key': 'mode' + v, onchange: () => {
      hand = v;
      draw();
    } }), label);
    return [
      h('p', { class: 'muted' }, T('Verteilt alle Anwesenden auf Frames. Jede Person springt zu ihrem Frame und sieht nur die eigene Zuteilung. Du und die Moderierenden bleiben frei.')),
      list.length ? h('fieldset', {}, h('legend', {}, T('Frames')), h('div', { class: 'breakout-frames' }, list.slice(0, 200).map((f) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: picked.has(f.id), 'data-key': 'f' + f.id, onchange: (e) => {
        if (e.target.checked && picked.size >= MAX_FRAMES) {
          e.target.checked = false;
          return toast(T`Höchstens ${MAX_FRAMES} Frames`);
        }
        if (e.target.checked) picked.add(f.id);
        else picked.delete(f.id);
        draw();
      } }), f.title || T('Frame'))))) : h('p', { class: 'muted' }, T('Lege zuerst Frames an. Verborgene Frames kommen nicht in Frage.')),
      h('fieldset', {}, h('legend', {}, T('Verteilen')), radio(false, T('Zufällig und gleichmäßig')), radio(true, T('Von Hand'))),
      hand ? personRows(chosen, (id) => byHand.get(id), (id, v) => byHand.set(id, v)) : h('p', { class: 'muted small' }, T`Anwesend: ${people().length}`),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: hold, 'data-key': 'hold', onchange: (e) => (hold = e.target.checked) }), T('Ansicht im Frame festhalten')),
      h('p', { class: 'muted small' }, HOLD_HINT),
      h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')),
        h('button', { type: 'button', class: 'btn primary', disabled: !chosen.length, onclick: () => {
          app.sync.op({ op: 'breakout', action: 'start', frames: chosen.map((f) => f.id), hold, ...(hand ? { assign: Object.fromEntries(byHand) } : {}) });
          m.close();
        } }, T('Starten'))),
    ];
  };
  const live = (b) => [
    personRows(b.frames.map(getEl).filter(Boolean), (id) => b.assign[id], (uid, frame) => app.sync.op({ op: 'breakout', action: 'assign', uid, frame })),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: b.hold, 'data-key': 'hold', onchange: (e) => app.sync.op({ op: 'breakout', action: 'hold', hold: e.target.checked }) }), T('Ansicht im Frame festhalten')),
    h('p', { class: 'muted small' }, HOLD_HINT),
    h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => app.sync.op({ op: 'breakout', action: 'shuffle' }) }, T('Neu mischen')),
      h('button', { type: 'button', class: 'btn', onclick: () => {
        m.close();
        stop();
      } }, T('Beenden …')), h('button', { type: 'button', class: 'btn primary', onclick: () => m.close() }, T('Fertig'))),
  ];
  const wasRunning = !!running();
  let sig = '';
  const draw = () => {
    const key = document.activeElement?.dataset?.key;
    box.replaceChildren(...(wasRunning ? live(running()) : setup()));
    sig = signature();
    if (key) box.querySelector(`[data-key="${key}"]`)?.focus();
  };
  const signature = () => JSON.stringify([people(), wasRunning ? running() : null]);
  const watch = () => {
    if (!box.isConnected) return;
    // Hat inzwischen jemand anderes begonnen oder beendet, passt der Dialog nicht mehr
    if (!!running() !== wasRunning || (wasRunning && !leading())) return m.close();
    if (signature() !== sig) draw();
  };
  const onSession = (what) => (what === 'breakout' || what === 'all') && watch();
  const m = modal(T('Gruppenarbeit in Frames'), box, { onClose: () => {
    app.off('peers', watch);
    app.off('session', onSession);
  } });
  app.on('peers', watch);
  app.on('session', onSession);
  draw();
}

app.on('moderateItems', (list) => {
  if (running() ? !leading() : app.viewOnly || toolsReserved()) return;
  list.push({ key: 'breakout', order: 45, label: T('Gruppenarbeit in Frames …'), icon: 'group', active: !!running(), onClick: openBreakout });
});
