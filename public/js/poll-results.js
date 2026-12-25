// Ergebnisse von Umfragen und Aktivitäten: Kurzfassung für Verlauf und Zusammenfassung, Elemente fürs Board.
// p: Umfrage in einheitlicher Form (siehe pollView). Alles hier rechnet nur mit aufgelösten Ergebnissen.
import { T, DEC } from './i18n.js';
import { fixed } from './decimal.js';
import { measure } from './util.js';
import { B } from './template-kit.js';

export const MATRIX_STEPS = 10;
const VIOLET = '#7048e8', GREEN = '#2f9e44', INK = '#1a1a1a', MUTED = '#5b6270';

export const decimal = (v) => fixed(v, 1).replace('.', DEC);
export const scaleValues = (p) => Array.from({ length: p.max - p.min + 1 }, (_, i) => String(p.min + i)).map((v) => [v, v]);
export const optionValues = (p) => (p.options || []).map((o, i) => [String(i), o]);

export function average(counts) {
  const n = Object.values(counts || {}).reduce((a, b) => a + b, 0);
  return n ? Object.entries(counts).reduce((s, [k, c]) => s + Number(k) * c, 0) / n : null;
}

// Im Verlauf stehen Antworten, Achsen und Lösung beim Ergebnis, an der laufenden Umfrage daneben
export const pollView = (p) => ({ ...(p.results || {}), ...p, options: p.options || p.results?.options || [], results: p.results || {} });

export const rankOrder = (p) => (p.results.places || []).map((place, i) => ({ i, place, text: p.options[i] || '?' })).sort((a, b) => a.place - b.place || a.i - b.i);

/** Ergebnis einer Aktivität in wenigen Wörtern: { text, share: 0 … 1 } oder null, wenn es keines gibt */
export function headline(raw) {
  const p = pollView(raw), r = p.results;
  if (p.kind === 'scale') {
    const avg = average(r.counts);
    return avg === null ? null : { text: T`Ø ${decimal(avg)} von ${p.max}`, share: (avg - p.min) / (p.max - p.min) };
  }
  if (p.kind === 'quiz') {
    const share = p.participants ? (r.counts?.[p.correct] || 0) / p.participants : 0;
    return { text: T`${Math.round(share * 100)} % richtig`, share };
  }
  if (p.kind === 'words') {
    const top = r.words || [];
    return top.length ? { text: top.slice(0, 3).map(({ w, n }) => `${w} (${n})`).join(', '), share: Math.min(1, top[0].n / Math.max(1, p.participants)) } : null;
  }
  if (p.kind === 'rank') {
    const [top] = rankOrder(p);
    return top ? { text: `1. ${top.text}`, share: 1 - (top.place - 1) / Math.max(1, p.options.length - 1) } : null;
  }
  if (p.kind === 'matrix') {
    const n = (r.points || []).filter(Boolean).length;
    return n ? { text: n === 1 ? T('1 Eintrag eingeordnet') : T`${n} Einträge eingeordnet`, share: n / p.options.length } : null;
  }
  return null;
}

/* ---------------- Elemente fürs Board ---------------- */

const W = 720, PAD = 40;

function barRows(b, y, rows, max) {
  const labelW = 270, barX = PAD + labelW + 14, room = W - barX - PAD - 90;
  for (const { label, value, shown, color = VIOLET, bold = false } of rows) {
    const t = b.text(PAD, y, labelW, label, 16, { bold });
    const h = Math.max(30, t.h);
    b.shape(barX, y + (h - 22) / 2, Math.max(4, (room * value) / Math.max(max, 1e-9)), 22, { shape: 'roundrect', fill: color, stroke: 'none', strokeWidth: 0 });
    b.text(W - PAD - 80, y + (h - 28) / 2, 80, shown, 16, { bold: true, align: 'right' });
    y += h + 10;
  }
  return y;
}

// Begriffe zeilenweise und mittig, häufige größer
function cloud(b, y, words) {
  const max = Math.max(1, ...words.map((w) => w.n)), gap = 18, room = W - PAD * 2;
  const colors = [VIOLET, '#1098ad', GREEN, '#e64980', '#d9480f', '#364fc7'];
  let row = [], used = 0;
  const flush = () => {
    if (!row.length) return;
    const h = Math.max(...row.map((r) => r.size)) * 1.25 + 8;
    let x = PAD + (room - (used - gap)) / 2;
    for (const r of row) {
      b.text(x, y + (h - (r.size * 1.25 + 8)) * 0.6, r.w, r.text, r.size, { color: r.color, bold: r.size > 24, align: 'center' });
      x += r.w + gap;
    }
    y += h + 6;
    row = [];
    used = 0;
  };
  words.forEach(({ w: text, n }, i) => {
    let size = max === 1 ? 24 : Math.round(16 + 32 * Math.sqrt((n - 1) / (max - 1)));
    while (size > 12 && measure(text, size, size > 24) + 14 > room) size--;
    const w = Math.min(room, Math.ceil(measure(text, size, size > 24)) + 14);
    if (used + w > room) flush();
    row.push({ text, size, w, color: colors[i % colors.length] });
    used += w + gap;
  });
  flush();
  return y;
}

