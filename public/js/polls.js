// Schnellumfragen im Board: Stimmungsbarometer, Fist of Five, ROTI, Team-Health-Check und eigene Fragen,
// dazu Aktivitäten: Wortwolke, Skala, gemeinsame Rangfolge, Quiz und Matrix.
// Stimmen sind anonym – der Server schickt vor dem Auflösen nur die Zahl der Teilnehmenden und die eigene Stimme.
import { T, LOCALE } from './i18n.js';
import { h, append, api, ICONS, toast, modal, confirmDialog, listFits } from './util.js';
import { app, pasteElements, viewCenter } from './core.js';
import { canSteer } from './retro.js';
import { keepFocus } from './keep-focus.js';
import { average, decimal, scaleValues, optionValues, rankOrder, headline, resultElements, MATRIX_STEPS } from './poll-results.js';

const op = (o) => app.sync.op(o);

export const KINDS = {
  mood: { label: T('Stimmungsbarometer'), question: T('Wie geht es dir heute?'), values: [['1', '😫'], ['2', '🙁'], ['3', '😐'], ['4', '🙂'], ['5', '😄']] },
  fist: { label: T('Fist of Five'), question: T('Wie sehr stimmst du zu?'), values: [['0', '✊'], ['1', '☝️'], ['2', '✌️'], ['3', '🤟'], ['4', '🖖'], ['5', '🖐️']] },
  roti: { label: T('ROTI (Return on Time Invested)'), question: T('Wie wertvoll war dieses Meeting für dich?'), values: [['1', T('1 · verschwendet')], ['2', '2'], ['3', T('3 · ausgeglichen')], ['4', '4'], ['5', T('5 · sehr wertvoll')]] },
  health: { label: T('Team-Health-Check'), question: T('Wie steht es um unser Team?') },
  custom: { label: T('Eigene Frage'), question: '' },
  words: { label: T('Wortwolke'), question: T('Was fällt dir dazu ein?') },
  scale: { label: T('Skala'), question: T('Wie zufrieden bist du?') },
  rank: { label: T('Gemeinsame Rangfolge'), question: T('Was ist am wichtigsten?') },
  quiz: { label: T('Quiz'), question: '' },
  matrix: { label: T('2×2-Matrix'), question: T('Wo ordnest du die Einträge ein?') },
};
const MAX_WORD = 30; // wie in lib/retro.js
const valuesOf = (p) => (p.kind === 'custom' || p.kind === 'quiz' ? optionValues(p) : p.kind === 'scale' ? scaleValues(p) : (KINDS[p.kind] || KINDS.mood).values || []);
const HEALTH_DEFAULT = [T('Spaß an der Arbeit'), T('Lernen'), T('Tempo'), T('Klarer Auftrag'), T('Teamwork'), T('Unterstützung'), T('Einfach auszuliefern'), T('Qualität')];
const LIGHTS = [['3', '🟢', T('gut')], ['2', '🟡', T('gemischt')], ['1', '🔴', T('schlecht')]];

