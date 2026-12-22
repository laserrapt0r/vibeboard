// Formatiertes Einfügen beim Schreiben. Maßgeblich ist immer der reine Text der Zwischenablage; aus dem HTML kommen nur die Stellen,
// die fett, kursiv, unterstrichen, durchgestrichen oder verlinkt sind. Farben und Größen fremder Programme bleiben draußen: Auf farbigen
// Notizen wären sie oft unlesbar. Das HTML wird nur gelesen (DOMParser führt nichts aus und lädt nichts) und nie in die Seite gesetzt.
const TextRuns = globalThis.TextRuns;

export const RUNS_MIME = 'application/x-vibeboard-runs';
const MAX_HTML = 2 * 1024 * 1024;
const SKIP = new Set(['SCRIPT', 'STYLE', 'HEAD', 'TITLE', 'TEMPLATE', 'NOSCRIPT']);
const TAGS = { B: 'b', STRONG: 'b', I: 'i', EM: 'i', U: 'u', INS: 'u', S: 'x', STRIKE: 'x', DEL: 'x' };

function look(node, parent) {
  const a = { ...parent };
  const key = TAGS[node.tagName];
  if (key) a[key] = true;
  const st = node.style;
  if (st?.fontWeight) {
    const w = st.fontWeight;
    if (w === 'bold' || w === 'bolder' || Number(w) >= 600) a.b = true;
    else delete a.b; // Manche Programme hüllen alles in <b style="font-weight:normal">
  }
  if (st?.fontStyle) {
    if (/italic|oblique/.test(st.fontStyle)) a.i = true;
    else delete a.i;
  }
  const line = `${st?.textDecoration || ''} ${st?.textDecorationLine || ''}`;
  if (line.includes('underline')) a.u = true;
  if (line.includes('line-through')) a.x = true;
  if (node.tagName === 'A') {
    const href = (node.getAttribute('href') || '').trim();
    if (TextRuns.validValue('l', href)) {
      a.l = href;
      delete a.u; // Links sind ohnehin unterstrichen
    }
  }
  return a;
}

const common = (a, b) => (a === b ? a : Object.fromEntries(Object.entries(a).filter(([k, v]) => b[k] === v)));
const sameLook = (a, b) => a === b || (Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]));

/** Bereiche für den Text plain aus dem HTML derselben Zwischenablage; leer, wenn beide nicht zusammenpassen. */
export function runsFromHtml(html, plain) {
  if (!html || html.length > MAX_HTML) return [];
  const chars = [];
  const looks = [];
  const walk = (node, attrs) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) {
        for (const ch of n.data.replace(/\s+/g, '').split('')) {
          chars.push(ch);
          looks.push(attrs);
        }
      } else if (n.nodeType === 1 && !SKIP.has(n.tagName)) walk(n, look(n, attrs));
    }
  };
  walk(new DOMParser().parseFromString(html, 'text/html').body, {});
  if (chars.join('') !== plain.replace(/\s+/g, '')) return [];
  // Leerraum zählt je Programm anders: Zugeordnet wird über die sichtbaren Zeichen. Dazwischen gilt, was beide Nachbarn gemeinsam haben,
  // sonst risse eine Unterstreichung oder ein Link an jedem Leerzeichen ab.
  const list = [];
  const add = (s, e, attrs) => {
    if (e <= s || !Object.keys(attrs).length) return;
    const last = list[list.length - 1];
    if (last && last.e === s && sameLook(last.attrs, attrs)) last.e = e;
    else list.push({ s, e, attrs });
  };
  let n = 0;
  let end = 0;
  for (let p = 0; p < plain.length; p++) {
    if (/\s/.test(plain[p])) continue;
    const attrs = looks[n];
    if (n && p > end) add(end, p, common(looks[n - 1], attrs));
    add(p, p + 1, attrs);
    end = p + 1;
    n++;
  }
  return TextRuns.clean(list.map(({ s, e, attrs }) => ({ s, e, ...attrs })), plain.length);
}

/** Formatierung aus der Zwischenablage: die eigene vollständig, die anderer Programme aus dem HTML */
export function runsFromClipboard(data, plain) {
  try {
    const own = JSON.parse(data.getData(RUNS_MIME) || 'null');
    // plain kommt ohne geschützte Leerzeichen an, die Stellen bleiben dieselben
    if (own && String(own.text).replace(/\u00a0/g, ' ') === plain) return TextRuns.clean(own.runs, plain.length);
  } catch {
    // Fremder Inhalt unter diesem Namen: wie gewöhnlicher Text
  }
  return runsFromHtml(data.getData('text/html'), plain);
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Ausschnitt für die Zwischenablage: eigene Bereiche und HTML für andere Programme */
export function clipboardFormat(text, runs, from, to) {
  const parts = TextRuns.slices(runs, from, to);
  const own = TextRuns.clean(parts.map((r) => ({ ...r, s: r.s - from, e: r.e - from })), to - from);
  if (!own.length) return null;
  const html = parts.map((r) => {
    let s = esc(text.slice(r.s, r.e)).replace(/\n/g, '<br>');
    const css = [r.c && `color:${r.c}`, r.h && `background-color:${r.h}`].filter(Boolean).join(';');
    if (css) s = `<span style="${css}">${s}</span>`;
    for (const [k, tag] of [['x', 's'], ['u', 'u'], ['i', 'i'], ['b', 'b']]) if (r[k]) s = `<${tag}>${s}</${tag}>`;
    return r.l ? `<a href="${esc(r.l)}">${s}</a>` : s;
  }).join('');
  return { own: JSON.stringify({ text: text.slice(from, to), runs: own }), html };
}
