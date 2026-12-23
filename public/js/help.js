// Hilfe: erste Schritte, Kurzanleitung und durchsuchbare Tastenkürzel
import { T } from './i18n.js';
import { h, modal } from './util.js';
import { app, saveSettings } from './core.js';
import { brandingReady } from './account.js';

// Bewegen auf der Fläche kommt auch im einmaligen Tipp vor: Beide sagen dasselbe
const firstSteps = () => [
  app.viewOnly ? null : [T('Verbinden'), T('Wähle die Linie (L) und ziehe von einem Element zum anderen. Die Linie bleibt angedockt, wenn du Elemente verschiebst.')],
  app.guest ? null : [T('Teilen'), T('Über „Teilen“ oben rechts lädst du Personen ein oder erstellst einen Link.')],
  [T('Präsentieren'), T('Frames werden zu Folien. „Präsentieren“ oben rechts zeigt sie der Reihe nach, für alle oder nur für dich.')],
  [T('Bewegen auf der Fläche'), T('Das Mausrad zoomt. Mit gedrückter rechter oder mittlerer Maustaste, mit der Leertaste oder dem Werkzeug „Ansicht verschieben“ bewegst du die Ansicht. Ein Klick mit der rechten Taste öffnet das Kontextmenü.')],
].filter(Boolean);

const guide = () => [
  app.contributor ? [T('Deine Notizen'), T('Die Taste N oder ein Doppelklick auf die Fläche legt eine Notiz an. Deine eigenen Notizen kannst du bearbeiten, verschieben und löschen. Andere Inhalte bleiben unverändert.')] : null,
  app.viewOnly ? null : [T('Anlegen'), T('Wähle links ein Werkzeug und klicke auf die Fläche. Ein Doppelklick auf die Fläche legt eine Notiz an.')],
  app.viewOnly ? null : [T('Bearbeiten'), T('Doppelklick oder Enter bearbeitet den Text. Die Leiste am Element ändert Farbe und Format, auch während du tippst.')],
  [T('Zusammenarbeiten'), T('Alle sehen Änderungen und Mauszeiger sofort. Taste C setzt einen Kommentar, die Taste / schreibt eine kurze Nachricht am Mauszeiger.')],
  [T('Chat und Handzeichen'), T('Der Board-Chat in der Kopfzeile bewahrt Nachrichten dauerhaft auf. Mit „Hand heben“ meldest du dich zu Wort, ohne zu unterbrechen.')],
  [T('Finden'), T('Strg+K sucht Befehle und Inhalte, Strg+F sucht Text auf dem Board.')],
].filter(Boolean);