function matrix(b, y, p) {
  const S = 460, x0 = (W - S) / 2, points = p.results.points || [];
  const [xl, xh] = p.x || [], [yl, yh] = p.y || [];
  b.text(x0, y, S, yh || '', 15, { align: 'center', color: MUTED });
  y += 30;
  b.shape(x0, y, S, S, { fill: '#f8f9fa', stroke: '#adb5bd', strokeWidth: 2 });
  b.line(x0 + S / 2, y, x0 + S / 2, y + S, { stroke: '#adb5bd' });
  b.line(x0, y + S / 2, x0 + S, y + S / 2, { stroke: '#adb5bd' });
  if (xl) b.text(8, y + S / 2 - 14, x0 - 16, xl, 15, { align: 'right', color: MUTED });
  if (xh) b.text(x0 + S + 8, y + S / 2 - 14, W - x0 - S - 16, xh, 15, { color: MUTED });
  const inner = S - 48;
  points.forEach((at, i) => at && b.shape(x0 + 24 + (at[0] / MATRIX_STEPS) * inner - 15, y + 24 + (1 - at[1] / MATRIX_STEPS) * inner - 15, 30, 30, { shape: 'ellipse', fill: VIOLET, textColor: '#ffffff', stroke: '#ffffff', text: String(i + 1), fontSize: 14, bold: true }));
  y += S + 6;
  b.text(x0, y, S, yl || '', 15, { align: 'center', color: MUTED });
  y += 36;
  p.options.forEach((o, i) => {
    y += b.text(PAD, y, W - PAD * 2, `${i + 1}  ${o}${points[i] ? '' : ` – ${T('nicht eingeordnet')}`}`, 16).h + 2;
  });
  return y;
}

/**
 * Ergebnis als gewöhnliche Elemente in einem Frame.
 * title: Frage; values: [[Wert, Beschriftung]] für Balken; lights: Ampelstufen des Team-Health-Checks
 */
export function resultElements(raw, { title, values = [], lights = [] }) {
  const p = pollView(raw), r = p.results;
  const b = new B();
  const f = b.frame(0, 0, W, 100, title);
  let y = 28;
  y += b.text(PAD, y, W - PAD * 2, title, 26, { bold: true }).h + 4;
  const n = p.participants || 0;
  y += b.text(PAD, y, W - PAD * 2, n === 1 ? T('1 Antwort · anonym') : T`${n} Antworten · anonym`, 14, { color: MUTED }).h + 16;
  if (p.kind === 'health') {
    const rows = (p.items || []).map((it) => [it.label, ...lights.map(([v]) => String(r.items?.[it.id]?.[v] || 0))]);
    const h = (rows.length + 1) * 38;
    b.table(PAD, y, W - PAD * 2, h, [[T('Thema'), ...lights.map(([, e]) => e)], ...rows], { colW: [0.64, 0.12, 0.12, 0.12] });
    y += h;
  } else if (p.kind === 'words') y = cloud(b, y, r.words || []);
  else if (p.kind === 'rank') {
    const m = p.options.length;
    y = barRows(b, y, rankOrder(p).map((o, i) => ({ label: `${i + 1}. ${o.text}`, value: m + 1 - o.place, shown: T`Ø Platz ${decimal(o.place)}` })), m);
  } else if (p.kind === 'matrix') y = matrix(b, y, p);
  else {
    const counts = r.counts || {};
    y = barRows(b, y, values.map(([k, label]) => {
      const right = p.kind === 'quiz' && Number(k) === p.correct;
      return { label: right ? `✓ ${label}` : label, bold: right, color: right ? GREEN : VIOLET, value: counts[k] || 0, shown: String(counts[k] || 0) };
    }), Math.max(1, ...Object.values(counts)));
    const avg = p.kind === 'custom' || p.kind === 'quiz' ? null : average(counts);
    if (avg !== null) y += b.text(PAD, y + 4, W - PAD * 2, `Ø ${decimal(avg)}`, 24, { bold: true, align: 'center' }).h;
  }
  f.h = Math.ceil(y + 28);
  return b.els;
}

// Beginn der Retro. Lief sie ohne Ablauf oder vor 4.55.8, zählt ihre letzte Umfrage, sonst heute.
export const retroDate = (retro, polls) => retro?.startedAt || polls.at(-1)?.createdAt || Date.now();