app.on('openPollDialog', () => {
  const kind = h('select', {}, Object.entries(KINDS).map(([k, d]) => h('option', { value: k }, d.label)));
  const question = h('input', { type: 'text', maxlength: 200, value: KINDS.mood.question });
  const options = h('textarea', { rows: 4, placeholder: T('Eine Antwort pro Zeile (2–8)') });
  const items = h('textarea', { rows: 8 }, HEALTH_DEFAULT.join('\n'));
  const optLabel = h('span', {});
  const optBox = h('label', { class: 'hidden' }, optLabel, options);
  const correct = h('select', { 'data-key': 'correct' });
  const correctBox = h('label', { class: 'hidden' }, T('Richtige Antwort (erscheint erst mit dem Ergebnis)'), correct);
  const perPerson = h('select', { 'data-key': 'perPerson' }, [1, 2, 3, 4, 5].map((n) => h('option', { value: n, selected: n === 3 }, String(n))));
  const wordBox = h('label', { class: 'hidden' }, T('Begriffe je Person'), perPerson);
  const line = (key, label, value = '') => {
    const input = h('input', { type: 'text', maxlength: 40, value, 'data-key': key });
    return { input, box: h('label', {}, label, input) };
  };
  const from = h('select', {}, ['0', '1'].map((v) => h('option', { value: v, selected: v === '1' }, v)));
  const to = h('select', {}, Array.from({ length: 8 }, (_, i) => h('option', { value: i + 3, selected: i === 2 }, String(i + 3))));
  const low = line('low', T('Beschriftung links (optional)')), high = line('high', T('Beschriftung rechts (optional)'));
  const scaleBox = h('div', { class: 'poll-fields hidden' }, h('label', {}, T('Von'), from), h('label', {}, T('Bis'), to), low.box, high.box);
  const axes = [line('xl', T('Linker Rand'), T('wenig Aufwand')), line('xh', T('Rechter Rand'), T('viel Aufwand')), line('yl', T('Unterer Rand'), T('wenig Nutzen')), line('yh', T('Oberer Rand'), T('viel Nutzen'))];
  const axisBox = h('div', { class: 'poll-fields hidden' }, axes.map((a) => a.box));
  const lines = (t) => t.value.split('\n').map((s) => s.trim()).filter(Boolean);
  const LISTS = { custom: T('Antworten (eine pro Zeile)'), quiz: T('Antworten (eine pro Zeile)'), rank: T('Was in eine Reihenfolge soll (eines pro Zeile, 2–8)'), matrix: T('Was eingeordnet werden soll (eines pro Zeile, 1–8)') };
  const fillCorrect = () => {
    const at = correct.selectedIndex;
    correct.replaceChildren(...lines(options).slice(0, 8).map((o, i) => h('option', { value: i, selected: i === Math.max(0, at) }, o)));
  };
  options.addEventListener('input', fillCorrect);
  const itemBox = h('label', { class: 'hidden' }, T('Themen (eines pro Zeile, je mit 🟢 🟡 🔴 zu bewerten)'), items);
  kind.addEventListener('change', () => {
    question.value = KINDS[kind.value].question;
    optLabel.textContent = LISTS[kind.value] || '';
    options.placeholder = kind.value === 'custom' || kind.value === 'quiz' ? T('Eine Antwort pro Zeile (2–8)') : '';
    for (const [box, kinds] of [[optBox, Object.keys(LISTS)], [correctBox, ['quiz']], [wordBox, ['words']], [scaleBox, ['scale']], [axisBox, ['matrix']]]) box.classList.toggle('hidden', !kinds.includes(kind.value));
    itemBox.classList.toggle('hidden', kind.value !== 'health');
  });
  const form = h('form', { class: 'form', onsubmit: (e) => {
    e.preventDefault();
    const need = kind.value === 'matrix' ? 1 : 2;
    if (LISTS[kind.value] && lines(options).length < need) return toast(need === 1 ? T('Bitte mindestens einen Eintrag angeben') : kind.value === 'rank' ? T('Bitte mindestens zwei Einträge angeben') : T('Bitte mindestens zwei Antworten angeben'));
    if (LISTS[kind.value] && !listFits(lines(options), 8, 80)) return;
    if (kind.value === 'health' && !listFits(lines(items), 12, 80)) return;
    const more = {
      words: () => ({ perPerson: Number(perPerson.value) }),
      scale: () => ({ min: Number(from.value), max: Number(to.value), low: low.input.value.trim(), high: high.input.value.trim() }),
      quiz: () => ({ correct: Number(correct.value) }),
      matrix: () => ({ x: [axes[0].input.value.trim(), axes[1].input.value.trim()], y: [axes[2].input.value.trim(), axes[3].input.value.trim()] }),
    }[kind.value]?.();
    op({ op: 'poll', action: 'start', kind: kind.value, question: question.value.trim(), options: lines(options), items: lines(items), ...more });
    m.close();
  } },
  h('p', { class: 'muted' }, T('Alle antworten anonym. Bis zum Auflösen sieht man nur, wie viele schon abgestimmt haben.')),
  h('label', {}, T('Art'), kind), h('label', {}, T('Frage'), question), optBox, correctBox, wordBox, scaleBox, axisBox, itemBox,
  app.session.poll ? h('p', { class: 'muted small' }, T('Eine laufende Umfrage wird dabei ersetzt.')) : null,
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Umfrage starten'))));
  const m = modal(T('Schnellumfrage'), form);
});

/* ---------------- Anzeige ---------------- */

const panel = h('div', { id: 'poll-panel', class: 'panel hidden', role: 'region', 'aria-label': T('Umfrage') });
document.body.append(panel);
let hiddenFor = null;
let lastPollId = null;
let lastMine = '';
let healthDraft = {};
let draft = null; // noch nicht abgegebene Eingabe einer Aktivität
let chosen = 0; // gewählter Eintrag der Matrix
let mineKept = null; // eigene Antwort über das Auflösen hinaus: Der Server verwirft dann alle Einzelstimmen
let shownKey = '';

function bars(counts, values) {
  const max = Math.max(1, ...values.map(([k]) => counts[k] || 0));
  return h('div', { class: 'poll-bars' }, values.map(([k, label]) => h('div', { class: 'poll-bar-row' },
    h('span', { class: 'poll-bar-label' }, label),
    h('span', { class: 'poll-bar' }, h('span', { style: { width: ((counts[k] || 0) / max) * 100 + '%' } })),
    h('b', {}, String(counts[k] || 0)))));
}

/* ---------------- Aktivitäten: Eingabe ---------------- */

const send = (value) => op({ op: 'pollVote', value });
const withdraw = (p) => (p.mine === null || p.mine === undefined ? null : h('button', { type: 'button', class: 'btn small', 'data-focus': 'back', onclick: () => send(null) }, T('Zurücknehmen')));

function wordForm(p) {
  const inputs = Array.from({ length: p.perPerson }, (_, i) => h('input', { type: 'text', maxlength: MAX_WORD, value: draft[i] || '', 'aria-label': T`Begriff ${i + 1}`, placeholder: T`Begriff ${i + 1}`, 'data-focus': 'w' + i, oninput: (e) => {
    draft[i] = e.target.value;
  } }));
  return h('form', { class: 'poll-words', onsubmit: (e) => {
    e.preventDefault();
    const words = inputs.map((i) => i.value.trim()).filter(Boolean);
    if (words.length || p.mine) send(words.length ? words : null);
  } }, inputs, h('div', { class: 'est-actions' }, h('button', { class: 'btn small primary', 'data-focus': 'send' }, p.mine ? T('Ändern') : T('Absenden')), withdraw(p), p.mine ? h('span', { class: 'muted small' }, T('Abgegeben ✓')) : null));
}

function rankForm(p) {
  const swap = (i, k) => {
    [draft[i], draft[k]] = [draft[k], draft[i]];
    render();
  };
  const same = JSON.stringify(draft) === JSON.stringify(p.mine);
  return h('div', {}, h('ol', { class: 'poll-rank' }, draft.map((o, i) => h('li', {}, h('span', {}, p.options[o]),
    h('button', { type: 'button', class: 'icon-btn small', 'data-focus': 'up' + o, disabled: i === 0, title: T`„${p.options[o]}“ nach oben`, 'aria-label': T`„${p.options[o]}“ nach oben`, onclick: () => swap(i, i - 1) }, '↑'),
    h('button', { type: 'button', class: 'icon-btn small', 'data-focus': 'down' + o, disabled: i === draft.length - 1, title: T`„${p.options[o]}“ nach unten`, 'aria-label': T`„${p.options[o]}“ nach unten`, onclick: () => swap(i, i + 1) }, '↓')))),
  h('div', { class: 'est-actions' }, h('button', { type: 'button', class: 'btn small primary', 'data-focus': 'send', disabled: same, onclick: () => send([...draft]) }, p.mine ? T('Ändern') : T('Reihenfolge abgeben')), withdraw(p),
    same ? h('span', { class: 'muted small' }, T('Abgegeben ✓')) : null));
}

const spot = ([x, y]) => ({ left: 6 + (x / MATRIX_STEPS) * 88 + '%', top: 6 + (1 - y / MATRIX_STEPS) * 88 + '%' });

function matrixPad(p, points, onPick) {
  const pad = h('div', { class: 'poll-pad' + (onPick ? ' open' : '') }, points.map((at, i) => at && h('span', { class: 'poll-dot' + (onPick && i === chosen ? ' active' : ''), style: spot(at), title: p.options[i] }, String(i + 1))));
  if (onPick) pad.addEventListener('click', (e) => {
    const r = pad.getBoundingClientRect();
    const step = (v) => Math.max(0, Math.min(MATRIX_STEPS, Math.round(((v - 0.06) / 0.88) * MATRIX_STEPS)));
    onPick([step((e.clientX - r.left) / r.width), step(1 - (e.clientY - r.top) / r.height)]);
  });
  return h('div', { class: 'poll-matrix' }, h('span', { class: 'top' }, p.y?.[1]), h('span', { class: 'left' }, p.x?.[0]), pad, h('span', { class: 'right' }, p.x?.[1]), h('span', { class: 'bottom' }, p.y?.[0]));
}

// Mit der Maus durch Klick in die Fläche, mit der Tastatur über die beiden Regler
function matrixForm(p) {
  const place = (at) => {
    draft[chosen] = at;
    send([...draft]);
    render();
  };
  const at = draft[chosen] || [MATRIX_STEPS / 2, MATRIX_STEPS / 2];
  const slider = (axis, label) => h('label', { class: 'poll-slider' }, label, h('input', { type: 'range', min: 0, max: MATRIX_STEPS, step: 1, value: at[axis], 'data-focus': 'axis' + axis, onchange: (e) => place(axis ? [at[0], Number(e.target.value)] : [Number(e.target.value), at[1]]) }));
  const [xl, xh] = p.x || [], [yl, yh] = p.y || [];
  return h('div', { class: 'poll-matrix-form' },
    h('div', { class: 'poll-options wide' }, p.options.map((o, i) => h('button', { type: 'button', class: 'poll-option' + (i === chosen ? ' active' : ''), 'aria-pressed': String(i === chosen), 'data-focus': 'item' + i, onclick: () => {
      chosen = i;
      render();
    } }, `${i + 1}  ${o}${draft[i] ? ' ✓' : ''}`))),
    matrixPad(p, draft, place),
    slider(0, `${xl || T('Linker Rand')} – ${xh || T('Rechter Rand')}`), slider(1, `${yl || T('Unterer Rand')} – ${yh || T('Oberer Rand')}`),
    h('div', { class: 'est-actions' }, withdraw(p)));
}

const FORMS = { words: wordForm, rank: rankForm, matrix: matrixForm };
const draftOf = (p) => (p.kind === 'words' ? [...(p.mine || [])] : p.kind === 'rank' ? [...(p.mine || p.options.map((_, i) => i))] : p.kind === 'matrix' ? p.options.map((_, i) => p.mine?.[i] || null) : null);

/* ---------------- Aktivitäten: Ergebnis ---------------- */

function activityResult(p) {
  const r = p.results || {};
  if (p.kind === 'words') {
    const max = Math.max(1, ...(r.words || []).map((w) => w.n));
    return h('div', { class: 'poll-cloud' }, (r.words || []).map(({ w, n }) => h('span', { style: { fontSize: 13 + 17 * Math.sqrt((n - 1) / Math.max(1, max - 1)) + 'px' }, title: n === 1 ? T('1-mal genannt') : T`${n}-mal genannt` }, w)));
  }
  if (p.kind === 'rank') return h('ol', { class: 'poll-rank' }, rankOrder(p).map((o) => h('li', {}, h('span', {}, o.text), h('span', { class: 'muted small' }, T`Ø Platz ${decimal(o.place)}`))));
  return h('div', {}, matrixPad(p, r.points || []), h('ol', { class: 'poll-rank' }, p.options.map((o, i) => h('li', {}, h('span', {}, o), r.points?.[i] ? null : h('span', { class: 'muted small' }, T('nicht eingeordnet'))))));
}

function toBoard(p) {
  const title = p.question || (KINDS[p.kind] || KINDS.mood).question || T('Umfrage');
  // outcome: gehört zu dieser Runde, die nächste Retro übernimmt es nicht
  pasteElements(resultElements(p, { title, values: valuesOf(p), lights: LIGHTS }).map((e) => ({ ...e, outcome: true })), viewCenter());
  toast(T('Ergebnis liegt auf dem Board'));
}

let wasClosed = false;
function render() {
  const p = app.session.poll;
  if (p && p.id !== lastPollId) {
    lastPollId = p.id;
    hiddenFor = null;
    healthDraft = p.mine && typeof p.mine === 'object' ? { ...p.mine } : {};
    draft = null;
    chosen = 0;
    mineKept = null;
    shownKey = '';
    if (!p.closed && !canSteer()) toast(T`${p.by || T('Jemand')} hat eine Umfrage gestartet`);
  }
  // Das Ergebnis sehen alle, auch wer die Frage ausgeblendet hatte
  if (p?.closed && !wasClosed) hiddenFor = null;
  wasClosed = !!p?.closed;
  panel.classList.toggle('hidden', !p || hiddenFor === p.id);
  if (!p) return;
  const steer = canSteer();
  const d = KINDS[p.kind] || KINDS.mood;
  if (!p.closed) mineKept = p.mine;
  const form = p.closed ? null : FORMS[p.kind];
  // Matrix: Jeder Klick geht gleich hinaus. Die Antwort auf den vorigen darf den nächsten nicht verwerfen.
  if (form && (!draft || (JSON.stringify(p.mine) !== lastMine && (p.kind !== 'matrix' || !p.mine)))) draft = draftOf(p);
  lastMine = JSON.stringify(p.mine);
  // Stimmen anderer ändern nur die Zahl: Wer gerade tippt, behält Feld, Cursor und offene Silbenkomposition
  const key = p.closed ? '' : JSON.stringify([p.id, steer, p.mine, p.kind === 'words' ? null : [draft, chosen], p.kind === 'health' ? healthDraft : null]);
  if (key && key === shownKey) {
    panel.querySelector('.poll-count').textContent = T`Abgestimmt: ${p.participants || 0}`;
    const close = panel.querySelector('.poll-close');
    if (close) close.disabled = !p.participants;
    return;
  }
  shownKey = key;
  const within = panel.contains(document.activeElement);
  keepFocus(panel, () => draw(p, form, steer, d));
  // Der bediente Knopf ist jetzt gesperrt (oben angekommen, abgegeben): weiter in der Liste
  if (within && document.activeElement === document.body) panel.querySelector('.poll-rank button:not(:disabled)')?.focus();
}

// Aufgelöst steht das Ergebnis im Verlauf. Vorher wären die Stimmen aller weg.
async function clear() {
  const p = app.session.poll; // der Stand von jetzt: Kommen Stimmen dazu, zeichnet das Panel nur die Zahl neu
  if (!p) return;
  if (!p.closed && p.participants && !(await confirmDialog(T('Umfrage schließen'), T('Die abgegebenen Stimmen gehen verloren, ohne dass jemand das Ergebnis sieht.'), T('Umfrage schließen'), true))) return;
  if (app.session.poll?.id === p.id) op({ op: 'poll', action: 'clear' });
}

app.on('moderateItems', (list) => {
  const p = app.session.poll;
  if (p && hiddenFor === p.id) list.push({ key: 'poll-show', order: 69, label: T('Umfrage wieder anzeigen'), icon: 'vote', onClick: () => {
    hiddenFor = null;
    render();
  } });
});

function draw(p, form, steer, d) {
  panel.innerHTML = '';
  append(panel, h('div', { class: 'disc-head' }, h('span', { class: 'muted small' }, `${d.label}${p.closed ? T(' · Ergebnis') : ''}`), h('span', { class: 'spacer' }),
    h('button', { class: 'icon-btn small', 'data-focus': 'close', title: steer ? T('Umfrage für alle schließen') : T('Ausblenden'), html: ICONS.close, onclick: () => (steer ? clear() : (hiddenFor = p.id, render())) })),
  h('div', { class: 'poll-question' }, p.question || d.question));
  const values = valuesOf(p);
  if (!p.closed) {
    if (p.kind === 'health') {
      panel.append(h('div', { class: 'health-grid' }, (p.items || []).map((it) => h('div', { class: 'health-row' }, h('span', {}, it.label),
        h('span', { class: 'health-lights' }, LIGHTS.map(([v, e, l]) => h('button', { class: 'emoji-btn' + (healthDraft[it.id] === v ? ' active' : ''), 'data-focus': `${it.id}:${v}`, title: l, 'aria-pressed': String(healthDraft[it.id] === v), onclick: () => {
          healthDraft = { ...healthDraft, [it.id]: v };
          op({ op: 'pollVote', value: healthDraft });
          render();
        } }, e)))))));
    } else if (form) {
      panel.append(form(p));
    } else {
      panel.append(h('div', { class: 'poll-options' + (['roti', 'custom', 'quiz'].includes(p.kind) ? ' wide' : '') }, values.map(([v, label]) => h('button', {
        class: 'poll-option' + (p.mine === v ? ' active' : ''), 'data-focus': 'v' + v, 'aria-pressed': String(p.mine === v),
        onclick: () => op({ op: 'pollVote', value: p.mine === v ? null : v }),
      }, label))));
      if (p.kind === 'scale' && (p.low || p.high)) panel.append(h('div', { class: 'poll-ends muted small' }, h('span', {}, p.low), h('span', {}, p.high)));
    }
    panel.append(h('div', { class: 'est-actions' }, h('span', { class: 'muted small poll-count' }, T`Abgestimmt: ${p.participants || 0}`), h('span', { class: 'spacer' }),
      steer ? h('button', { class: 'btn small primary poll-close', 'data-focus': 'result', disabled: !p.participants, onclick: () => op({ op: 'poll', action: 'close' }) }, T('Ergebnis zeigen')) : null));
    return;
  }
  const res = p.results || {};
  if (p.kind === 'health') {
    panel.append(h('div', { class: 'health-grid' }, (p.items || []).map((it) => {
      const c = (res.items && res.items[it.id]) || {};
      const n = (c['1'] || 0) + (c['2'] || 0) + (c['3'] || 0);
      return h('div', { class: 'health-row' }, h('span', {}, it.label), h('span', { class: 'health-result' },
        LIGHTS.map(([v, e]) => h('span', { title: T`${c[v] || 0} von ${n}` }, `${e} ${c[v] || 0}`))));
    })));
  } else if (FORMS[p.kind]) panel.append(activityResult(p));
  else {
    const counts = res.counts || {};
    panel.append(bars(counts, p.kind === 'quiz' ? values.map(([k, l]) => [k, Number(k) === p.correct ? `✓ ${l}` : l]) : values));
    if (p.kind === 'scale' && (p.low || p.high)) panel.append(h('div', { class: 'muted small' }, [p.low && `${p.min} = ${p.low}`, p.high && `${p.max} = ${p.high}`].filter(Boolean).join(' · ')));
    if (p.kind === 'quiz' && mineKept !== null && mineKept !== undefined) panel.append(h('p', { class: 'poll-quiz' }, Number(mineKept) === p.correct ? T('Deine Antwort war richtig.') : T`Deine Antwort: ${p.options[mineKept] ?? '?'}`));
    const avg = p.kind !== 'custom' && p.kind !== 'quiz' ? average(counts) : null;
    if (avg !== null) panel.append(h('p', { class: 'poll-avg' }, `Ø ${decimal(avg)}`));
  }
  panel.append(h('div', { class: 'est-actions' }, h('span', { class: 'muted small' }, T`${p.participants || 0} Teilnehmende · anonym`), h('span', { class: 'spacer' }),
    app.viewOnly ? null : h('button', { class: 'btn small poll-to-board', onclick: () => toBoard(p) }, T('Aufs Board')),
    h('button', { class: 'btn small', onclick: () => app.emit('openPollHistory') }, T('Verlauf'))));
}

app.on('session', (kind) => (kind === 'all' || kind === 'poll' || kind === 'moderation') && render());

/* ---------------- Verlauf (auch über die Retro-Serie) ---------------- */

app.on('openPollHistory', async () => {
  let polls = [];
  try {
    polls = (await api(`/api/boards/${app.boardId}/polls`)).polls;
  } catch (e) {
    return toast(e.message);
  }
  const body = h('div', { class: 'poll-history' });
  if (!polls.length) body.append(h('p', { class: 'muted' }, T('Noch keine abgeschlossenen Umfragen. Ergebnisse werden beim Auflösen gespeichert – bei einer Retro-Serie auch über mehrere Retros hinweg.')));
  for (const [kind, d] of Object.entries(KINDS)) {
    const list = polls.filter((p) => p.kind === kind);
    if (!list.length) continue;
    body.append(h('h4', {}, d.label));
    const rows = h('div', { class: 'trend' });
    for (const p of list) {
      const date = new Date(p.createdAt).toLocaleDateString(LOCALE, { day: '2-digit', month: '2-digit', year: '2-digit' });
      let value = '', pct = 0;
      if (kind === 'health') {
        // Mittelwert über alle Themen (grün = 3, gelb = 2, rot = 1)
        const scores = Object.values((p.results && p.results.items) || {}).map((c) => {
          const n = (c['1'] || 0) + (c['2'] || 0) + (c['3'] || 0);
          return n ? ((c['3'] || 0) * 3 + (c['2'] || 0) * 2 + (c['1'] || 0)) / n : null;
        }).filter((x) => x !== null);
        const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
        pct = avg === null ? 0 : (avg - 1) / 2;
        value = avg === null ? '–' : T`Ø ${decimal(avg)} von 3`;
      } else if (kind === 'custom') {
        const counts = (p.results && p.results.counts) || {};
        const opts = (p.results && p.results.options) || [];
        const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
        value = top ? `${opts[Number(top[0])] || '?'} (${top[1]})` : '–';
        pct = top ? top[1] / p.participants : 0;
      } else if (d.values === undefined) {
        const line = headline(p);
        value = line?.text || '–';
        pct = line?.share || 0;
      } else {
        const avg = average((p.results && p.results.counts) || {});
        const max = 5, min = kind === 'fist' ? 0 : 1;
        value = avg === null ? '–' : `Ø ${decimal(avg)}`;
        pct = avg === null ? 0 : (avg - min) / (max - min);
      }
      rows.append(h('div', { class: 'trend-row' + (p.boardId === app.boardId ? ' current' : '') },
        h('span', { class: 'trend-label' }, `${date} · ${p.boardName}`),
        h('span', { class: 'poll-bar' }, h('span', { style: { width: Math.max(2, Math.min(100, pct * 100)) + '%' } })),
        h('b', {}, value), h('span', { class: 'muted small' }, ` ${p.participants}×`)));
    }
    body.append(rows);
  }
  modal(T('Umfrage-Verlauf'), body, { wide: true });
});
