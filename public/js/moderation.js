// Moderation: Bearbeiten für Teilnehmende sperren, Werkzeuge (Timer, Abstimmung, Schätzrunde, privater Modus,
// „Alle zu mir“) den Moderierenden vorbehalten, Elemente für Teilnehmende sperren. Der Server prüft alles.
import { T } from './i18n.js';
import { h, append, ICONS, toast } from './util.js';
import { app, setTool, finishEdit, setSelection, scheduleRender } from './core.js';
import { menu, rebuildTools } from './ui.js';
import { foldable } from './banners.js';

const banner = h('div', { id: 'moderation-banner', class: 'panel chrome hidden', role: 'status' });
document.body.append(banner);
let wasLocked = false;
let wasActive = null;

const mod = () => (app.session.moderation && app.session.moderation.active ? app.session.moderation : null);
const unseen = () => !!(app.session.incognito?.active || (app.session.voting?.active && app.session.voting.quiet));
const myId = () => String(app.user.id);

export function isFacilitator() {
  const m = mod();
  return app.realRole === 'owner' || !!(m && (m.facilitators || []).includes(myId()));
}

// Darf ich steuern, was startedBy begonnen hat? Wie leads() auf dem Server: Ist niemand mit Steuerrecht mehr da,
// darf jede bearbeitende Person übernehmen, sonst bliebe das Team ausgesperrt.
export function leads(startedBy) {
  if (String(startedBy) === myId() || isFacilitator()) return true;
  // Inkognito-Modus: Wer da ist, weiß der Browser nicht, und der Server lässt dann niemanden übernehmen
  if (app.viewOnly || unseen()) return false;
  const m = mod();
  return ![...app.peers.values()].some((p) => String(p.userId) === String(startedBy) || p.role === 'owner' || (m?.facilitators || []).includes(String(p.userId)));
}

// Sind Werkzeuge wie Timer oder Abstimmung gerade den Moderierenden vorbehalten?
export function toolsReserved() {
  const m = mod();
  return !!(m && m.reserveTools) && !isFacilitator();
}

export function setModeration(patch) {
  app.sync.op({ op: 'moderation', ...patch });
}

function apply() {
  const m = mod();
  app.isFacilitator = isFacilitator();
  const locked = !!(m && m.editLock) && !app.isFacilitator;
  if (locked !== wasLocked) {
    wasLocked = locked;
    // Bearbeitungssperre: wie „nur ansehen“ – Kommentieren, Abstimmen und Schätzen bleiben möglich
    app.viewOnly = locked || app.baseViewOnly;
    app.notesOpen = app.contributor && !locked;
    if (app.sync) {
      app.sync.viewOnly = app.viewOnly;
      app.sync.notes = app.notesOpen;
    }
    const name = document.getElementById('board-name');
    if (name) name.readOnly = app.viewOnly;
    if (locked) {
      finishEdit();
      setTool('select');
      setSelection([]);
    }
    document.body.classList.toggle('edit-locked', locked);
    rebuildTools();
  }
  if (wasActive !== null && !!m !== wasActive) toast(m ? T`${m.by || T('Jemand')} hat die Moderation gestartet` : T('Moderation beendet'), 3500);
  wasActive = !!m;
  banner.classList.toggle('hidden', !m);
  banner.innerHTML = '';
  if (m) {
    const names = (m.facilitators || []).map((id) => (id === myId() ? T('du') : [...app.peers.values()].find((p) => p.userId === id)?.name)).filter(Boolean);
    append(banner,
      h('span', { class: 'pm-icon', html: ICONS.shield }),
      h('span', {}, h('b', {}, T('Moderation')), names.length ? ` · ${names.join(', ')}` : '',
        locked ? h('span', { class: 'mod-chip' }, T('🔒 Bearbeiten gesperrt')) : m.editLock ? h('span', { class: 'mod-chip' }, T('🔒 Teilnehmende können nicht bearbeiten')) : null,
        m.reserveTools ? h('span', { class: 'muted small banner-detail' }, T(' · Timer, Abstimmung & Co. nur für Moderierende')) : null),
      // Alle Moderierenden sind weg: Sonst weiß niemand, wie die Sperre endet
      !names.length && !unseen() ? h('span', { class: 'muted small' }, T` · gestartet von ${m.by || T('Jemand')}, gerade nicht da`) : null,
      !names.length && !unseen() && (app.role === 'editor' || app.role === 'owner') ? h('button', { class: 'btn small', onclick: () => app.sync.op({ op: 'moderation', active: false }) }, T('Moderation beenden')) : null);
    if (m.reserveTools) foldable(banner, 'moderation', !app.isFacilitator);
  }
  scheduleRender(true);
  app.emit('moderation');
}