const shortcutGroups = () => [
  [T('Häufig'), [['V', T('Auswählen')], ['N', T('Notiz')], ['T', T('Text')], [T('H / Leertaste'), T('Ansicht verschieben')], [T('Strg+Z / Strg+Y'), T('Rückgängig / Wiederholen')], [T('Strg+C / X / V'), T('Kopieren / Ausschneiden / Einfügen')], [T('Strg+D'), T('Duplizieren')], [T('Strg+B / I / U'), T('Fett / Kursiv / Unterstrichen')], [T('Entf'), T('Löschen')], [T('Strg+K'), T('Befehle suchen')], [T('Strg+F'), T('Suchen')], [T('Strg + Mausrad'), T('Zoomen')]]],
  [T('Werkzeuge'), [['V', T('Auswählen')], ['Q', T('Lasso-Auswahl')], ['Z', T('Bereich vergrößern (Klick: heran, Umschalt oder Alt + Klick: weg)')], [T('Umschalt beim Zeichnen'), T('Gerade Linie mit Stift oder Marker')], [T('H / Leertaste'), T('Ansicht verschieben')], ['N', T('Notiz')], ['T', T('Text')], ['S', T('Form')], ['R / O', T('Rechteck / Ellipse')], ['L', T('Linie')], ['P', T('Stift')], ['E', T('Radierer')], ['F', T('Frame')], ['K', T('Karte')], ['B', T('Tabelle')], ['M', T('Mindmap')], ['D', T('Code')], ['C', T('Kommentar')], ['X', T('Laser')]]],
  [T('Bearbeiten'), [[T('Strg+Z / Strg+Y'), T('Rückgängig / Wiederholen')], [T('Strg+C / X / V'), T('Kopieren / Ausschneiden / Einfügen')], [T('Strg+D'), T('Duplizieren')], [T('Strg+B / I / U'), T('Fett / Kursiv / Unterstrichen (markierte Wörter, sonst das ganze Element)')], [T('Strg+] / [ oder Strg+Bild↑ / Bild↓'), T('Ganz nach vorn / ganz nach hinten')], [T('Strg+Umschalt+↑ / ↓'), T('Ganz nach vorn / ganz nach hinten')], [T('Bild↑ / Bild↓'), T('Eine Ebene nach vorn / nach hinten')], ['?', T('Diese Übersicht')], [T('Strg+Alt+C / V'), T('Format kopieren / einfügen')], [T('Strg+K'), T('Befehle suchen')], ['Alt+1 … 9', T('Gemerkte Ansichten')], [T('Strg+Klick auf ein verlinktes Wort'), T('Link öffnen')], [T('Tab (beim Tippen)'), T('Nächste Notiz oder Form daneben')], [T('Enter mit gewähltem Werkzeug'), T('Element in der Mitte der Ansicht anlegen')], [T('Doppelklick aufs Werkzeug / Umschalt+Taste'), T('Werkzeug bleibt aktiv')], [T('Alt + Ziehen'), T('Kopie ziehen')], [T('Entf'), T('Löschen')], [T('Strg+A'), T('Alles auswählen')], [T('Strg+G'), T('Gruppieren')], [T('Strg+Umschalt+G'), T('Gruppe auflösen')], [T('Strg+L'), T('Sperren')], ['+ / −', T('Während einer Abstimmung: Stimme vergeben oder zurücknehmen')], [T('Pfeiltasten'), T('Verschieben (Umschalt: 10 px)')], [T('Enter / Doppelklick'), T('Text bearbeiten')], [T('Menütaste / Umschalt+F10'), T('Kontextmenü')], [T('Strg+. / Strg+Umschalt+.'), T('Verbindungen des Elements als Liste')], [T('Umschalt beim Ziehen an der Ecke'), T('Schrift mit skalieren')], [T('Esc / Strg+Enter'), T('Bearbeitung beenden')]]],
  [T('Listen im Text'), [[T('- oder * und Leertaste'), T('Aufzählung beginnen')], [T('1. und Leertaste'), T('Nummerierte Liste beginnen')], [T('Enter (in einer Liste)'), T('Nächster Punkt')], [T('Enter im leeren Punkt'), T('Ebene zurück bzw. Liste beenden')], [T('Tab / Umschalt+Tab (in einer Liste)'), T('Ebene tiefer / höher (bis 3 Ebenen)')], [T('Umschalt+Enter'), T('Zeilenumbruch ohne neuen Punkt')]]],
  [T('Tabellen'), [[T('Klick in ausgewählte Tabelle'), T('Zelle wählen')], [T('Umschalt + Klick / Pfeil'), T('Bereich wählen')], [T('Pfeiltasten'), T('Zellauswahl bewegen')], [T('Enter / F2'), T('Zelle bearbeiten')], [T('Tippen'), T('Zelle überschreiben')], [T('Entf'), T('Inhalt leeren')], ['Tab', T('Nächste Zelle (beim Bearbeiten)')], [T('Linie ziehen'), T('Spaltenbreite / Zeilenhöhe')]]],
  [T('Verbinder'), [[T('Linie ziehen'), T('Biegen (Knickpunkt)')], [T('◦ auf der Linie ziehen'), T('Knickpunkt einfügen')], [T('Doppelklick auf ▪'), T('Knickpunkt entfernen')], [T('Beschriftung ziehen'), T('Entlang der Linie verschieben')], [T('Ende an Rand ziehen'), T('Fester Andockpunkt')], [T('Ende in Formmitte'), T('Automatisch andocken')]]],
  [T('Von Element zu Element'), [[T('Strg + Pfeiltaste'), T('Nachbar in dieser Richtung wählen')], [T('Alt+Bild↓ / Bild↑'), T('Nächstes / voriges Element in Leserichtung')], [T('Alt+Enter'), T('Erstes Element im gewählten Frame')], [T('Alt+Umschalt+Enter'), T('Frame um das gewählte Element')], [T('Alt+I'), T('Überblick: was auf dem Board liegt')]]],
  [T('Mindmap'), [['Tab', T('Unterknoten hinzufügen')], [T('Enter (beim Tippen)'), T('Geschwisterknoten')], [T('Umschalt+Enter'), T('Geschwisterknoten')], [T('Strg+.'), T('Ast ein- oder ausklappen')], [T('Knoten auf einen anderen ziehen'), T('Ast dort anhängen (mit Strg nur verschieben)')], [T('− / Zahl am Knoten'), T('Ast ein- bzw. ausklappen (Zahl: verborgene Knoten)')]]],
  [T('Zusammenarbeit'), [['/', T('Cursor-Chat: Nachricht am Mauszeiger')], [T('Esc'), T('Cursor-Chat schließen')]]],
  [T('Verschieben & Größe'), [[T('Umschalt + Ziehen'), T('Nur waagerecht/senkrecht verschieben')], [T('Strg + Ziehen'), T('Ohne Einrasten')], [T('Seitengriff'), T('Nur Breite bzw. Höhe ändern')], [T('Umschalt + Griff'), T('Seitenverhältnis beibehalten')], [T('Alt + Griff'), T('Größe von der Mitte aus')], [T('Dreh-Griff ziehen'), T('Drehen (Umschalt: in 15°-Schritten)')], [T('Strg+D (wiederholt)'), T('Kopie mit zuletzt verwendetem Versatz')], [T('Klick in ausgewählte Gruppe'), T('Einzelnes Element der Gruppe wählen')], [T('Pfeiltasten'), T('Um 1 px (Umschalt: 10 px, mit Raster: eine Rasterweite) verschieben')], [T('Umschalt-/Strg-Klick'), T('Zur Auswahl hinzufügen bzw. entfernen (Ziehen verschiebt)')]]],
  [T('Präsentation'), [[T('→ / Leertaste'), T('Nächste Folie')], [T('← / Rücktaste'), T('Vorherige Folie')], ['Esc', T('Beenden')], [T('Esc (im Publikum)'), T('Selbst umsehen')]]],
  [T('Ansicht'), [[T('Mausrad'), T('Zoomen')], [T('Rechte oder mittlere Maustaste ziehen'), T('Ansicht verschieben')], [T('Umschalt + Mausrad'), T('Waagerecht verschieben')], [T('Strg + / −'), T('Zoomen')], [T('Strg+0'), T('Auf 100 %')], [T('Umschalt+1'), T('Alles anzeigen')], [T('Umschalt+2'), T('Auswahl anzeigen')], [T('Strg+F'), T('Suchen')]]],
];

