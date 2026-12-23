// Layout-Bausteine: kleine, fertig gruppierte Anordnungen zum Einfügen und Überschreiben. Gebaut aus gewöhnlichen Elementen, der Server kennt sie nicht.
import { T } from './i18n.js';
import { h, modal, toast, uid } from './util.js';
import { app } from './core.js';
import { renderSvgDocument } from './render.js';
import { B, C, LIGHT } from './template-kit.js';
import { placeElements } from './ui.js';

const LINE = '#c8c8c8', SOFT = '#6b6b6b';
const flat = (fill, o = {}) => ({ shape: 'roundrect', fill, stroke: 'none', strokeWidth: 0, ...o });

const BLOCKS = [
  [T('Überschrift mit Text'), T('Titel, Unterzeile und Absatz'), (b) => {
    b.text(0, 0, 720, T('Überschrift'), 40, { bold: true, level: 2 });
    b.text(0, 66, 720, T('Eine Unterzeile, die neugierig macht'), 20, { color: SOFT });
    b.text(0, 112, 720, T('Hier steht der eigentliche Text. Zwei bis drei Sätze reichen meist, damit ihn jemand im Vorbeigehen liest.'), 16);
  }],
  [T('Drei Schritte'), T('Ablauf mit Pfeilen'), (b) => {
    const boxes = [C.blue, C.green, C.orange].map((c, i) => {
      const s = b.shape(i * 300, 0, 220, 110, flat(c, { text: T`Schritt ${i + 1}`, fontSize: 22, bold: true }));
      b.text(i * 300, 122, 220, T('Kurze Beschreibung'), 14, { color: SOFT, align: 'center' });
      return s;
    });
    b.conn(boxes[0], boxes[1], { fromSide: 'right', toSide: 'left' });
    b.conn(boxes[1], boxes[2], { fromSide: 'right', toSide: 'left' });
  }],
  [T('Zeitstrahl'), T('Vier Zeitpunkte auf einer Linie'), (b) => {
    b.line(0, 60, 960, 60, { strokeWidth: 3, arrowEnd: true });
    [C.blue, C.teal, C.green, C.orange].forEach((c, i) => {
      const x = 60 + i * 230;
      b.shape(x + 60, 46, 28, 28, { shape: 'ellipse', fill: c, strokeWidth: 2 });
      b.text(x - 26, 0, 200, T`Zeitpunkt ${i + 1}`, 18, { bold: true, align: 'center' });
      b.text(x - 26, 88, 200, T('Was passiert?'), 14, { color: SOFT, align: 'center' });
    });
  }],
  [T('Gegenüberstellung'), T('Zwei Spalten, dafür und dagegen'), (b) => {
    [[T('Dafür'), C.green, LIGHT.green], [T('Dagegen'), C.red, LIGHT.red]].forEach(([title, c, light], i) => {
      const x = i * 340;
      b.shape(x, 0, 320, 320, flat(light));
      b.shape(x, 0, 320, 60, flat(c, { text: title, fontSize: 20, bold: true }));
      b.text(x + 20, 80, 280, `• ${T('Erster Punkt')}\n• ${T('Zweiter Punkt')}\n• ${T('Dritter Punkt')}`, 16);
    });
  }],
  [T('Vier Felder'), T('Quadrate mit Titel und Text'), (b) => {
    [LIGHT.blue, LIGHT.green, LIGHT.yellow, LIGHT.pink].forEach((c, i) => {
      const x = (i % 2) * 300, y = Math.floor(i / 2) * 220;
      b.shape(x, y, 280, 200, flat(c));
      b.text(x + 16, y + 14, 248, T`Feld ${i + 1}`, 20, { bold: true });
      b.text(x + 16, y + 52, 248, T('Kurze Beschreibung'), 14, { color: SOFT });
    });
  }],
  [T('Kennzahlen'), T('Drei große Zahlen'), (b) => {
    [['42 %', C.blue], ['1.280', C.green], ['3,5', C.violet]].forEach(([n, c], i) => {
      const x = i * 260;
      b.shape(x, 0, 240, 160, { shape: 'roundrect', stroke: LINE, strokeWidth: 1 });
      b.shape(x, 0, 240, 10, flat(c, { shape: 'rect' }));
      b.text(x + 10, 34, 220, n, 48, { bold: true, align: 'center' });
      b.text(x + 10, 110, 220, T('Was die Zahl bedeutet'), 14, { color: SOFT, align: 'center' });
    });
  }],
  [T('Organigramm'), T('Leitung und drei Bereiche'), (b) => {
    const top = b.shape(270, 0, 220, 80, flat(C.blue, { text: T('Leitung'), fontSize: 20, bold: true }));
    for (let i = 0; i < 3; i++) {
      const s = b.shape(i * 270, 180, 220, 80, { shape: 'roundrect', text: T`Bereich ${i + 1}`, fontSize: 18, stroke: LINE });
      b.conn(top, s, { fromSide: 'bottom', toSide: 'top', routing: 'elbow', arrowEnd: false });
    }
  }],
  [T('Kreislauf'), T('Vier Phasen im Kreis'), (b) => {
    const at = [[200, 0], [400, 170], [200, 340], [0, 170]], colors = [C.blue, C.green, C.orange, C.pink];
    const nodes = at.map(([x, y], i) => b.shape(x, y, 160, 110, { shape: 'ellipse', fill: colors[i], stroke: 'none', strokeWidth: 0, text: T`Phase ${i + 1}`, fontSize: 18, bold: true }));
    const sides = [['right', 'top'], ['bottom', 'right'], ['left', 'bottom'], ['top', 'left']];
    nodes.forEach((n, i) => b.conn(n, nodes[(i + 1) % 4], { fromSide: sides[i][0], toSide: sides[i][1] }));
  }],
  [T('Zitat'), T('Aussage mit Quelle'), (b) => {
    b.shape(0, 0, 8, 150, flat(C.violet, { shape: 'rect' }));
    b.text(30, 4, 600, T('„Hier steht ein Satz, der hängen bleiben soll.“'), 28, { italic: true });
    b.text(30, 112, 600, T('Name, Quelle'), 16, { color: SOFT });
  }],
];

/** Elemente eines Bausteins, alle in einer Gruppe */
export function buildBlock(i) {
  const b = new B(), groupId = uid();
  BLOCKS[i][2](b);
  return b.els.map((el) => ({ ...el, groupId }));
}
export const blockCount = BLOCKS.length;

app.on('openLayoutBlocks', () => {
  if (app.viewOnly) return;
  const add = (i) => {
    m.close();
    if (placeElements(buildBlock(i), { select: true })) toast(T('Baustein eingefügt. Er ist gruppiert: Doppelklick ändert einen Text darin.'), 4000);
  };
  const m = modal(T('Layout-Baustein einfügen'), h('div', { class: 'tpl-grid layout-blocks' }, BLOCKS.map(([name, text], i) => h('button', { type: 'button', class: 'tpl-card', 'data-block': i, onclick: () => add(i) },
    h('span', { class: 'tpl-prev', 'aria-hidden': 'true', html: renderSvgDocument(buildBlock(i), { padding: 24, background: '#ffffff' }).svg }),
    h('span', { class: 'tpl-info' }, h('span', { class: 'tpl-name' }, name), h('span', { class: 'tpl-desc' }, text))))), { wide: true });
});