app.on('session', (kind) => {
  if (kind === 'all' || kind === 'moderation') apply();
});
app.on('peers', () => mod() && apply());
app.on('incognito', () => mod() && apply());

function openMenu(anchor) {
  const m = mod();
  if (!m) {
    if (app.viewOnly) return toast(T('Moderieren kann, wer das Board bearbeiten darf'));
    menu(anchor, [
      { header: T('Moderation') },
      { label: T('Moderation starten'), icon: 'shield', onClick: () => setModeration({ active: true }) },
      { label: T('Starten und Bearbeiten sofort sperren'), icon: 'lock', onClick: () => setModeration({ active: true, editLock: true }) },
    ]);
    return;
  }
  if (!app.isFacilitator) {
    menu(anchor, [{ header: T`Moderation läuft (${m.by || T('jemand')})` }, { label: T('Nur Moderierende können die Einstellungen ändern'), disabled: true }]);
    return;
  }
  menu(anchor, [
    { header: T('Moderation') },
    { label: m.editLock ? T('Bearbeiten wieder freigeben') : T('Bearbeiten für Teilnehmende sperren'), icon: m.editLock ? 'unlock' : 'lock', onClick: () => setModeration({ editLock: !m.editLock }) },
    { label: m.reserveTools ? T('Werkzeuge für alle freigeben') : T('Timer, Abstimmung & Co. nur für Moderierende'), icon: 'timer', onClick: () => setModeration({ reserveTools: !m.reserveTools }) },
    { label: T('Elemente sperren: auswählen, dann Mehr → Für Teilnehmende sperren'), icon: 'shield', disabled: true },
    '-',
    { label: T('Moderation beenden'), icon: 'close', danger: true, onClick: () => setModeration({ active: false }) },
  ]);
}

app.on('moderateItems', (list) => {
  // Moderieren kann nur, wer bearbeiten darf
  if (app.guest || app.baseViewOnly) return;
  list.push({ key: 'moderation', order: 50, label: T('Moderation'), icon: 'shield', active: !!mod(), onClick: openMenu });
});

// Einträge im Menü einer teilnehmenden Person (Avatar)
export function facilitatorItems(p) {
  const m = mod();
  // Kommentierende und Betrachter könnten mit der Rolle nichts anfangen
  if (!m || !app.isFacilitator || !p.userId || p.guest || (p.role && !['owner', 'editor'].includes(p.role))) return [];
  const is = (m.facilitators || []).includes(p.userId);
  return [{ label: is ? T('Aus der Moderation entfernen') : T('Zur Moderation hinzufügen'), icon: 'shield', onClick: () => setModeration(is ? { removeFacilitator: p.userId } : { addFacilitator: p.userId }) }];
}