const steps = (list) => h('dl', { class: 'help-list' }, list.flatMap(([title, text]) => [h('dt', {}, title), h('dd', {}, text)]));

function keysView() {
  const none = h('p', { class: 'muted hidden' }, T('Kein Kürzel gefunden'));
  const groups = shortcutGroups().map(([title, list], i) => {
    const rows = list.map(([k, d]) => ({ text: `${k} ${d}`.toLowerCase(), row: h('tr', {}, h('td', {}, h('kbd', {}, k)), h('td', {}, d)) }));
    return { common: i === 0, rows, box: h('div', {}, h('h4', {}, title), h('table', {}, rows.map((r) => r.row))) };
  });
  const search = h('input', { type: 'search', class: 'help-search', placeholder: T('Kürzel suchen …'), 'aria-label': T('Kürzel suchen') });
  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    let found = 0;
    for (const g of groups) {
      // Beim Suchen stünde alles aus „Häufig“ doppelt da
      let n = 0;
      for (const r of g.rows) {
        const show = !q || (!g.common && r.text.includes(q));
        r.row.classList.toggle('hidden', !show);
        n += show ? 1 : 0;
      }
      g.box.classList.toggle('hidden', !n);
      found += n;
    }
    none.classList.toggle('hidden', found > 0);
  });
  return { node: [singleKeysSwitch(), search, none, h('div', { class: 'shortcuts' }, groups.map((g) => g.box))], focus: () => search.focus() };
}

// Einzeltasten-Kürzel (WCAG 2.1.4): Zustand zeigen und hier umschalten; gilt in diesem Browser, auch für Gäste
function singleKeysSwitch() {
  const note = h('p', { class: 'muted small', id: 'single-keys-note' });
  const box = h('input', { type: 'checkbox', id: 'single-keys', 'aria-describedby': 'single-keys-note' });
  const show = () => {
    const off = !!app.settings.noSingleKeys;
    box.checked = !off;
    note.textContent = off
      ? T('Ausgeschaltet: Kürzel aus einer einzelnen Taste (Buchstaben, Ziffern, Zeichen wie ? und /) wirken nicht. Kürzel mit Strg oder Alt, Pfeile, Enter, Entf, Esc und die Leertaste bleiben.')
      : T('Eingeschaltet: Einzelne Tasten wie V, N oder ? lösen Kürzel aus. Wer per Sprache steuert oder versehentlich Tasten drückt, kann sie hier ausschalten.');
  };
  box.addEventListener('change', () => {
    app.settings.noSingleKeys = !box.checked;
    saveSettings();
    show();
  });
  show();
  return h('div', { class: 'single-keys' }, h('label', { class: 'check' }, box, T('Kürzel mit einzelnen Tasten verwenden')), note);
}

export function openHelp(tab = 'start') {
  const views = {
    start: [T('Erste Schritte'), () => ({ node: [steps(firstSteps())] })],
    guide: [T('Kurzanleitung'), () => ({ node: [steps(guide())] })],
    keys: [T('Tastenkürzel'), keysView],
  };
  const body = h('div', { class: 'help-body' });
  const buttons = Object.entries(views).map(([key, [label]]) => h('button', { type: 'button', class: 'btn small', 'data-help': key, onclick: () => show(key) }, label));
  const show = (key) => {
    const view = views[key][1]();
    for (const b of buttons) {
      b.classList.toggle('primary', b.dataset.help === key);
      b.setAttribute('aria-pressed', String(b.dataset.help === key));
    }
    body.replaceChildren(...view.node);
    return view;
  };
  const first = show(tab);
  const tabs = h('div', { class: 'row wrap help-tabs' }, buttons);
  modal(T('Hilfe'), h('div', { class: 'help' }, tabs, body), { wide: true });
  brandingReady.then(({ help }) => help && tabs.append(h('a', { class: 'btn small', id: 'own-help', href: help.url, target: '_blank', rel: 'noopener noreferrer' }, help.label)));
  first.focus?.();
}