const REASONS = {
  privateMode: T('Den privaten Modus beendet, wer ihn gestartet hat, der Besitzer oder die Moderation.'),
  layerLock: T('Diese Ebene ist gesperrt. Entsperren lässt sie sich im Panel „Ebenen“.'),
  dropField: T('Auf diesem Board gibt es gesperrte, verborgene oder private Bereiche oder eine laufende Moderation. Kartenfelder löscht dann nur der Besitzer oder die Moderation.'),
  dropFieldReview: T('Auf dem Board läuft eine Prüfung mit Sperre. Bis zur Entscheidung lässt sich dieses Feld nicht löschen.'),
  scaleFew: T('Ein Ergebnis gibt es erst ab 3 Stimmen. Bei weniger wäre leicht zu erraten, wer wie abgestimmt hat.'),
  scaleFresh: T('Gerade kamen noch Stimmen dazu. Zeige das Ergebnis in etwa 10 Sekunden noch einmal.'),
  reviewLock: T('Dieser Inhalt wird gerade geprüft und ist bis zur Entscheidung gesperrt. Kommentieren geht weiter.'),
  ownerOnly: T('Das kann nur der Besitzer des Boards.'),
  tableChanged: T('Andere haben die Tabelle inzwischen stark umgebaut. Deine Änderung daran wurde nicht übernommen.'),
  tooMany: T('Das waren zu viele Änderungen auf einmal. Ein Teil wurde nicht übernommen.'),
  breakout: T('Es läuft schon eine Gruppenarbeit.'),
  breakoutLead: T('Die Gruppenarbeit steuert, wer sie gestartet hat.'),
  concealed: T('Dieser Bereich ist verborgen. Nur der Besitzer oder die Moderation kann hier etwas ändern.'),
  cardField: T('Ein Wert wurde nicht übernommen: Er passt nicht mehr zum Kartenfeld. Alles andere ist gespeichert.'),
  cardFiles: T('Eine Karte fasst höchstens 20 Dateien. Was darüber hinausgeht, wurde nicht angehängt.'),
  cardDate: T('Das Datum wurde nicht übernommen. Möglich sind Tage von 1900 bis 2199.'),
  editLock: T('Die Moderation hat das Bearbeiten gerade gesperrt.'),
  modLock: T('Dieses Element hat die Moderation für Teilnehmende gesperrt.'),
  reserved: T('Das ist während der Moderation den Moderierenden vorbehalten.'),
  retroLead: T('Die Retro steuert, wer sie gestartet hat.'),
  notAnonymous: T('Es läuft schon ein privater Modus mit Namen. Anonym sammeln geht erst, wenn er beendet ist.'),
  noTopics: T('Keine Themen zum Besprechen – bildet Themengruppen oder stimmt ab.'),
  incognito: T('Im Inkognito-Modus geht das nicht: Es würde zeigen, von wem es stammt.'),
  incognitoLate: T('Nach dem Ende des Inkognito-Modus geht das nicht mehr ohne Namen. Die Änderung wurde nicht übernommen.'),
  incognitoBusy: T('Der Inkognito-Modus geht erst, wenn Präsentation, Gruppenarbeit, privater Modus, Retro, Besprechung, Schätzrunde und Umfrage beendet sind.'),
  incognitoMax: T('Mehr als 8 Stunden im Voraus geht nicht. Verlängern kannst du wieder, sobald weniger übrig ist.'),
  incognitoLead: T('Den Inkognito-Modus beendet, wer ihn gestartet hat, der Besitzer oder die Moderation.'),
  handover: T('Übergeben geht nur an eine anwesende Person, die dieses Board bearbeiten und präsentieren darf.'),
  voting: T('Die Abstimmung beendet, wer sie gestartet hat.'),
  presenting: T('Gerade präsentiert schon jemand für alle.'),
  archived: T('Dieses Board ist archiviert und schreibgeschützt.'),
  contributor: T('Als Gast kannst du nur eigene Notizen ändern.'),
  noteLimit: T('Du hast die höchste Zahl an Notizen auf diesem Board erreicht. Lösche eine eigene Notiz, um eine neue anzulegen.'),
  mergeCells: T('Jemand hat diese Zellen gerade geändert. Bitte noch einmal verbinden.'),
  docSpace: T('Die Dokumente auf einem Board dürfen zusammen höchstens 2 Millionen Zeichen lang sein.'),
  syncedLimit: T('Auf einem Board sind höchstens 100 synchronisierte Kopien möglich.'),
  docSource: T('Ein Dokument ließ sich nicht kopieren oder wiederherstellen: Sein Inhalt ist nicht mehr zugänglich.'),
  docSize: T('Dieses Dokument ist zu groß und wurde nicht eingefügt. Möglich sind 80.000 Zeichen und 2.000 einzeln formatierte Stellen.'),
  failed: T('Eine Änderung konnte nicht übernommen werden. Du siehst wieder den gültigen Stand.'),
  tooLarge: T('Nicht übernommen: Ein Text ist zu lang, oder ein Element ist zu groß oder liegt zu weit außen.'),
  noteSize: T('Diese Notiz ist zu groß oder liegt zu weit außerhalb.'),
};
// Derselbe Grund kommt beim Ziehen oder Tippen oft hintereinander. Verschiedene stehen zusammen in der Meldung: Sie hat nur einen Platz.
let told = [];
app.on('blocked', (why) => {
  const now = Date.now(), text = REASONS[why] || T('Die Änderung wurde abgelehnt.');
  told = told.filter((x) => now - x.at < 3000);
  if (told.some((x) => x.text === text)) return;
  told.push({ text, at: now });
  toast(told.map((x) => x.text).join(' '), 1000 + 3000 * told.length);
});
