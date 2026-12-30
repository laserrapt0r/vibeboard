# vibeboard

[English](README.md) · **Deutsch** · [Español](README.es.md) · [Français](README.fr.md)

Ein selbst gehostetes, kollaboratives Online-Whiteboard. Mehrere Personen arbeiten gleichzeitig auf einer
unendlichen Leinwand: mit Notizen, Formen, Verbindungen, Mindmaps, Kommentaren, Abstimmungen und über 75
Vorlagen für Workshops, Retrospektiven, Strategiearbeit, Softwareentwicklung, Projektmanagement und
IT-Service-Management. Für Entwicklungsteams gibt es Code-Blöcke, Diagramme aus Text (Mermaid- oder PlantUML-Schreibweise),
Schätzrunden und einen Kartenimport aus Jira- oder Excel-Exporten. Für die Arbeit im Team gibt es Benachrichtigungen
bei @Erwähnungen, einen Aktivitätsverlauf, Moderationsrechte, Teams und Ordner, befristete Gastlinks und
aufgezeichnete Rundgänge. Dazu gibt es Benutzerkonten mit E-Mail-Bestätigung und optionaler Zwei-Faktor-Anmeldung,
Rechte pro Board und eine Administrationsoberfläche. Die Daten liegen in PostgreSQL.

- Läuft komplett auf dem eigenen Server: keine CDNs, kein Tracking, keine Pflicht-Abhängigkeit von externen Diensten.
- Hochgeladene Dateien werden mit ClamAV auf Schadsoftware geprüft.
- Automatische Upgrades mit Sicherung: Neue Versionen aktualisieren die Datenbank beim Start selbst.
- Alle Funktionen sind als Anforderungen dokumentiert: [docs/anforderungen](docs/anforderungen/README.md).
- Frontend in reinem JavaScript und SVG, ohne Build-Schritt.
- Backend in Node.js mit wenigen Abhängigkeiten (`pg`, `nodemailer`, `uqr`, `pdfjs-dist`, `ldapts`, `@node-saml/node-saml`, optional `kerberos`).
- Oberfläche auf Englisch, Deutsch, Spanisch und Französisch – die Sprache folgt dem Browser, Standard ist Englisch.

![Zusammenarbeit in Echtzeit: Mauszeiger mit Namen, Auswahl einer anderen Person und Cursor-Chat](docs/screenshots/zusammenarbeit.png)

---

## Screenshots

| | |
|---|---|
| ![Board-Übersicht mit „Meine Aufgaben“](docs/screenshots/uebersicht.png) | ![Sprint-Planung mit Aufgaben-Panel und Schätzrunde](docs/screenshots/sprint-schaetzrunde.png) |
| **Übersicht:** eigene und geteilte Boards, „Meine Aufgaben“ über alle Boards | **Sprint-Planung:** Karten mit Priorität und Story Points, Aufgaben-Panel, Schätzrunde mit verdeckten Karten |
| ![Architekturdiagramm mit gebogenem Verbinder und Knickpunkten](docs/screenshots/architektur-verbinder.png) | ![Dialog „Diagramm aus Text“ mit Live-Vorschau](docs/screenshots/diagramm-aus-text.png) |
| **Verbinder:** frei andocken, biegen, Knickpunkte, Linienenden | **Diagramm aus Text:** Mermaid- und PlantUML-Schreibweise wird zu bearbeitbaren Formen |
| ![API-Design mit Tabelle und Code-Block](docs/screenshots/api-design-code.png) | ![Vorlage Incident-Postmortem](docs/screenshots/incident-postmortem.png) |
| **Softwareentwicklung:** Tabellen und Code-Blöcke mit Syntaxhervorhebung | **IT-Service-Management:** z. B. Incident-Postmortem |
| ![Vorlagen-Galerie, Kategorie IT-Service-Management](docs/screenshots/vorlagen.png) | ![Administration mit Systemmetriken](docs/screenshots/administration.png) |
| **Über 75 Vorlagen** in 12 Kategorien | **Administration:** Übersicht mit CPU, Arbeitsspeicher, Speicherplatz und mehr |

Alle Inhalte in den Screenshots sind Beispieldaten.

---

## Inhalt

- [Screenshots](#screenshots)
- [Funktionen](#funktionen)
- [Vorlagen](#vorlagen)
- [Installation](#installation)
- [Konfiguration](#konfiguration)
- [Konten und Anmeldung](#konten-und-anmeldung)
- [Rechte auf Boards](#rechte-auf-boards)
- [Administration](#administration)
- [Barrierefreiheit](#barrierefreiheit)
- [Sprachen](#sprachen)
- [Virenschutz für Uploads](#virenschutz-für-uploads)
- [Versionen und Upgrades](#versionen-und-upgrades)
- [Protokollierung](#protokollierung)
- [Sicherheit](#sicherheit)
- [Datenhaltung und Datenschutz](#datenhaltung-und-datenschutz)
- [Architektur](#architektur)
- [Lizenz](#lizenz)

---

## Funktionen

### Leinwand und Navigation
- Unendliche Leinwand mit Zoom von 1 % bis 800 %
- Verschieben mit rechter oder mittlerer Maustaste, Leertaste, Hand-Werkzeug oder Trackpad; das Mausrad zoomt; Pinch-Zoom auf Touch-Geräten
- Minimap, „Alles anzeigen“, feste Zoomstufen
- Punktraster, Einrasten am Raster, intelligente Hilfslinien beim Verschieben
- Helles, dunkles oder automatisches Erscheinungsbild (folgt dem System), gespeichert im Profil; die Ansicht wird pro Board gemerkt
- **Startansicht:** Bearbeitende legen fest, wo das Board beim ersten Öffnen beginnt – beim aktuellen Ausschnitt oder bei einem Frame.
- **Ebenen:** Inhalte in benannte Ebenen sortieren, für alle ordnen und sperren. Ausblenden gilt nur für die eigene Ansicht und ist kein Zugriffsschutz; dafür gibt es verborgene Bereiche.

### Inhalte
| Element | Möglichkeiten |
|---------|---------------|
| **Notizen** | 16 Farben, automatische Schriftgröße, optional mit Name der Autorin bzw. des Autors |
| **Text** | Schriftart (Standard, Serifen, Schreibmaschine), Schriftgröße, Farbe, fett, kursiv, Ausrichtung, Hintergrund; Fett, Kursiv, Unterstrichen, Durchgestrichen, Farbe und Textmarker auch für einzelne Wörter; Links an einzelnen Wörtern, formatiertes Einfügen |
| **Formen** | 169 Formen in zwölf Paketen: Grundformen, Flussdiagramm nach ISO 5807, BPMN (Ereignisse je Art, Aufgaben, Gateways, Pool, Lane), UML (Klasse, Schnittstelle, Objekt, Lebenslinie, Fragment u. a.), ERD, Data Flow, Value Stream, Architektur, Netzwerk & Rechenzentrum (Router, Switch, Firewall, Load Balancer, Access Point, Internet, Server, Serverschrank, Speichersystem, PC, Smartphone), Software & IT, Container-Plattform (Pod, Deployment, Service, Ingress, Node, ConfigMap, Secret, Volume), Wireframe (Fenster, Telefon, Knopf, Eingabefeld, Reiter, Tabelle u. a.) – alles eigene Zeichnungen, mit Füllung, Rahmen, Strichart und Text |
| **Verbindungen** | gerade, gewinkelt oder als Kurve; docken an jeder Stelle des Umrisses an (oder automatisch); Linie ziehen biegt sie, Knickpunkte einfügen, verschieben und entfernen; verschiebbare Beschriftung; 9 Linienenden (Pfeil, Raute, Kreis, Krähenfuß u. a.), Strichart |
| **Quick Connect** | Punkte an einem ausgewählten Element anklicken oder ziehen, um verbundene Elemente zu erzeugen |
| **Freihand** | Stift, Marker (mit Umschalt gerade), Radierer (wahlweise ganze Striche oder nur Berührtes) |
| **Frames** | Bereiche bzw. Folien mit Formaten (16:9, 4:3, A4, Quadrat, Smartphone); der Inhalt wandert beim Verschieben mit |
| **Karten** | Aufgaben mit Beschreibung, Zuständigkeit, Fälligkeitsdatum, Status, Priorität, Story Points, Ticketnummer, Labels, Farbe und angehängten Dateien |
| **Code-Blöcke** | Quelltext mit Syntaxhervorhebung für 13 Sprachen, Zeilennummern, hellem oder dunklem Schema, Kopieren-Knopf |
| **Diagramm aus Text** | Fluss-, Sequenz-, Zustands- und Klassendiagramme sowie Datenmodelle (ER) in Mermaid-Schreibweise oder Sequenz-, Klassen-, Aktivitäts-, Zustands-, Komponenten- und Use-Case-Diagramme in einem Teil der PlantUML-Schreibweise eingeben, mit Live-Vorschau; übersprungene Zeilen werden genannt; es entstehen normale, bearbeitbare Formen und Verbindungen |
| **Tabellen** | Zellen und Bereiche auswählen; Zellen kopieren und einfügen, auch mit Tabellenprogrammen; je Zelle fett, kursiv, unterstrichen, durchgestrichen, Ausrichtung, Schriftgröße, Text- und Zellenfarbe; Zeilen/Spalten an beliebiger Stelle einfügen und löschen; Spaltenbreiten und Zeilenhöhen ziehen; Tastaturbedienung wie in einer Tabellenkalkulation; Spalten als Zahl, Währung, Prozent, Fortschrittsbalken, Datum, Auswahl oder Person, mit Summen und hervorgehobenen Zellen; Zeilen für alle nach bis zu drei Spalten ordnen; in der Tabellenansicht nur für sich filtern, gruppieren und ordnen, auch mit der Rolle „Ansehen“ |
| **Mindmaps** | Knoten auswählen, dann **Tab** für einen Unterknoten und **Umschalt+Enter** für einen Geschwisterknoten; beim Tippen genügt **Enter** |
| **Bilder** | per Upload, Drag & Drop oder aus der Zwischenablage; große Bilder werden automatisch verkleinert |
| **Sticker** | Emojis als frei platzierbare Elemente, dazu farbige Punkte, die an Elementen haften und sich auszählen lassen |
| **Wendekarten** | Notizen mit Vorder- und Rückseite; umgedreht wird für alle |
| **Links** | URL an Elemente hängen oder auf ein anderes Element bzw. einen Frame desselben Boards verweisen (ein Klick springt hin, „Zurück“ führt wieder her) |
| **Kommentare** | Threads an beliebiger Stelle oder am Element (sie folgen ihm), @Erwähnungen mit Vorschlagsliste und Benachrichtigung, „Erledigt“-Status, als Aufgabe zuweisen (mit Fälligkeit), Kommentarübersicht mit Filter „Mir zugewiesen“, Bilder anhängen, einzelnen oder allen Threads folgen, Emoji-Reaktionen, Labels mit Filter, Entscheidungen kennzeichnen und Threads einklappen, Threads anheften, Sprachnachrichten (standardmäßig aus), @Alle |

Mehrzeiligen Text in das Board einfügen erzeugt automatisch eine Notiz pro Zeile.

### Bearbeiten
- Mehrfachauswahl per Auswahlrahmen oder Umschalt-Klick
- **Größe ändern:**
  - Seitengriffe ändern nur Breite oder Höhe, auch bei flachen Elementen wie Gantt-Balken.
  - Umschalt behält das Seitenverhältnis, Alt ändert von der Mitte aus.
  - Die Größe wird beim Ziehen angezeigt.
- **Einrasten:**
  - an Kanten, Mitten und Tabellenlinien anderer Elemente
  - an gleicher Breite/Höhe und an gleichen Abständen (mit Abstandsmarken)
  - am Raster (10–50 px wählbar)
  - Umschalt verschiebt nur waagerecht oder senkrecht.
- **Exakte Werte:** X, Y, Breite und Höhe eingeben, auch für mehrere Elemente gleichzeitig.
- **Mehrfachauswahl:**
  - Ausrichten (links, mittig, rechts, oben, unten), gleichmäßig verteilen, lückenlos oder mit festem Abstand
    aneinanderreihen, als Raster anordnen.
  - Gleiche Breite, Höhe oder Größe; Größe kopieren und übernehmen; am Raster ausrichten.
- **Intelligentes Duplizieren:** Strg+D wiederholt den zuletzt verwendeten Versatz.
- Notizen nach Farbe, Schlagwort oder Autor gruppieren
- **Linienbrücken:** Auf Wunsch überspringen sich kreuzende Verbindungen mit einem kleinen Bogen.
- **Notizen ohne Farbe unterscheiden:** Auf Wunsch trägt jede Notiz ein Zeichen für ihre Farbe.
- **Panel „Alle Formen“:** Formen nach Name oder Synonym suchen, auch mit Tippfehler, über die Suche direkt zu einer Kategorie springen, Formen aufs Board ziehen und unter „Formen verwalten“ die eigenen Pakete wählen. Die Administration legt fest, welche Pakete verfügbar sind.
- **Allgemeine Symbole:** Rund 4.800 Liniensymbole aus [Tabler Icons](https://tabler.io/icons) (MIT) als Paket im Panel, gegliedert etwa in Pfeile und Navigation, Kommunikation, Personen, Dateien und Wetter. Die Suche findet Formen und Symbole zusammen, auf Deutsch und Englisch, häufige Motive auch auf Spanisch und Französisch. Symbole haben Linienfarbe, Linienstärke und Beschriftung, Linien docken an ihnen an. Die Daten kommen erst bei Bedarf, normale Boards starten dadurch nicht langsamer.
- **Symbole für IT und Technik:** Kubernetes (der offizielle Symbolsatz, Apache-2.0), Affinity (über 550 Netzwerksymbole von ecceman, gemeinfrei, in neun Stilen), Red Hat (550 IT-Symbole, CC BY 4.0), Cisco (289 Netzwerksymbole, unverändert frei nutzbar), rund 1.700 IT-Symbole aus IBM Carbon (Apache-2.0) für KI und maschinelles Lernen, Cloud, Daten, Sicherheit, Entwicklung, Geräte, Dateien, Finanzen und Bedienelemente, dazu selbst gezeichnete Schaltzeichen nach IEC 60617 und Symbole der Verfahrenstechnik nach ISO 10628 (Pumpen, Behälter, Wärmeübertrager, Armaturen, PLT-Stellen). Elektro- und Verfahrenssymbole behalten ihre gezeichnete Größe, Verbinder docken an ihren Anschlüssen an.
- **Eigene Formenpakete:** Die Administration importiert Visio-Schablonen (`.vssx`, `.vss`), SVG-Dateien oder ein ZIP-Archiv, zum Beispiel die offiziellen Symbol-Downloads von AWS, Azure oder Google Cloud. vibeboard erkennt deren Aufbau, übernimmt Gruppen und Namen, bereinigt jede Datei auf dem Server und stellt das Paket allen bereit. Eine Vorschau zeigt vor dem Speichern jedes Symbol zum Auswählen und Anpassen und erkennt Dopplungen. vibeboard liefert diese Herstellersymbole nicht mit; für ihre Nutzung gelten die Bedingungen des Herstellers.
- Schnell arbeiten: Tab beim Tippen legt die nächste Notiz oder Form daneben an, ein Doppelklick hält ein Werkzeug aktiv, und das Formen-Menü zeigt die zuletzt verwendeten Formen. In Vorlagen lassen sich Beschriftungen direkt ändern, Hintergründe bleiben gesperrt; Retro- und Brainstorming-Vorlagen bieten den passenden Ablauf oder Timer an. Eine Karte in eine Kanban-Spalte zu ziehen setzt ihren Status, und ein Frame lässt sich samt Inhalt löschen.
- Befehlspalette (Strg+K) für Befehle, Einstellungen, Frames, Vorlagen, Board-Inhalte und andere Boards nach Namen oder Inhalt; Format übertragen (Menü „Mehr“ der Kontextleiste, Strg+Alt+C/V).
- Formeln in Tabellen: `=SUMME(B2:B5)`, `=B2*C2` und mehr; ein Klick auf eine Zelle fügt den Bezug ein, Σ rechnet die Zellauswahl zusammen.
- **Am Bildschirmrand anheften:** Gewählte Elemente bleiben beim Bewegen als Miniatur sichtbar, ein Klick springt zum Original. Nur für dich, in diesem Browser
- **Gliederung:** Frames in Frames erscheinen im Panel „Frames“ als Unterabschnitte, mit Suche, Filter und Mehrfachauswahl
- Orientierung: Ein leeres Board schlägt den Einstieg vor, das Frames-Panel zeigt Überschriften und gemerkte Ansichten (Alt+1–9), der Filter kennt auch den Status von Karten. Große Boards zeichnen nur, was nah an der Ansicht liegt.
- Gruppieren, Sperren, Ebenen (Vorder- und Hintergrund), Duplizieren (auch per Alt-Ziehen); ein zweiter Klick in eine
  Gruppe wählt ein einzelnes Element zum Bearbeiten
- Kopieren und Einfügen, auch zwischen Boards
- Rückgängig und Wiederholen, Kontextmenü, Suche (Strg+F)
- Umfangreiche Tastenkürzel (durchsuchbare Übersicht mit `?`, Häufiges zuerst)
- **Hilfe-Knopf** unten links mit ersten Schritten, Kurzanleitung und Tastenkürzeln; auch über die Befehlssuche
- **Formatieren beim Tippen:** Strg+B, Strg+I und Strg+U gelten für das ganze Element oder die Zelle, die Kontextleiste bleibt bedienbar, ohne den Editor zu schließen
- **Aufgeräumte Kopfzeile:** Boardmenü neben dem Namen (Exportieren, Importieren, Verlauf, Aktivität, Elementliste, Als Vorlage speichern, Duplizieren, Verschieben, Löschen), „Moderieren“, beschriftete Knöpfe „Teilen“ und „Präsentieren“; was keinen Platz hat, steht unter „Mehr“
- **Knappe Kontextleiste:** Farbe, Text, Link, Kommentar, Sperren, Mehr, Löschen; das Menü „Mehr“ und der Rechtsklick sind gleich gegliedert
- **Werkzeugleiste nach Häufigkeit** mit eigenen Tooltips (Name und Kürzel, auch per Tastatur); Taste B für Tabelle, D für Code; Farbfelder nennen Farbnamen
- **Drehen:** Notizen, Formen, Texte, Bilder, Sticker und Stiftstriche lassen sich frei drehen – per Dreh-Griff (Umschalt: 15°-Schritte), Kontextmenü (90°, zurücksetzen) oder Winkeleingabe. Verbinder docken am gedrehten Umriss an; PNG, SVG, PDF und PowerPoint behalten die Drehung, PowerPoint- und draw.io-Import lesen sie ein.
- **Mindmaps anordnen:** „Mindmap anordnen“ am Knoten räumt die ganze Mindmap auf: nach beiden Seiten, nach rechts oder nach unten; auf Wunsch bleibt sie bei jeder Änderung von selbst geordnet.
- **Mit der Tastatur von Element zu Element:** Strg+Pfeiltaste wählt den Nachbarn, Alt+Bild↓/Bild↑ folgt der Leserichtung, Alt+Enter geht in einen Frame hinein, Alt+Umschalt+Enter wieder hinaus, Alt+I fasst das Board zusammen. Das geht auch beim bloßen Ansehen.
- **Einklappbare Mindmaps:** Äste lassen sich per Knopf am Knoten, Strg+. oder Kontextmenü einklappen; eine Zahl zeigt die verborgenen Knoten. Eingeklappte Äste fehlen in Exporten, die Suche klappt sie bei Treffern auf. Ein Knoten, der auf einen anderen gezogen wird, hängt samt Ast dort.
- **Suchen und Ersetzen:** Die Board-Suche (Strg+F) beachtet auf Wunsch Groß-/Kleinschreibung und ganze Wörter, filtert nach Elementart und ersetzt einzeln oder alle Treffer in einem Rückgängig-Schritt. Geändert wird nur, was man bearbeiten darf; Formelzellen bleiben unberührt, gleichzeitiges Tippen anderer bleibt erhalten.
- **Listen im Text:** „- “, „* “ und „1. “ beginnen Aufzählungen bzw. nummerierte Listen in Notizen, Texten und Formen; Enter setzt fort, Tab/Umschalt+Tab ändert die Ebene (bis 3), Folgezeilen haben einen hängenden Einzug, auch im Export.
- **Barrierefreiheit prüfen:** Das Boardmenü findet schwer lesbare Farben, Bilder und Dateien ohne Bildbeschreibung und Frames ohne eindeutigen Titel und behebt Kontraste mit einem Klick.
- **Barrierefreiheit:** Kürzel mit einzelnen Tasten lassen sich abschalten (WCAG 2.1.4); Bilder und Dateien haben eine Bildbeschreibung für Bildschirmleser, Elementliste, Suche und SVG-/PowerPoint-Export.
- **Ebenen schrittweise:** Bild↑ und Bild↓ setzen die Auswahl eine Ebene nach vorn oder hinten, bezogen auf die Elemente, die sie berührt.
- **Deckkraft:** Notizen, Formen, Texte, Bilder, Sticker und Stiftstriche durchscheinend machen (10–100 %), auch in Bild- und PowerPoint-Exporten.
- **Eigene Farben:** Bis zu 30 Farben im Browser merken und Farben vom Bildschirm aufnehmen (Pipette, Browser auf Chromium-Basis).

### Zusammenarbeit in Echtzeit
- Änderungen erscheinen sofort bei allen Teilnehmenden
- **Live-Cursor mit Namen:**
  - Die Auswahl der anderen ist farbig markiert und mit Namen beschriftet; wer gerade tippt, wird mit
    „✎ Name schreibt …“ angezeigt. Verschieben, Größe ändern und ein offener Kartendialog erscheinen genauso; gesperrt wird nichts.
  - Personen außerhalb der eigenen Ansicht erscheinen als Pfeil am Bildschirmrand; ein Klick springt hin.
  - Abwesende (anderer Tab) werden ausgegraut; die Ansichten aller stehen als Rahmen in der Minimap.
  - Fremde Mauszeiger lassen sich in den Einstellungen ausblenden.
- **Gemeinsam tippen:** Mehrere Personen schreiben gleichzeitig in derselben Notiz, Form, Beschriftung oder Tabellenzelle, ohne dass ein Zeichen verloren geht. Alle sehen, wo die anderen gerade schreiben.
- **Cursor-Chat:** Mit `/` eine kurze Nachricht direkt am eigenen Mauszeiger zeigen, ohne einen Kommentar anzulegen
- Teilnehmerliste mit „Folgen“ (der Ansicht einer Person folgen), „Alle zu mir holen“ und „Alle folgen mir“
- **Privater Modus:** Alle sammeln zunächst verdeckt – neue Inhalte sieht nur, wer sie erstellt hat, bis gemeinsam
  aufgedeckt wird. Der Server gibt die Inhalte vorher an niemanden sonst heraus. Eigene Beiträge lassen sich auch einzeln aufdecken, während der Modus weiterläuft.
- Fliegende Reaktionen (Emojis) und Laserpointer
- Automatisches Wiederverbinden; ungesendete Änderungen gehen nicht verloren
- **Speicherstatus** in der Kopfzeile: „Gespeichert“ erst, wenn alle eigenen Änderungen in der Datenbank angekommen
  sind; sonst „Wird gespeichert …“, „Offline – n ausstehend“ oder „Speichern verzögert“. Solange Änderungen offline
  feststecken, fragt der Browser vor dem Schließen der Seite nach.
- **Ladeanzeige:** Beim Öffnen eines Boards erscheint nach kurzer Zeit eine Ladeanzeige, nach einigen Sekunden mit
  Hinweis auf einen möglichen Proxy. Die Startseite zeigt Platzhalter, längere Anfragen einen Fortschrittsbalken.
- **Keine Konflikte beim gemeinsamen Bearbeiten:** Ändern mehrere Personen im selben Moment dasselbe Element, haben danach alle denselben Stand. Änderungen an verschiedenen Eigenschaften (etwa Farbe und Text) bleiben beide erhalten; bei derselben Eigenschaft gewinnt, was zuletzt beim Server ankommt.
- **Funktioniert auch in restriktiven Netzen:** Es werden keine WebSockets benötigt. Die Echtzeit-Übertragung läuft über
  Server-Sent Events (normales HTTP). Werden auch diese blockiert oder von einem Proxy gepuffert, wechselt vibeboard
  nach spätestens vier Sekunden auf Long-Polling und merkt sich das im Browser sieben Tage lang – das nächste Board
  öffnet dann ohne Wartezeit. Mit `?transport=sse` bzw. `?transport=poll` lässt sich das Verfahren erzwingen.

  *Warum kann es hinter einem Forward-Proxy dauern?* Server-Sent Events sind eine HTTP-Antwort, die nie endet. Manche
  Proxys (und Virenscanner in Proxys) halten Antworten zurück, bis sie vollständig oder ein Puffer voll ist – beim
  Board kommt dann zunächst gar nichts an. vibeboard schickt deshalb am Anfang 2 KB Füllzeichen (genügt für viele
  Proxys) und erkennt einen hängenden Stream an einer fehlenden Startnachricht.

### Arbeiten im Team
- **Benachrichtigungen:** Glocke auf der Startseite und im Board für @Erwähnungen, Antworten und zugewiesene
  Kommentare – live und, wenn gewünscht, per E-Mail (höchstens eine je Board alle zehn Minuten, im Profil abschaltbar).
- **Erwähnungen auf dem Board:** @Name in einer Notiz, einem Text oder einer Form benachrichtigt die Person.
- **Folgen über Boards hinweg:** Das Folgen geht auf dem nächsten Board weiter, wenn man es schon kennt und öffnen darf; einzelne Personen lassen sich zu sich holen.
- **Profilbild und Kurzbeschreibung** für Konten, die ein Board teilen.
- **Aktivitätsverlauf:** wer hat wann was erstellt, geändert, gelöscht oder kommentiert – zusammengefasst, mit Sprung zum
  Element. Beim Öffnen zeigt ein Hinweis die Änderungen anderer seit dem letzten Besuch und markiert sie auf der Leinwand.
- **Rolle „Kommentieren“** zwischen Ansehen und Bearbeiten – für Fachbereiche, Kunden oder Reviews.
- **Teams und Ordner:** Boards für ein ganzes Team freigeben (bearbeiten, kommentieren oder ansehen), persönliche
  Ordner und Ordner im Team. Neue Mitglieder werden per E-Mail-Adresse **eingeladen** und müssen die Einladung
  annehmen (Startseite oder Glocke); Team-Verwaltende sehen offene Einladungen und können sie zurückziehen.
- **Arbeitsbereiche:** Zusammengehörige Boards auf einer Übersichtsseite mit Beschreibung und frei geordneten
  Abschnitten. Personen und Teams bekommen dort eine Rolle (ansehen, kommentieren, bearbeiten, verwalten), die für alle
  enthaltenen Boards gilt. Vor dem Hineinlegen steht da, wer Zugriff bekommt.
- **Einladung ohne Konto:** Boards und Teams lassen sich auch mit Adressen teilen, die noch nicht registriert sind.
  Nach einer Rückfrage geht eine Einladungsmail hinaus; nach der Registrierung über den Link ist das Board geteilt
  bzw. die Person im Team.
- **Gastlinks:** Personen ohne Konto sehen oder kommentieren ein einzelnes Board – befristet, jederzeit sperrbar,
  standardmäßig abgeschaltet. Mit der optionalen Stufe „Beiträge“ legen Gäste auch eigene Notizen an und ändern nur diese.
- **Rundgänge aufzeichnen:** Ansicht, Mauszeiger und Laserpointer, auf Wunsch mit Ton und eigenem Kamerabild (Kamera standardmäßig aus, die Administration schaltet sie frei); Anfang und Ende lassen sich danach kürzen; andere spielen den Rundgang ab
  und können dabei selbst navigieren.
- **Reaktionen:** Emojis direkt an Notizen, Karten & Co. – mit Anzahl und Namen, auch für Betrachter (Rechtsklick).
- **Schlagwörter und Filter:** Notizen, Karten und Formen verschlagworten; der Filter blendet alles andere ab
  (nach Schlagwort, Farbe, Person, Reaktionen, Maßnahmen) – nur in der eigenen Ansicht.
- **Dateianhänge:** PDF, Word, Excel, PowerPoint, OpenDocument, Text, CSV und JSON auf das Board legen; PDFs mit
  Vorschau der ersten Seite und Betrachter (pdf.js), alles mit Virenscan und als Download. Eine Liste zeigt alle Dateien
  des Boards mit Größe, Herkunft und Fundstellen und löscht sie auf Wunsch.
- **Dateien an Karten:** Dokumente, Bilder, Ton und Video direkt an eine Karte hängen (höchstens 20) und dort öffnen, auch als Betrachter oder Gast. Aus Bildern entfernt der Server Aufnahmeort und Gerät.
- **Ton und Video:** MP4, WebM, MOV, MP3, M4A, OGG und WAV auf das Board legen und dort abspielen. Nichts startet von selbst und nichts wird umgewandelt: Was läuft, hängt vom Browser ab. Die Rechte gelten für jeden Teil einer Datei neu.
- **Über Webadresse einfügen:** Der Server lädt ein öffentliches Bild oder Dokument und legt es auf das Board. Standardmäßig aus.
- **Boards in andere Seiten einbetten:** Ein Board oder einen einzelnen Frame im Intranet zeigen, nur zum Ansehen und ohne Konto, befristbar und jederzeit widerrufbar. Standardmäßig aus; die Administration nennt die erlaubten Seiten.
- **Konferenz zum Board:** Die Adresse einer Videokonferenz hinterlegen oder einen Raum mit zufälligem Namen auf dem eigenen Server erzeugen (zum Beispiel Jitsi). Sie öffnet sich in einem neuen Tab, ohne fremde Skripte und ohne Namen weiterzugeben. Standardmäßig aus.
- **Boards auf Displays:** Auf dem Bildschirm im Besprechungsraum `/display` öffnen und den angezeigten Code am Board eingeben. Der Bildschirm braucht kein Konto, kann nur dieses eine Board ansehen und zeigt nur, was auch ein eingebettetes Board zeigen würde. Auf höchstens 24 Stunden befristet, jederzeit trennbar. Standardmäßig aus.
- **Bildsuche (standardmäßig aus):** Suche bei Pixabay direkt vom Board aus. Der Server stellt die Anfragen mit deinem eigenen API-Schlüssel, auf dem Board landet eine geprüfte Kopie.
- **Dateien aus Nextcloud und WebDAV (standardmäßig aus):** Eigenes Konto verbinden, Ordner ansehen und eine Datei als geprüfte Kopie auf das Board legen. Die Server trägt die Administration ein; deine Zugangsdaten liegen verschlüsselt, deine Dateien siehst nur du. Nur lesend. Mit einem Nachbau getestet, nicht mit echten Servern.
- **KI-Funktionen (standardmäßig aus):** Ausgewählte Inhalte zusammenfassen, Notizen nach Thema oder Stimmung gruppieren, Texte übersetzen und aus einer Beschreibung ein Diagramm oder eine Mindmap erzeugen. Die Administration trägt einen eigenen Dienst ein: eine OpenAI-kompatible Schnittstelle, auch für selbst betriebene Modelle, oder die Anthropic Messages API. Bevor etwas hinausgeht, zeigt ein Dialog die Texte und das Ziel; Ergebnisse sind eine Vorschau, bis du sie einfügst. Privates und Verborgenes wird nie gesendet. Mit einem Nachbau getestet, nicht mit echten Diensten. Siehe [AI features](docs/integrations.md#ai-features) (englisch).
- **Eigene Formen:** SVG-Zeichnungen für sich oder das Team hochladen und aus dem Formen-Panel ablegen. Jede Datei wird bereinigt, das Board erhält eine Kopie.
- **Überschriften:** Texte als Überschrift 1 bis 5 kennzeichnen. Gliederung, Bildschirmleser, SVG, PowerPoint und PDF-Lesezeichen nutzen das.
- **Zellrahmen:** Farbe und Strichart je Zelle, Zeile, Spalte oder für die ganze Tabelle.
- **Voreinstellungen der Werkzeuge:** Einstellungen von Stift, Marker, Notiz, Form und Text unter einem Namen merken und eine Standardschriftgröße wählen.
- **Farbschemata für Frames:** Acht Schemata färben einen Frame mit seinen Notizen, Formen, Texten und Linien, mit Vorschau und einem Rückgängig-Schritt. Gesperrtes bleibt, wie es ist.
- **Layout-Bausteine:** fertig gruppierte Anordnungen wie Zeitstrahl, Gegenüberstellung oder Kennzahlen.
- **Verbindungen als Liste:** Strg+. zeigt, wohin die Linien eines Elements führen, und springt dorthin, auch für Bildschirmleser.
- **Linkvorschau und eingebettete Inhalte:** Eingefügte Webadressen werden zu Karten mit Titel, Beschreibung und Bild; Inhalte von Hosts, die die Administration erlaubt, etwa Videos, öffnen sich nach einem Klick direkt auf dem Board. Beides ist standardmäßig aus.
- **Chat-Anbindung (Webhooks):** Benachrichtigungen in den eigenen Chat (Microsoft Teams, Slack, Matrix oder JSON),
  Team-Kanäle für neue Team-Boards und Retro-Zusammenfassungen. Standardmäßig abgeschaltet, mit Schutz vor Aufrufen
  ins interne Netz.
- **Board-Chat:** Dauerhafte Nachrichten je Board im Seitenpanel, mit Antworten, Reaktionen, @Erwähnungen und Zähler für Ungelesenes. Schreiben kann, wer kommentieren darf, auch Gäste; in der Administration abschaltbar.
- **Öffentliche API:** Skripte und andere Programme lesen und ändern Boards und Elemente über `/api/v1` mit persönlichen Zugriffstokens. Standardmäßig aus; Anleitung: [docs/api.md](docs/api.md), Beschreibung: [docs/openapi.yaml](docs/openapi.yaml).
- **Suche in Board-Inhalten:** Das Suchfeld der Übersicht findet auch Notizen, Texte, Karten, Tabellen und Kommentare in allen zugänglichen Boards und springt zur Stelle.
- **Board-Änderungen abonnieren:** Auf Wunsch meldet die Glocke Änderungen anderer an einem Board, während man nicht da ist – gebündelt und mit wählbarer E-Mail-Häufigkeit.
- **Gelöschtes wiederherstellen:** Einzelne gelöschte Elemente lassen sich aus dem Aktivitätsverlauf an ihre alte Stelle zurückholen, solange die Frist des Papierkorbs läuft.
- **Favoriten und Board-Schlagwörter:** Boards für sich mit einem Stern markieren und in einer eigenen Ansicht finden; Boards mit bis zu 8 Schlagwörtern versehen und die Übersicht danach filtern.
- **Beschreibung, Symbol und Status:** Boards zeigen, worum es geht und ob sie Entwurf, in Prüfung, freigegeben, fertig oder veraltet sind; die Übersicht lässt sich danach filtern. Auch Frames können einen Status tragen.
- **QR-Code für Links:** Der Teilen-Dialog zeigt Board-, Gast- und Vorlagenlink als QR-Code, erzeugt im Browser.
- **Vertraulichkeitsstufen:** Die Administration legt Stufen fest, die Boards kennzeichnen und auf Wunsch Link-Freigaben, Gäste, Kopieren und KI-Funktionen unterbinden, auch bei bestehenden Freigaben. Kopien erben die Stufe.
- **Aufbewahrungspflicht:** Die Administration stellt einzelne Boards oder Personen unter Aufbewahrung. Solange sie gilt, wird dort nichts endgültig gelöscht, und ein Board lässt sich für eine Prüfung mit Prüfsummen exportieren. Auch der Stand zu Beginn ist gesichert, spätere Zwischenstände nur in Versionen.
- **Externe Teammitglieder:** Externe arbeiten auf den Boards eines Teams mit, sehen andere Externe aber weder in Listen noch in Vorschlägen und laden niemanden auf Teamboards ein. Wer gleichzeitig auf einem Board ist, bleibt sichtbar.
- **Neuigkeiten je Board:** Eine Zeitleiste mit neuen Mitgliedern, Prüfungen und eigenen Statusmeldungen, zum Abonnieren und als PDF zum Drucken.
- **Aktivitätsfeed:** Die Startseite zeigt auf Wunsch neue Boards, Statusmeldungen und laufende Sitzungen auf gemeinsamen Boards, ohne Uhrzeiten und Auswertung einzelner Personen. Standardmäßig aus.
- **Vorlagenlink:** Wer ein Konto und den Link hat, erhält nach einer Bestätigung eine eigene Kopie des Boards, ohne Zugriff auf das Original. Befristet, widerrufbar, standardmäßig aus.
- **Vorlagen für ganze Bereiche:** Einen Ordner mit bis zu 30 Boards als eine Vorlage speichern und alle auf einmal neu anlegen. Links zwischen den Boards führen dann zu den neuen.
- **Vorlagenpakete:** Eigene Vorlagen als Datei ausgeben und in einer anderen Installation einlesen. Dateien werden wie Uploads geprüft, ein Dienst ist nicht beteiligt.
- **Warnung vor fremden Links:** Auf Wunsch steht vor dem Öffnen einer fremden Seite das echte Ziel; die Administration kann das erzwingen. Standardmäßig aus.
- **Boards archivieren:** Archivierte Boards sind für alle schreibgeschützt und verschwinden aus den normalen Ansichten; sie bleiben lesbar, exportierbar und kopierbar, und der Besitzer holt sie jederzeit zurück.
- **Unbenutzte Boards aufräumen:** Auf Wunsch legt vibeboard Boards, die lange niemand benutzt hat, ins Archiv oder in den Papierkorb. Besitzer und Mitbesitzer erfahren es vorher und können sie behalten. Standardmäßig aus.
- **Kennwort für Links:** Link-Freigabe und Gastlinks zusätzlich mit einem Kennwort schützen; die Administration kann es für neue Links verlangen. Eine Änderung sperrt alle aus, die über den Link hineinkamen.
- **Geteilte Verwaltung:** Besitzer können Bearbeitenden das Verwalten der Teilnehmenden erlauben und festlegen, wer Inhalte kopieren und exportieren darf (kein technischer Kopierschutz, weil der Browser die Inhalte zum Anzeigen erhält).
- **Mitbesitzer:** Mehrere Personen verantworten ein Board; löschen, übertragen und Mitbesitzer ernennen kann nur der Besitzer.
- **Speicherkontingent:** Die Administration begrenzt auf Wunsch, wie viel Speicher Dateien, Bilder und Sprachnachrichten in Kommentaren, Aufzeichnungen und Bereichsvorlagen eines Kontos belegen; den eigenen Stand zeigt das Profil.
- **Freigaberegeln:** Die Administration legt die höchste Stufe für Link-Freigaben fest, beendet ungenutzte und bestimmt die vorgeschlagene Rolle beim Einladen.
- **Einladungslink für Teams:** Team-Verwaltende erzeugen Links mit Ablauf und Höchstzahl an Beitritten. Beigetreten wird nach Anmeldung und Bestätigung, immer als einfaches Mitglied. Standardmäßig aus.
- **Teams nach E-Mail-Domain:** Die Administration ordnet einem Team Domains zu; wer eine bestätigte Adresse dieser Domain hat, wird bei der Anmeldung Mitglied.

### Moderation
- **Moderationsrechte:** Bearbeiten für Teilnehmende sperren, Timer/Abstimmung/Schätzrunde/privaten Modus den
  Moderierenden vorbehalten, einzelne Elemente (z. B. Vorlagen-Hintergründe) für Teilnehmende sperren. Weitere
  Moderierende lassen sich über das Avatar-Menü hinzufügen. Der Server setzt alle Sperren durch.
- **Timer** für alle Teilnehmenden, mit Pause, Verlängerung und Signalton
- **Abstimmungen** mit einstellbarer Stimmenzahl pro Person; die Stimmen bleiben bis zum Ende verdeckt, danach gibt es eine Ergebnisliste
- **Abstimmung eingrenzen:** auf einen Frame und Elementarten, Punkte oder Zustimmen/Ablehnen, „Ich bin fertig“, automatisches Ende, wieder öffnen, Ergebnis als Bild
- **Inkognito-Modus:** Niemand sieht, wer da ist oder von wem neue Beiträge stammen, auf Wunsch nur während einer Abstimmung; keine Anonymität gegenüber der Administration des Servers
- **Hervorheben und übergeben:** einen Bereich für alle hervorheben, eine laufende Präsentation an eine andere Person übergeben
- **Zustimmungsskala:** Alle bewerten eine Aussage auf einer Skala; bis zum Ergebnis ist nur die Zahl der Stimmen zu sehen, danach nur die Verteilung
- **Interaktive Sticker und Notizstapel:** Sticker wechseln beim Anklicken den Zustand, vom Stapel ziehen Teilnehmende einzelne Notizen ab
- **Töne und Stift:** leise Musik zum Timer, Töne bei Änderungen anderer, nur mit Stift zeichnen (alles wählbar)
- **Schätzrunde** mit verdeckten Karten für eine Karte oder eine Warteschlange aus mehreren (Fortschritt für alle sichtbar, „Nächste Karte“): Fibonacci-, T-Shirt- oder Stunden-Deck; die Werte bleiben verdeckt,
  bis aufgedeckt wird. Danach erscheinen Durchschnitt, Median und Spanne, und das Ergebnis lässt sich als Story Points
  übernehmen.
- **Gruppenarbeit in Frames:** Anwesende zufällig oder von Hand auf Frames verteilen. Jede Person springt zu ihrem Frame, auf Wunsch bleibt die Ansicht dort; am Ende kehren alle an ihren vorigen Platz zurück.
- **Präsentationsmodus**: Frames werden zu Folien (Vollbild, Pfeil- und Leertaste, Umgebung ausgeblendet)
- **Für alle präsentieren:** Teilnehmende folgen den Folien automatisch in einer reduzierten Ansicht, wer später kommt, wird mitgenommen, „Selbst umsehen“ und „Wieder folgen“ lassen die Wahl; offene Eingaben werden nicht unterbrochen
- **Verborgene Bereiche:** Moderierende verdecken einen Frame; Teilnehmende sehen nur eine Abdeckung, bis aufgedeckt
  wird. Der Server gibt den Inhalt vorher nicht heraus.
- **Hand heben:** Alle Teilnehmenden, auch Betrachter und Gäste, können sich melden; Moderierende und Präsentierende sehen die Reihenfolge, Moderierende können Hände senken.
- **Folien ausblenden:** Präsentation und PDF überspringen ausgeblendete Frames, PowerPoint erhält sie als ausgeblendete Folien.
- **Sprechernotizen:** Notizen je Frame, die nur Personen sehen, die das Board bearbeiten dürfen; beim Präsentieren zeigt sie ein eigenes Vortragsfenster mit nächster Folie und Zeit.
- **Standardansicht:** Besitzer legen fest, womit sich ein Board öffnet: Leinwand, Frame, Kanban, Zeitleiste, Matrix oder Gliederung, wahlweise im Fokusmodus nur mit diesem Inhalt. Der Fokus ist eine Anzeige und kein Zugriffsschutz.
- **Notizen zum Board:** Seitliches Feld für formatierten Text zum ganzen Board, mit Verweisen auf Elemente, gemeinsam bearbeitbar und als PDF druckbar.
- **Dokumente auf dem Board:** Längere formatierte Texte mit Überschriften, Listen, Abhaklisten, Zitaten, Code und Links. Auf dem Board zeigt eine Karte Titel und Anfang; der Text öffnet sich in einer eigenen Ansicht mit Gliederung, gemeinsamem Bearbeiten, Markdown-Import und -Export und Druck als PDF.
- **Synchronisierte Kopien:** Ein Element, eine Auswahl oder ein Frame samt Inhalt erscheint noch einmal auf demselben oder einem anderen Board. Die Kopie folgt dem Original und wird dort geändert. Alle sehen nur, was sie am Original öffnen dürfen, andere einen neutralen Platzhalter. „Verbindung lösen“ macht daraus normale Elemente.

### Retrospektiven
- **Geführter Ablauf** (Knopf 🔁): Check-in → Rückblick → Sammeln → Aufdecken → Gruppieren → Abstimmen → Besprechen →
  Maßnahmen → Abschluss. Bei jedem Schritt stellt vibeboard die passenden Werkzeuge ein (verdecktes, auf Wunsch
  anonymes Sammeln, Timer, Abstimmung über Themen, Besprechung, Umfragen).
- **Themengruppen:** Beiträge auswählen → „Themengruppe bilden“; abgestimmt wird dann über Themen.
- **Besprechungsmodus:** Themen in der Reihenfolge der Stimmen, das aktuelle ist für alle hervorgehoben, Timer je Thema
  und Abfrage „Weiter diskutieren? 👍 ✋ 👎“.
- **Anonyme Beiträge:** Auch nach dem Aufdecken ohne Namen – gespeichert wird keiner.
- **Schnellumfragen:** Stimmungsbarometer, Fist of Five, ROTI, Team-Health-Check, eigene Frage – anonym, mit Verlauf
  über die Retro-Serie.
- **Aktivitäten:** Wortwolke, Skala, gemeinsame Rangfolge, Quiz mit richtiger Antwort und 2×2-Matrix – anonym, das Ergebnis
  kommt auf Wunsch als bearbeitbare Elemente aufs Board.
- **Maßnahmen mit Nachverfolgung:** Beitrag → „Als Maßnahme festhalten“ (Person, Fälligkeit) – erscheint unter
  „Meine Aufgaben“. „Nächste Retro anlegen“ übernimmt die Struktur; dort zeigt der Rückblick die offenen Maßnahmen
  der letzten Retro zum Abhaken oder Übernehmen.
- **Zusammenfassung** als Markdown, PDF, per E-Mail an die Beteiligten oder in den Team-Kanal.
- **Glücksrad und Redereihenfolge** – alle sehen dasselbe Ergebnis.

### Projektarbeit
- **Aufgaben-Panel** je Board:
  - Alle Karten als Liste, gruppiert nach Status, mit Story-Point-Summen.
  - Filter „Offen“, „Mir zugewiesen“, „Überfällig“; ein Klick springt zur Karte.
- **Meine Aufgaben** auf der Startseite: alle mir zugewiesenen Karten aus allen meinen Boards, nach Fälligkeit sortiert.
- **Hinweis bei Zuständigkeit und Erinnerung:** Wer auf einer Karte oder in der Personenspalte einer Tabelle eingetragen wird, erfährt es in der Glocke und per E-Mail. Einmal am Tag erinnert vibeboard an bald fällige Karten, zugewiesene Kommentare und Tabellenzeilen; wie lange vorher, steht im Profil.
- **Mehrere Zuständige:** Bis zu drei Personen je Karte; sie erscheint bei allen unter „Meine Aufgaben“.
- **Versionsverlauf:**
  - Stände sichern, automatische Versionen alle 30 Minuten während der Bearbeitung.
  - Gespeicherte Versionen als Zeitraffer abspielen (1- bis 4-fach) und Elemente aus einem alten Stand in das heutige Board kopieren.
  - Frühere Stände wiederherstellen (der aktuelle wird vorher gesichert) oder als Kopie öffnen.
- **Karten importieren** aus CSV, Excel, Jira oder Azure DevOps:
  - Spalten wie Summary, Assignee, Status, Due Date, Story Points, Priority, Labels werden erkannt.
  - Optional werden die Karten als Kanban-Spalten nach Status angeordnet.
- **Direktlinks** auf einzelne Elemente: `/board/<id>#el=<elementId>`

### Prüfen und Aufgaben
- **Dokumente auf dem Board prüfen:** Alle Seiten eines PDFs als Frame auf das Board legen, darauf kommentieren und zeichnen. Office-Dateien gehen mit dem optionalen Umwandlungsdienst.
- **Prüfungen:** Frames und Dateien Prüfenden vorlegen. Zum Genehmigen reicht die Rolle „Kommentieren“, Änderungen entwerten eine Genehmigung, der Status steht am Element. Offene Prüfungen stehen unter „Zu prüfen“ in „Meine Aufgaben“, jede Runde bleibt mit Begründungen erhalten. Dazu „Mit Änderungen annehmen“, auf Wunsch eine Sperre des Inhalts bis zur Entscheidung, eine Erinnerung nach Fristablauf und der genehmigte Frame als PDF.
- **Kanban, Zeitleiste und Matrix:** Andere Ansichten derselben Karten, auch ohne Maus bedienbar. Jede Spalte hat ein „+“ für die Schnelleingabe und zeigt ihre Summe der Story Points; „Blockiert durch“ verbindet Karten, in der Zeitleiste mit Pfeilen. Alle Ansichten gruppieren und filtern nach Status, Person, Priorität und eigenen Feldern; Kanban kennt dazu Zeilen, die Matrix ordnet nach zwei Merkmalen, etwa Team und Sprint.
- **Organigramm:** Aus eingerücktem Text oder einer CSV-Datei mit Name, Rolle und Vorgesetzten; ordnet sich von selbst und lässt sich wie eine Mindmap umbauen und einklappen.
- **Eigene Kartenfelder:** Jedes Board kann eigene Felder festlegen (Text, Zahl, Datum, Auswahl), auf der Karte anzeigen und Kanban nach einem Auswahlfeld gruppieren. Suche, CSV und API kennen sie.
- **Schnelleingabe für Karten:** Mit dem Karten-Werkzeug tippst du den Titel direkt auf die Karte, Details stehen unter „Karte bearbeiten“.
- **Auf dem Handy:** „Mehrere auswählen“ für die Mehrfachauswahl per Touch; Banner lassen sich für Teilnehmende einklappen, Meldungen stehen oben.
- **Jira und Azure DevOps:** Karten und Tickets bleiben in beide Richtungen abgeglichen.
- **Automatisches Layout und Swimlanes:** Verbundene Elemente oder Mindmaps mit einem Klick anordnen.
- **Diagramme aus Tabellen:** Balken, Linien und Torte, die der Tabelle folgen.
- **Verbundene Tabellenzellen:** Überschriften über mehrere Spalten oder Zeilen; beim Verbinden geht kein Inhalt verloren.
- **Umwandeln und aufräumen:** Notizen, Formen, Texte und Karten ineinander oder in Frames umwandeln, einen Frame um die Auswahl legen, die Auswahl auf eine Elementart eingrenzen, Formen in Linien einfügen, Lasso-Auswahl, Bereich vergrößern, Inhalte mehrerer Elemente leeren, Eckenradius für Rechtecke.
- **Hintergrundfarbe des Boards:** Eine Farbe für alle, mit passendem Raster und passender Schrift, auch in Exporten, Präsentationen und Einbettungen.
- **Bilder und Skizzen:** Rahmen, runde Ecken und Kreis, zuschneiden, Ausschnitt als Kopie, ersetzen, auf Originalgröße skalieren; Stiftdruck, Skizzen zu sauberen Formen umwandeln.

Mehr dazu: [docs/integrations.md](docs/integrations.md) (Englisch).

### Export und Import
- PNG (ganzes Board oder Auswahl) und SVG
- Ausgewählte Frames einzeln als PDF oder PNG
- PowerPoint: eine Folie je Frame mit bearbeitbarem Text und Formen, der Frame-Titel steht im Titelfeld
- Visio-Zeichnung (`.vsdx`) des ganzen Boards mit bearbeitbaren Formen, Linien, Texten und Tabellen; geöffnet in LibreOffice Draw, nicht in Visio selbst geprüft
- BPMN-2.0-Datei (`.bpmn`) des Boards, gewählter Frames oder der Auswahl, mit Anordnung; ein Dialog nennt, was BPMN nicht ausdrücken kann. Gegen das BPMN-Schema geprüft, nicht in anderen Programmen
- Import aus draw.io, PowerPoint und Visio (`.vsdx`): Formen, Texte, Verbinder und Seiten als Frames; ein Dialog nennt, was sich nicht übernehmen ließ. Mit nachgebauten Dateien getestet, nicht mit Dateien aus Visio selbst
- PDF-Datei mit einer Bildseite je Frame in Reihenfolge und Größe des Frames, Frame-Titel als Lesezeichen, im Browser erzeugt; „PDF drucken“ lässt den Text markierbar
- JSON-Datei mit allen Elementen; Import ins Board oder als neues Board. Sie enthält keine Dateianhänge, keine Bilder und Sprachnachrichten in Kommentaren und keine Sprechernotizen; vibeboard sagt, was fehlt. Für eine vollständige Sicherung die Datenbank sichern
- Karten aus CSV/Tabellen, Diagramme aus Text (siehe oben)
- Tabellen aus Excel- (.xlsx), OpenDocument- (.ods) und CSV-Dateien
- Abstimmungsergebnisse als CSV oder als Tabelle auf dem Board
- CSV: Board, Auswahl oder einzelne Tabelle, geschützt gegen eingeschleuste Formeln
- Auswahl als Bild oder Klartext in die Zwischenablage kopieren

### Übersicht
- Navigation links: „+ Neues Board“, Start, Meine Aufgaben, alle/eigene/geteilte Boards, eigene Ordner, Teams
  (mit Ordnern als Filter); rechts erscheint nur die gewählte Ansicht
- Start: einklappbare Vorlagenleiste, Hinweis auf fällige Aufgaben, zuletzt bearbeitete Boards
- Eigene und geteilte Boards mit Vorschaubildern
- Suche, Sortierung, Teilen, Umbenennen, Duplizieren, Löschen, Board verlassen
- Karten oder Liste, sortiert nach letzter Änderung, Anlegen, Name oder letztem Besuch; die Wahl bleibt am Konto gespeichert
- Mehrere Boards auswählen und gemeinsam verschieben, mit Schlagwörtern versehen, herunterladen, archivieren oder löschen; Ordner samt Boards duplizieren
- **Papierkorb:** Gelöschte Boards bleiben 30 Tage (einstellbar) wiederherstellbar, dann werden sie endgültig gelöscht. Mehrere oder alle lassen sich auswählen und gemeinsam wiederherstellen oder löschen.
- Neues Board direkt aus einer Vorlage – auch aus **eigenen Vorlagen** (Board oder Auswahl als persönliche oder
  Team-Vorlage speichern)
- **Installierbare App (PWA):** im Browser über „App installieren“ (Kontomenü) als eigenes Fenster nutzbar
- „Meine Aufgaben“ über alle Boards (Karten und zugewiesene Kommentare)
- Glocke mit Benachrichtigungen
- Besitz übertragen: Ein Board lässt sich an ein Mitglied oder eine Person aus den eigenen Teams übergeben; die bisherige Person bleibt mit „Bearbeiten“ Mitglied.
- Zugriff anfragen: Wer angemeldet ein Board ohne Berechtigung öffnet, bittet den Besitzer um Zugriff (mit gewünschtem Recht und Nachricht); Betrachter und Kommentierende fragen mehr Rechte an. Der Besitzer nimmt im Teilen-Dialog an oder lehnt ab. In der Administration abschaltbar.

---

## Vorlagen

| Kategorie | Vorlagen |
|-----------|----------|
| Brainstorming | Brainstorming, Mindmap, Sechs Perspektiven, Crazy 8s, Pro & Contra |
| Meetings & Retros | Start · Stop · Continue, Mad · Sad · Glad, 4L, Segelboot, Seestern, DAKI, Zeitleiste-Retro, Heißluftballon, Speedcar, Offene Themenrunde, Team-Radar, Daily Stand-up, Check-in / Icebreaker |
| Agile & Projekte | Kanban, Eisenhower-Matrix, Impact/Aufwand-Matrix, Projekt-Canvas, Produkt-Roadmap, Zeitleiste, Gantt-Diagramm, User Story Map, Wochenplaner |
| Strategie | SWOT-Analyse, Stakeholder-Map, Business Model Canvas¹, Lean Canvas¹, OKR-Planung, Entscheidungsmatrix |
| Design & UX | Customer Journey Map, Empathy Map, User Persona, Moodboard, Wireframe |
| Softwareentwicklung | Sprint-Planung, Entwicklungs-Kanban mit WIP-Limits, Definition of Ready & Done, Architektur (C4-Kontext), ER-Diagramm, Event Storming, Bug-Triage, Tech-Debt-Matrix, Release-Planung, API-Design, Architekturentscheidung (ADR) |
| UML | Klassendiagramm, Anwendungsfalldiagramm, Aktivitätsdiagramm, Zustandsdiagramm, Komponentendiagramm, Verteilungsdiagramm, Sequenzdiagramm |
| Projektmanagement | Projekt-Kick-off, Risikomatrix, RAID-Log, Projektstatus, Meilensteinplan, RACI-Matrix, Teamübergreifende Planung, Lessons Learned |
| IT-Service-Management | Incident-Postmortem, Major-Incident-Lagezentrum, Problem-Analyse (Ist / Ist nicht), Change-Request & CAB, Service Blueprint, SIPOC, Wertstromanalyse, Service-Katalog, On-Call-Übergabe, Runbook, SLA-/Service-Review, Prozessmodell (BPMN): Störung |
| IT-Infrastruktur | Netzwerkplan, Rack-Belegung, Container-Plattform (Cluster) |
| Diagramme | Flussdiagramm, Organigramm, Ishikawa (Fischgräte), 5-Why-Methode |

¹ Adaption eines Werks unter CC BY-SA 3.0, siehe [Lizenz](#lizenz).

---

## Installation

### Mit Docker (empfohlen)

```bash
git clone https://github.com/laserrapt0r/vibeboard.git
cd vibeboard
cp .env.example .env            # POSTGRES_PASSWORD auf ein langes, zufälliges Kennwort setzen
docker compose up -d --build    # startet PostgreSQL, ClamAV und vibeboard
```

Danach ist vibeboard unter http://localhost:3000 erreichbar. Den Port legt `PORT` in der `.env` fest.

So geht es weiter:
1. Beim ersten Aufruf öffnet sich die Registrierung. **Das erste Konto wird automatisch Administrator.**
2. Unter **Administration → Mailserver** den SMTP-Zugang eintragen. Erst danach können sich weitere Personen
   registrieren, denn jede Registrierung braucht eine E-Mail-Bestätigung.
3. Unter **Administration → Allgemein** die öffentliche Adresse eintragen, wenn vibeboard über einen Domainnamen
   erreichbar ist.
4. Empfohlen: im Profil unter „Sicherheit & Geräte“ die Zwei-Faktor-Anmeldung einrichten.

Alternativ legen `ADMIN_EMAIL`, `ADMIN_PASSWORD` und optional `ADMIN_NAME` in der `.env` den Administrator beim Start
an (angemeldet wird mit der E-Mail-Adresse).

ClamAV braucht etwa 1,5 GB Arbeitsspeicher. Beim ersten Start lädt es einige Minuten lang die Virensignaturen herunter;
bis dahin werden Uploads mit einem Hinweis abgelehnt.

Nützliche Befehle:

```bash
docker compose logs -f app                                        # Protokoll
docker compose down                                               # stoppen (Daten bleiben erhalten)
docker compose exec -T db pg_dump -U vibeboard vibeboard > backup.sql  # Datenbank sichern
docker compose --profile mailtest up -d                           # zusätzlich Test-Mailserver (Mailpit)
```

Mit dem Profil `mailtest` trägst du in der Administration den SMTP-Server `mailpit`, Port `1025`, Verschlüsselung
„keine“ ein. Alle Mails erscheinen dann unter http://localhost:8025, erreichbar nur auf dem Rechner, auf dem Docker läuft.

Die mitgelieferte Datenbank läuft mit einem Benutzer, der auf diesem PostgreSQL-Server alle Rechte hat. Ihr Port ist nicht
veröffentlicht, nur die Anwendung erreicht sie. Auf einem gemeinsam genutzten oder vorhandenen Server lege einen eigenen
Benutzer an, dem nur die Datenbank von vibeboard gehört.

### Ohne Docker

Voraussetzungen: Node.js ≥ 20.15, PostgreSQL ≥ 13, für Uploads ClamAV (`clamd`) und für Sicherungen vor Upgrades `pg_dump`.

```bash
npm ci
DATABASE_URL=postgres://benutzer:kennwort@localhost:5432/vibeboard \
CLAMAV_HOST=127.0.0.1 BACKUP_DIR=/var/backups/vibeboard node server.js
```

Die Tabellen werden beim Start automatisch angelegt und migriert.

---

### Auf Kubernetes

Es gibt ein [Helm-Chart](deploy/helm/README.md) und Manifeste unter [deploy/kubernetes](deploy/kubernetes/README.md). Die Anwendung muss mit genau einer Instanz laufen.

## Konfiguration

Umgebungsvariablen (bei Docker in der `.env`). ¹ Im Container fest vorgegeben: Mit Docker wirkt ein Eintrag in der `.env` nicht, dafür gibt
es die `docker-compose.override.yml` ([Beispiel](docs/authentication.md#certificates-from-your-own-ca)):

| Variable | Standard | Bedeutung |
|----------|----------|-----------|
| `PORT` | `3000` | HTTP-Port |
| `HOST` ¹ | `0.0.0.0` | Bind-Adresse |
| `POSTGRES_PASSWORD` | – (Pflicht) | Kennwort der Datenbank im Docker-Setup |
| `POSTGRES_DB`, `POSTGRES_USER` | `vibeboard` | Name und Benutzer der Datenbank im Docker-Setup |
| `DATABASE_URL` | `postgres://vibeboard:vibeboard@localhost:5432/vibeboard` | Datenbankverbindung ohne Docker (alternativ `PGHOST`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`, `PGPORT`) |
| `PUBLIC_URL` | – | Öffentliche Adresse für Links in E-Mails, z. B. `https://board.example.de` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | – | Legt bei der Ersteinrichtung diesen Administrator an – nur, wenn es noch keinen aktiven Administrator und kein Konto mit der Adresse gibt (`ADMIN_USERNAME` wird als Name weiter akzeptiert) |
| `TRUST_PROXY` | `0` | Reverse-Proxy davor: `1` (ein Proxy), `2` … (mehrere hintereinander) oder eine Liste der Proxy-Adressen/Netze, z. B. `127.0.0.1, 172.16.0.0/12`. Wertet dann `X-Forwarded-For` und `X-Forwarded-Proto` aus – siehe „Echte IP-Adressen“ |
| `CLAMAV_HOST`, `CLAMAV_PORT` | `clamav`, `3310` (Docker) | clamd-Dienst für den Virenscan; leer = kein Scanner |
| `CLAMAV_TIMEOUT` | `30000` | Längste Wartezeit auf den Scanner je Datei in Millisekunden |
| `BLOCKED_NETWORKS` | – | Eigene Netze mit öffentlichen Adressen, die Linkvorschau, Einfügen über Webadressen und Webhooks nie aufrufen dürfen, durch Komma getrennt; private Netze sind immer gesperrt, für Webhooks nur, solange die Administration interne Ziele nicht erlaubt (damit gilt auch diese Liste für Webhooks nicht) |
| `CREDENTIALS_KEY` | – | Verschlüsselt die Zugangsdaten zu anderen Diensten in der Datenbank (Mailserver, LDAP, Keycloak, Bildsuche, KI-Dienst, Jira und Azure DevOps, Webhooks, Nextcloud und WebDAV); mindestens 32 zufällige Zeichen (`openssl rand -hex 32`). Ohne ihn liegen sie im Klartext, und Dateien aus Nextcloud und WebDAV bleiben aus. Er steht weder in der Datenbank noch in ihren Sicherungen: getrennt aufbewahren. Siehe [Encrypted credentials](docs/integrations.md#encrypted-credentials) (englisch) |
| `CREDENTIALS_KEY_OLD` | – | Nur beim Wechsel des Schlüssels: der bisherige `CREDENTIALS_KEY` |
| `OFFICE_CONVERTER_URL` | – | Gotenberg-Dienst für Office-Dateien, siehe [Integrationen](docs/integrations.md) |
| `KRB5_KTNAME` ¹ | `/etc/krb5.keytab` | Keytab für Kerberos, siehe [Anmeldung](docs/authentication.md) |
| `BACKUP_DIR` ¹ | `/backups` (Docker) | Verzeichnis für Sicherungen vor Datenbank-Upgrades; leer = keine Sicherung |
| `BACKUP_KEEP` | `10` | Für wie viele Upgrades die Sicherungen aufbewahrt werden |
| `APP_MEMORY_LIMIT` | `0` | Obergrenze für den Arbeitsspeicher des App-Containers, z. B. `2g` (`0` = keine, nur Docker Compose). Danach richten sich auch die Grenzen für gleichzeitige große Anfragen. 1 GB genügt für Dateien bis 100 MB, für größere besser 2 GB |
| `DB_MEMORY_LIMIT`, `CLAMAV_MEMORY_LIMIT`, `GOTENBERG_MEMORY_LIMIT` | `0`, `4g`, `3g` | Dasselbe für Datenbank, Virenscanner und Umwandlungsdienst (nur Docker Compose) |
| `APP_NODE_OPTIONS` | – | Schalter für Node.js, z. B. `--max-old-space-size=3072` (nur Docker Compose, sonst `NODE_OPTIONS`) |
| `BOARD_CACHE_MB` | 40 % des Speichers von Node.js | Speicher für geladene Boards in MB; darüber werden unbenutzte früher entladen |
| `DB_POOL_SIZE` | `10` | Verbindungen zur Datenbank |
| `DB_STATEMENT_TIMEOUT` | `600` | Höchstdauer einer einzelnen Datenbankabfrage in Sekunden, `0` = keine; Migrationen, Sicherungen und Aufräumen sind ausgenommen |
| `BACKUP_BEFORE_UPGRADE` | `1` | `0` überspringt die Sicherung (nicht empfohlen) |
| `ALLOW_DOWNGRADE` | `0` | `1` erlaubt den Start einer älteren Version auf einer neueren Datenbank (nicht empfohlen) |
| `LOG_LEVEL` | `info` | Protokollstufe: `trace`, `debug`, `info`, `warn`, `error`, `fatal`, `silent`; in der Administration zur Laufzeit änderbar |
| `LOG_FORMAT` | `text` | `text` (lesbar) oder `json` (eine JSON-Zeile je Eintrag, z. B. für Loki, Elasticsearch, Graylog) |
| `DATA_DIR` ¹ | `./data` | Ordner mit JSON-Boards einer früheren dateibasierten Version für einen einmaligen Import |

Docker begrenzt die Protokolle der Container ohne eigene Einstellung nicht. Eine Grenze lässt sich für alle Container in `/etc/docker/daemon.json` setzen oder je Dienst in einer eigenen `docker-compose.override.yml` (Beispiel am Anfang von `docker-compose.yml`). vibeboard gibt hier nichts vor, ein schon eingestellter Protokolltreiber bleibt also in Kraft.

Alle weiteren Einstellungen nimmst du in der Administration vor.

---

## Konten und Anmeldung

- **Anmeldung mit der E-Mail-Adresse.** Der Name ist nur ein Anzeigename: Er darf Leerzeichen enthalten, muss nicht
  eindeutig sein und lässt sich im Profil jederzeit ändern. Ältere Konten ohne E-Mail-Adresse können sich übergangsweise
  mit ihrem Namen anmelden (nur, wenn er eindeutig ist) und werden auf der Startseite gebeten, eine Adresse zu ergänzen.
- **Registrierung** mit Name, E-Mail-Adresse und Kennwort.
  - Das Konto wird erst aktiv, wenn der **Bestätigungslink** aus der E-Mail geöffnet wurde (48 Stunden gültig).
  - Die Bestätigungsmail lässt sich auf der Anmeldeseite erneut anfordern.
  - Nie bestätigte Konten werden nach 14 Tagen automatisch entfernt.
- **Wegwerf-E-Mail-Adressen** sind gesperrt: eine Liste mit rund 10.000 bekannten Anbietern, Subdomains
  eingeschlossen. Zusätzlich kann der Admin eigene Domains sperren oder nur bestimmte Domains zulassen, z. B. die
  Firmendomain.
- **Registrierungsmodus:**
  - *offen*: Nach der E-Mail-Bestätigung ist das Konto aktiv.
  - *mit Freigabe*: Nach der Bestätigung schaltet ein Admin das Konto frei. Admins werden per E-Mail informiert.
  - *geschlossen*: Nur Admins legen Konten an bzw. laden per E-Mail ein.
- **Kennwortregeln** nach NIST SP 800-63B:
  - Mindestlänge 12 Zeichen (einstellbar)
  - Abgelehnt werden die 10.000 häufigsten Kennwörter, bekannte Wörter mit angehängten Ziffern, Tastaturreihen,
    Wiederholungen und Kennwörter, die Name oder E-Mail-Adresse enthalten.
  - Optional zusätzlich der Abgleich mit „Have I Been Pwned“ (k-Anonymität).
  - Eine Stärkeanzeige hilft bei der Wahl. Erzwungene Sonderzeichen gibt es bewusst nicht.
- **Zwei-Faktor-Anmeldung (TOTP):**
  - Einrichtung per QR-Code mit jeder gängigen Authenticator-App
  - 10 Wiederherstellungscodes für den Notfall
  - Auf Wunsch verpflichtend für Administratoren oder für alle Konten, die sich mit einem Kennwort anmelden
- **Kennwort vergessen** per E-Mail-Link (eine Stunde gültig).
- **Profil:**
  - Anzeigename und Farbe
  - E-Mail-Adresse; eine neue Adresse wird erst nach Bestätigung übernommen, die alte erhält einen Hinweis
  - Kennwort ändern; andere Geräte werden dabei abgemeldet
- **Sicherheit & Geräte:** Übersicht aller angemeldeten Geräte mit letzter Aktivität. Einzelne oder alle anderen
  Geräte lassen sich abmelden.
- **Benachrichtigungen** per E-Mail bei sicherheitsrelevanten Änderungen: Kennwort geändert, E-Mail-Adresse geändert,
  Zwei-Faktor-Anmeldung an oder aus, Registrierungsversuch mit einer bereits verwendeten Adresse.

### Externe Anmeldung

Neben lokalen Konten kann vibeboard **Keycloak**, **SAML**, **LDAP/Active Directory** und **Kerberos-Einmalanmeldung** nutzen, Konten lassen sich über **SCIM** verwalten. Alles ist optional und wird unter *Administration → Anmeldung* eingerichtet; LDAP ist für Active Directory vorbelegt. Mehrere Methoden können gleichzeitig aktiv sein, lokale Administratoren behalten immer einen Notzugang. Einrichtung: [docs/authentication.md](docs/authentication.md) (Englisch).

## Rechte auf Boards

- Boards gehören der Person, die sie angelegt hat. Die Besitzerin oder der Besitzer kann
  - Personen als *Bearbeiter*, *Kommentierende* oder *Betrachter* einladen, optional mit Einladungs-Mail. Eingeladen
    wird über die **genaue E-Mail-Adresse** oder aus der Liste der Personen, mit denen man in einem Team ist. Eine Suche
    über alle Konten gibt es bewusst nicht – niemand kann so die Nutzenden der Installation abfragen. Gibt es zur
    Adresse kein Konto, bietet vibeboard nach einer Rückfrage eine Einladungsmail an (30 Tage gültig; nur, wenn die
    Registrierung offen und ein Mailserver eingerichtet ist).
  - den Link für alle angemeldeten Nutzer zum *Ansehen*, *Kommentieren* oder *Bearbeiten* freigeben,
  - das Board einem **Team** zuordnen – alle Mitglieder erhalten dann die gewählte Rolle,
  - **Gastlinks** für Personen ohne Konto erstellen (nur, wenn ein Admin den Gastzugang eingeschaltet hat),
  - Mitglieder verwalten, das Board umbenennen und löschen.
- **Betrachter** sehen das Board live und können abstimmen, schätzen, Reaktionen senden, den Cursor-Chat und den
  Laserpointer nutzen. Den Versionsverlauf sehen nur Bearbeitende.
- **Kommentierende** dürfen zusätzlich kommentieren, Kommentare zuweisen und erledigen sowie Rundgänge aufzeichnen.
- Gilt eine Rolle aus mehreren Quellen (Mitgliedschaft, Team, Arbeitsbereich, Link), zählt die höchste. Rechteänderungen wirken sofort.
- **Gäste** sehen ausschließlich das Board ihres Links – keine Startseite, keine anderen Boards, keine Profil- oder
  Teamfunktionen. Mit Ablauf oder Sperre des Links werden ihre Zugänge gelöscht; ihre Beiträge bleiben mit Namen erhalten.
- **Gäste mit „Beiträge“** (standardmäßig aus) dürfen zusätzlich Notizen anlegen und eigene Notizen bearbeiten, verschieben
  und löschen, bis zu einer festgelegten Zahl je Gast. Alles andere bleibt für sie unveränderlich. Was einem Gast gehört, entscheidet der Server.
- **Administratoren** haben Zugriff auf alle Boards.

## Administration

Unter `/admin`, nur für Administratoren:

- **Übersicht:**
  - Benutzer, Anteil mit Zwei-Faktor-Anmeldung, unbestätigte Konten
  - fehlgeschlagene Anmeldungen der letzten 24 Stunden
  - Boards, aktive Verbindungen, Datenbankgröße
  - Hinweise auf wartende Freigaben und fehlende Einstellungen
  - **Systemmetriken**, alle 5 Sekunden aktualisiert, mit Verlauf der letzten 10 Minuten:
    - CPU-Auslastung von vibeboard und des Hosts, Systemlast
    - Arbeitsspeicher von vibeboard und des Containers bzw. Hosts
    - Reaktionszeit der Ereignisschleife
    - freier Speicherplatz für Anwendung und Sicherungen
    - Datenbankverbindungen und Cache-Trefferquote
    - Echtzeit-Verbindungen, Laufzeit, Node.js-Version
    - Kacheln mit Engpässen werden rot hervorgehoben.
- **Benutzerverwaltung:**
  - Suche und Filter (wartend, unbestätigt, deaktiviert, Admins, ohne Zwei-Faktor)
  - Benutzer anlegen, bevorzugt per Einladungs-Mail, sodass die Person ihr Kennwort selbst festlegt
  - bearbeiten, freischalten, deaktivieren, Adminrechte vergeben
  - Bestätigungsmail erneut senden oder E-Mail manuell bestätigen
  - Kennwort-Link erzeugen, Zwei-Faktor zurücksetzen, alle Sitzungen beenden
  - löschen, dabei die Boards übertragen oder mitlöschen; der letzte Administrator ist geschützt
- **Boards:** alle Boards mit Besitzer, Mitgliedern und Freigabe; Besitzer ändern, in den Papierkorb legen, wiederherstellen oder endgültig löschen
- **Arbeitsbereiche:** alle Arbeitsbereiche mit Verwaltenden und der Zahl der Mitglieder und Boards; jeden öffnen und verwalten
- **Allgemein:** Name der Instanz, öffentliche Adresse, Registrierungsmodus
- **Sicherheit:** Kennwort-Mindestlänge, Abgleich mit „Have I Been Pwned“, Wegwerf-Adressen, gesperrte bzw.
  erlaubte Domains, Zwei-Faktor-Pflicht für Admins oder für alle Konten mit Kennwort, Abmeldung nach Untätigkeit (standardmäßig aus)
- **Zusammenarbeit:** E-Mails bei Erwähnungen, Einladungslinks für Teams (standardmäßig aus), Teams nach E-Mail-Domain, Gastzugang (standardmäßig aus) und seine längste Gültigkeit, die Gaststufe „Beiträge“ (standardmäßig aus) und ihre Grenze, wer
  Teams und Arbeitsbereiche anlegen darf, Aufzeichnungen erlauben und ihre Höchstdauer, Kamerabild in Aufzeichnungen (standardmäßig aus), Dateianhänge und größte Datei, Ton und Video (standardmäßig an) und ihre größte Datei, Sprachnachrichten in Kommentaren (standardmäßig aus) und ihre Höchstdauer, Aufbewahrung im
  Papierkorb, Webhooks (standardmäßig aus) und ob interne Webhook-Ziele erlaubt sind, Linkvorschau und Einfügen über Webadressen (beides standardmäßig aus), eigene Formen von Personen und Teams (standardmäßig an), Bildsuche (standardmäßig aus, braucht einen eigenen Schlüssel), Dateien aus Nextcloud und WebDAV sowie KI-Funktionen (beides standardmäßig aus, unter „Anbindungen“) und
  Hosts, deren Inhalte eingebettet werden dürfen (standardmäßig keine), Einbetten von Boards in andere Seiten (standardmäßig aus), Boards auf Displays (standardmäßig aus),
  Konferenzen (standardmäßig aus) und die Regel zum Aufräumen unbenutzter Boards mit Vorschau (standardmäßig aus)
- **Aufbewahrung:** Boards oder Personen unter Aufbewahrung stellen, sie aufheben und ein Board für eine Prüfung exportieren. Der Export enthält auch private und verborgene Inhalte, die die Administration sonst nicht sieht, und steht im Sicherheitsprotokoll. Jede Person mit Administrationsrechten kann so jedes Board vollständig lesen, die Kontrolle ist das Sicherheitsprotokoll. Nach dem Aufheben können Besitzer das Board sofort endgültig löschen: Die Nachfrist von 7 Tagen hält nur automatische Aufräumläufe auf
- **Mailserver:** SMTP-Host, Port, Verschlüsselung (STARTTLS, SSL/TLS, keine), Anmeldung, Absender,
  Zertifikatsprüfung; Testmail auch vor dem Speichern
- **Design & Vorlagen:** Logo, Farbe der Kopfzeile, Willkommenstext und eigener Hilfe-Link, Akzent- und Palettenfarben, zentrale Vorlagen, verfügbare Formenpakete und eigene Formenpakete (Visio-Schablonen, SVG oder ZIP mit Vorschau importieren, umbenennen, ergänzen, löschen)
- **Rechtliches:** Impressum und Datenschutzerklärung bearbeiten und veröffentlichen (siehe unten)
- **Ankündigungen:** kurze Hinweise für alle oder einzelne Teams, zum Beispiel vor einem Wartungsfenster, mit Beginn und Ende; sie erscheinen auf der Übersicht und auf offenen Boards
- **Protokoll:** Sicherheitsprotokoll der letzten 12 Monate mit Suche, Zeitraum und Filter für mehrere Ereignisse, auch als CSV-Datei. Es enthält
  - Anmeldungen und fehlgeschlagene Versuche,
  - Kennwort-, E-Mail- und Zwei-Faktor-Änderungen,
  - Admin-Aktionen mit IP-Adresse.

### Impressum und Datenschutzerklärung

- Unter **Administration → Rechtliches** werden beide Texte gepflegt und veröffentlicht. Der Editor unterstützt
  einfache Formatierung (Überschriften, Absätze, Listen, fett, kursiv, Links) und zeigt eine Live-Vorschau.
- **Vorlagen** zum Einfügen:
  - ein Impressum nach § 5 DDG
  - eine Datenschutzerklärung, die auf die tatsächliche Datenverarbeitung von vibeboard zugeschnitten ist (Konto,
    Board-Inhalte, Sitzungs-Cookie, Sicherheitsprotokoll, E-Mails, optional Pwned Passwords, Betroffenenrechte)

  Platzhalter stehen in [eckigen Klammern]. Die Vorlagen ersetzen keine Rechtsberatung.
- Die Seiten `/impressum` und `/datenschutz` sind **ohne Anmeldung** erreichbar.
- Verlinkt sind sie auf der Anmelde- und Registrierungsseite, in der Board-Übersicht, im Kontomenü der Boards
  und in der Administration.
- Leere Texte werden nicht veröffentlicht; ihre Links verschwinden dann automatisch.
- Die Texte werden ohne HTML dargestellt. Eingegebenes Markup erscheint als reiner Text, Links sind nur mit http(s),
  mailto und tel erlaubt.

---

## Barrierefreiheit

vibeboard zielt außerhalb der Zeichenfläche auf WCAG 2.2 AA, im hellen und dunklen Design: Dialoge und Menüs vollständig per Tastatur, sichtbarer Fokus, Sprunglinks, Ansagen für Bildschirmleser und reduzierte Bewegung. Auf dem Board bietet die *Elementliste* den Inhalt als Text; ein gewähltes Element lässt sich mit den Pfeiltasten verschieben. Freies Zeichnen und das Anordnen auf der Zeichenfläche bleiben visuell. Die automatische Prüfung mit axe-core besteht, ein Test mit echten Bildschirmlesern steht noch aus.

## Sprachen

Die Oberfläche, die Vorlagen, Fehlermeldungen und E-Mails gibt es auf Englisch, Deutsch, Spanisch und Französisch.

- Die Sprache folgt den Einstellungen des Browsers (erste unterstützte Sprache); sonst gilt Englisch. Eine eigene
  Auswahl in der Anwendung gibt es nicht.
- E-Mails gehen in der zuletzt verwendeten Sprache der empfangenden Person; Einladungen an Adressen ohne Konto in der
  Sprache der einladenden Person.
- Vorlagen entstehen in der Sprache der Person, die sie einfügt; Inhalte der Boards werden nicht übersetzt.
- Die Vorlagen für Impressum und Datenschutzerklärung sind deutsch, weil sie sich auf deutsches Recht beziehen. Der
  Betreiber ist für diese Texte verantwortlich und trägt sie unter Administration → Rechtliches selbst ein.
- Die Wörterbücher liegen in `public/i18n/`; `npm run check:i18n` prüft sie. Quellsprache im Code ist Deutsch.
  Die Anforderungsdokumente unter `docs/anforderungen/` sind auf Deutsch.

## Virenschutz für Uploads

- **Was geprüft wird:** Jede hochgeladene Datei, bevor sie gespeichert oder an andere verteilt wird:
  - Bilder per Upload, Drag & Drop oder Zwischenablage
  - Bilder in importierten Boards
  - Vorschaubilder
  - Dateianhänge, Bilder und Sprachnachrichten in Kommentaren, Profilbilder, Tonspuren und Bilder in Vorlagenpaketen
  - SVG-Dateien für Formenpakete der Administration und für eigene Formen, Visio-Schablonen im Original
- **Wie geprüft wird:**
  - Mit ClamAV über das clamd-Protokoll. Im Docker-Setup läuft ClamAV als eigener Dienst und aktualisiert seine
    Signaturen selbstständig mehrmals täglich (`freshclam`).
  - Zusätzlich muss der Dateiinhalt zum angegebenen Bildtyp passen (PNG, JPEG, GIF, WebP, SVG).
- **Bei einem Fund:**
  - Die Datei wird nicht gespeichert und bei der hochladenden Person wieder entfernt; sie sieht eine Meldung mit dem
    Namen des Funds.
  - Der Vorgang steht im Sicherheitsprotokoll.
- **Ohne Scanner:**
  - Ist kein Scanner eingerichtet oder ist er nicht erreichbar, werden Uploads standardmäßig abgelehnt. Beides ist in
    der Administration unter „Sicherheit“ einstellbar.
- **Protokoll:** Jedes Prüfergebnis steht im Anwendungsprotokoll (`[uploads]`, mit Ergebnis, Dateiart, Größe,
  Kurz-Hash, Dauer und Benutzer-ID – nie der Inhalt). Funde, abgelehnte Dateitypen und bei Scannerausfall ungeprüft
  angenommene Dateien stehen zusätzlich im Sicherheitsprotokoll.
- **In der Administration:** Status und Signaturstand stehen in der Übersicht, dazu blockierte und ungeprüft
  angenommene Uploads der letzten 30 Tage. Sind die Signaturen älter als drei Tage, erscheint eine Warnung.

## Versionen und Upgrades

- **Versionsnummern:** vibeboard folgt [Semantic Versioning](https://semver.org/lang/de/). Die Version steht in
  `package.json`, alle Änderungen im [CHANGELOG](CHANGELOG.md).
- **Automatisches Upgrade beim Start:** Wird eine neue Version gestartet, aktualisiert sie die Datenbank selbst –
  auch über mehrere Versionen hinweg:
  1. Eine Datenbanksperre verhindert parallele Upgrades mehrerer Instanzen.
  2. Stehen Migrationen an, wird zuerst eine **Sicherung** mit `pg_dump` erstellt (Docker: Volume `backups`, die
     der letzten 10 Upgrades bleiben erhalten). Scheitert sie, bleibt die Datenbank unverändert und der Start bricht ab.
  3. Die Migrationen laufen nacheinander, jede in einer eigenen Transaktion; ein Fehler wird vollständig
     zurückgerollt.
  4. Version, Vorgänger und Sicherung werden in der Versionshistorie festgehalten (Administration → Übersicht).
- **Downgrade-Schutz:** Eine ältere Version startet nicht auf einer Datenbank, die schon von einer neueren verwendet
  wurde.
- **Offene Boards** erhalten nach einem Update den Hinweis „Neu laden“.
- **Update im Docker-Setup:** `git pull && docker compose up -d --build`.
- **Sicherung zurückspielen** ersetzt alles, was jetzt in der Datenbank steht. Sichere den heutigen Stand vorher, falls du ihn noch
  brauchst.

  ```bash
  docker compose stop app
  docker compose run --rm app node lib/restore.js                            # Sicherungen vor Upgrades auflisten
  docker compose run --rm app node lib/restore.js FILE.dump                  # eine davon zurückspielen
  docker compose run --rm -T app node lib/restore.js - < backup.sql          # oder eine eigene Sicherung
  docker compose up -d                                                       # wieder starten, außer es geht zurück zu einer älteren Version
  ```

  Danach melden sich alle neu an. Sonst gilt der Stand der Sicherung: Prüfe seither gesperrte Konten, geänderte Kennwörter und Rollen sowie
  beendete Freigaben, Zugriffstokens und Gastlinks.
  Beide Formate von `pg_dump` gehen. Ist die Datei unvollständig oder scheitert ein Schritt, bleibt die Datenbank, wie sie war.
  Alter und neuer Stand brauchen gleichzeitig Platz auf der Platte. Willst du zu einer älteren Version zurück, spiele die Sicherung
  zuerst mit der neuen zurück und starte dann stattdessen die ältere
  (`git checkout`, dann `docker compose up -d --build`). Kubernetes: siehe [deploy/](deploy/).
  Versionen vor 4.50.0 können verschlüsselte Zugangsdaten nicht lesen: Zurück geht es nur mit der Sicherung von vor dem Upgrade. Sie
  enthält die Zugangsdaten im Klartext.

---

## Protokollierung

- **Stufen** nach üblichem Schema:

  | Stufe | Inhalt |
  |---|---|
  | `fatal` | Fehler, die den Betrieb beenden (z. B. Start fehlgeschlagen) |
  | `error` | Fehler, die jemand beheben sollte (z. B. E-Mail-Versand, Speichern, unerwartete Serverfehler mit Stacktrace) |
  | `warn` | Auffälligkeiten ohne Ausfall (z. B. Upgrade ohne Sicherung, abgelehnte Uploads, langsame Anfragen über 2 s) |
  | `info` | wichtige Abläufe (Start, Upgrades, geänderte Protokollstufe) – **Standard** |
  | `debug` | zusätzlich jede Anfrage (Methode, Pfad, Status, Dauer) und abgelehnte Anfragen |
  | `trace` | alles |

- **Einstellen:**
  - Per `LOG_LEVEL`, oder in der Administration unter „Allgemein → Protokollierung“.
  - Die Einstellung in der Administration gilt sofort und bleibt über Neustarts erhalten.
- **Format:**
  - `LOG_FORMAT=text` erzeugt lesbare Zeilen mit Zeitstempel (UTC), Stufe, Komponente und Feldern.
  - `LOG_FORMAT=json` schreibt eine JSON-Zeile je Eintrag, für Log-Sammelsysteme.
  - Fehler und Warnungen gehen nach stderr, alles andere nach stdout.
  - Ansehen im Docker-Setup: `docker compose logs -f app`.
- **Request-ID:**
  - Jede Anfrage erhält eine ID. Sie steht im Header `X-Request-Id` und an allen Protokolleinträgen dieser Anfrage.
  - Bei Serverfehlern erhält auch der Browser die ID, damit sich ein Fehler im Protokoll wiederfinden lässt.
  - Ein vorgeschalteter Proxy kann eine eigene ID mitgeben.
- **Datensparsamkeit:**
  - Kennwörter, Tokens, Cookies und Schlüssel werden automatisch geschwärzt.
  - IP-Adressen, E-Mail-Adressen, Query-Parameter und Inhalte von Boards werden nicht protokolliert.
  - Sicherheitsrelevante Ereignisse stehen getrennt davon im Sicherheitsprotokoll der Administration.

## Sicherheit

**Konten**
- Kennwörter: scrypt mit N=2¹⁷, r=8, p=1 (OWASP-Empfehlung) und Salt; Vergleich in konstanter Zeit, auch bei
  unbekannten Benutzernamen. Ältere Hashes werden beim nächsten Login automatisch erneuert.
- Höchstens zwei Hash-Berechnungen gleichzeitig, damit massenhafte Anmeldeversuche den Server nicht überlasten.
- Rate-Limits für Anmeldung, Registrierung, Zwei-Faktor-Codes, „Kennwort vergessen“ und Bestätigungsmails.
- TOTP-Codes können nicht wiederverwendet werden; Wiederherstellungscodes werden nur gehasht gespeichert.
- Schutz gegen das Ausforschen von Konten:
  - „Kennwort vergessen“ und „Bestätigungsmail erneut senden“ antworten immer gleich.
  - Eine Registrierung mit bereits verwendeter E-Mail-Adresse sieht von außen aus wie eine normale Registrierung.
    Die Inhaberin bzw. der Inhaber der Adresse wird stattdessen per E-Mail informiert.
- Einmal-Links (Bestätigung, Reset, Einladung) sind zufällig (256 Bit), zeitlich begrenzt und nur einmal verwendbar.
  In der Datenbank steht nur ihr Hash.

**Sitzungen**
- Das Session-Cookie ist `HttpOnly`, `SameSite=Lax` und unter HTTPS `Secure` mit `__Host-`-Präfix. In der Datenbank
  steht nur ein SHA-256-Hash des Tokens.
- Sitzungen laufen nach 30 Tagen bzw. nach 14 Tagen ohne Aktivität ab. Auf Wunsch meldet der Server schon nach kurzer Zeit ohne Eingabe ab, mit Warnung vorher; Abrufe im Hintergrund zählen nicht.
- Kennwortwechsel, Deaktivierung und Abmeldung beenden auch offene Live-Verbindungen.

**Web**
- Strenge Content-Security-Policy: nur eigene Skripte, keine Inline-Skripte, keine fremden Quellen, kein Einbetten in
  Frames. Einzige Ausnahme ist die Leseseite für eingebettete Boards, und nur für die Seiten, die die Administration erlaubt.
- Weitere Header: HSTS (unter HTTPS), `X-Frame-Options: DENY`, `X-Content-Type-Options`,
  `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, `Referrer-Policy`, `Permissions-Policy`
  (Mikrofon nur für die eigene Seite, für Rundgänge mit Ton; Kamera nur auf der Board-Seite und nur, wenn die Administration sie für Rundgänge erlaubt; kein Standort).
- CSRF-Schutz: Ändernde API-Aufrufe brauchen den Header `X-Vibeboard: 1`.
- Rechte werden auf dem Server geprüft, für die REST-API und den Echtzeitkanal – auch Kommentar-, Moderations- und
  Teamrechte. Gastzugänge lehnt jede Schnittstelle ab, die sie nicht ausdrücklich zulässt.
- Board-Elemente werden auf dem Server und beim Darstellen geprüft (Farb-Whitelist, Zahlen erzwungen, Bilder nur
  eingebettet). So lässt sich kein Markup oder Skript einschleusen.
- Links in E-Mails entstehen nur aus der konfigurierten öffentlichen Adresse oder aus Adressen dieses Rechners. Ein
  gefälschter `Host`-Header kann sie nicht umlenken.
- Timeouts gegen langsame Verbindungen (Slowloris), Größenlimits für Anfragen.

**Betrieb**
- Der Docker-Container der Anwendung läuft als normaler Benutzer mit schreibgeschütztem Dateisystem, ohne Linux-Capabilities
  und mit `no-new-privileges`.
- Ohne gesetztes Datenbank-Kennwort startet docker-compose nicht.
- Für den Betrieb im Internet gehört ein Reverse-Proxy mit HTTPS davor (z. B. Caddy, nginx, Traefik). Setze dann
  `TRUST_PROXY=1` und `PUBLIC_URL`.
- Der Reverse-Proxy muss große Uploads zulassen. **nginx lehnt ohne Angabe alles über 1 MB ab**, setze dort also immer `client_max_body_size 40m;`. Erhöhst du die Grenze für Ton und Video (Standard 25 MB) oder Dateianhänge, erhöhe auch diesen Wert und die Grenzen von ClamAV (`StreamMaxLength`, `MaxFileSize`). Rundgänge mit Kamerabild brauchen etwa 2,5 MB je Minute und bis zu 88 MB je Anfrage: Erlaube dafür `client_max_body_size 100m;` oder verkürze die Höchstdauer der Aufzeichnungen. Zum Hochladen braucht es eine Verbindung mit mindestens 1,3 Mbit/s.

### Echte IP-Adressen im Protokoll

Steht im Protokoll bei allen Zugriffen dieselbe private Adresse wie `172.20.0.1`, sieht vibeboard nicht die Adresse
der Nutzenden, sondern die des Docker-Netzes (Gateway). Das passiert, wenn

- ein **Reverse-Proxy auf dem Host** (nginx, Caddy, Apache) an `localhost:3000` weiterleitet – Docker reicht die
  Verbindung dann über seinen Hilfsprozess `docker-proxy` weiter, oder
- Nutzende per **IPv6** oder vom Server selbst zugreifen – auch das läuft über `docker-proxy`.

Abhilfe:

1. **Mit Reverse-Proxy (empfohlen):** Der Proxy muss die Kopfzeile `X-Forwarded-For` setzen (Caddy und Traefik tun das
   von selbst, bei nginx `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` und
   `proxy_set_header X-Forwarded-Proto $scheme;`). In der `.env` dann `TRUST_PROXY=1`.
   Wichtig: Der Port der Anwendung darf dann **nur für den Proxy** erreichbar sein, sonst könnten Aufrufer die
   Kopfzeile selbst setzen und eine falsche Adresse vortäuschen. Dazu in der `.env` `PORT=127.0.0.1:3000` setzen –
   docker-compose veröffentlicht den Port dann nur auf dem Host selbst.
2. **Ohne Reverse-Proxy:** Für IPv4-Zugriffe von außen sieht vibeboard die echte Adresse, wenn Docker den
   `docker-proxy` nicht benutzt: in `/etc/docker/daemon.json` `{ "userland-proxy": false }` eintragen und Docker neu
   starten. Für IPv6 muss das Docker-Netz IPv6 unterstützen, sonst bleibt nur der Reverse-Proxy.

Die Administration (Übersicht) zeigt einen Hinweis, wenn die eigene Anfrage mit einer Docker-Gateway-Adresse oder mit
`X-Forwarded-For`, aber ohne `TRUST_PROXY` ankommt.

## Datenhaltung und Datenschutz

Alle Daten liegen in der eigenen PostgreSQL-Datenbank:

| Tabelle | Inhalt |
|---------|--------|
| `users` | Konten mit Rolle, Status, Bestätigungszeitpunkt, Kennwort-Hash, Zwei-Faktor-Schlüssel, gehashten Wiederherstellungscodes |
| `sessions` | Anmeldesitzungen (Token-Hash, Gerät, IP-Adresse, letzte Aktivität) |
| `tokens` | Einmal-Links für Bestätigung, Einladung und Kennwort-Reset (nur als Hash) |
| `audit_log` | Sicherheitsprotokoll, 12 Monate aufbewahrt |
| `settings` | Einstellungen der Instanz, inklusive SMTP-Zugang |
| `boards`, `board_members`, `board_visits` | Boards, Freigaben, zuletzt geöffnete Boards (für „seit deinem letzten Besuch“) |
| `board_cleanup` | Zum Aufräumen angekündigte Boards, seit wann und welche Besitzer die Ankündigung bekamen |
| `elements` | Ein Datensatz pro Board-Element; Bilder werden verkleinert eingebettet |
| `board_versions` | Gesicherte Stände von Boards |
| `notifications` | Benachrichtigungen (Erwähnung, Antwort, Zuweisung), 90 Tage aufbewahrt |
| `board_activity` | Aktivitätsverlauf, zusammengefasst, 90 Tage bzw. höchstens 2000 Einträge je Board |
| `guest_links` | Gastlinks (nur als Hash) mit Rolle und Ablauf; Gastzugänge sind Konten mit der Rolle `guest` |
| `board_embeds` | Einbettungen eines Boards oder Frames (nur als Hash) mit Ablauf |
| `display_codes`, `board_displays` | Codes wartender und Kopplungen verbundener Displays (nur als Hash) mit Ablauf |
| `element_owners` | Welchem Gast eine Notiz gehört; wird mit dem Gastzugang gelöscht |
| `anon_deleted` | Gelöschte anonyme Notizen, damit Rückgängig sie auch nach einem Neustart anonym lässt |
| `server_secrets` | Vom Server erzeugtes Geheimnis zum Prüfen von Element-Kennungen; entsteht beim ersten Start |
| `shape_packs`, `shape_pack_icons` | Eigene Formenpakete: Name, Herkunft und Lizenzhinweis, bereinigte Zeichnungen (nie die hochgeladene Datei) |
| `own_shape_packs`, `own_shapes` | Eigene Formen von Personen und Teams: Name, Herkunft, bereinigte Zeichnungen |
| `tool_presets` | Voreinstellungen der Werkzeuge einer Person |
| `reviews`, `review_people`, `review_rounds`, `review_round_people` | Prüfungen, Prüfende und ihre Entscheidungen, frühere Runden mit Begründungen |
| `board_classes` | Vertraulichkeitsstufen: Name, Farbe, Rangfolge, Grenzen |
| `board_news` | Statusmeldungen der Boards mit verfassender Person |
| `teams`, `team_members`, `folders`, `folder_boards` | Teams, Mitgliedschaften, Ordner |
| `workspaces`, `workspace_sections`, `workspace_boards`, `workspace_members` | Arbeitsbereiche: Übersicht, Abschnitte, Mitglieder, Boards |
| `synced_areas` | Synchronisierte Kopien: welcher Ausschnitt welches Boards zu einer Kopie gehört, ohne Inhalte |
| `board_recordings` | Aufgezeichnete Rundgänge mit Zeitspur und optionaler Ton- oder Kameraspur |
| `team_invitations`, `pending_invites` | Offene Einladungen in Teams bzw. an Adressen ohne Konto (Adresse, Rolle, einladende Person; höchstens 30 Tage) |
| `team_domains`, `team_links`, `team_left` | E-Mail-Domains und Einladungslinks (nur als Hash) von Teams; wer ausgeschieden ist, damit niemand von selbst wieder aufgenommen wird |
| `board_files` | Dateianhänge (Inhalt, Name, Typ, Größe, PDF-Vorschau); ohne Verweis nach 7 Tagen entfernt |
| `board_polls` | Ergebnisse von Schnellumfragen (nur Gesamtergebnisse, keine Einzelstimmen) |
| `user_templates` | Eigene und Team-Vorlagen |
| `area_templates` | Vorlagen für ganze Bereiche (je mehrere Boards) |
| `template_links` | Vorlagenlinks von Boards (nur als Hash) mit Ablauf und Zahl der Kopien |
| `webhooks` | Chat-Anbindungen (Adresse, Format, Ereignisse, letzter Status) |
| `board_chat`, `board_chat_reactions`, `board_chat_reads` | Board-Chat: Nachrichten, Reaktionen, Lesestand je Person |
| `api_tokens` | Persönliche Zugriffstokens für die API (nur als Hash) mit Bezeichnung, Umfang, Ablauf und letzter Verwendung |
| `api_replays` | Wiederholte Anfragen an die API: Prüfsummen von Schlüssel und Inhalt sowie die Kennung des Angelegten; nach rund 24 Stunden entfernt |
| `board_favorites` | Welche Boards eine Person mit einem Stern markiert hat |
| `comment_images` | Bilder und Sprachnachrichten in Kommentaren; ohne Verweis nach 7 Tagen entfernt |
| `comment_follows` | Welchen Kommentar-Threads eine Person folgt |
| `comment_marks` | Threads, die eine Person angeheftet oder als ungelesen gemerkt hat |
| `user_avatars` | Profilbilder |
| `board_follows` | Wer Änderungen an welchem Board abonniert hat |
| `link_unlocks` | Wer das Kennwort eines geschützten Board-Links eingegeben hat, mit Zeitpunkt |
| `deleted_elements` | Gelöschte Elemente zum Wiederherstellen; Frist wie beim Papierkorb, höchstens 500 je Board |
| `slide_notes` | Sprechernotizen je Frame, lesbar nur für Personen, die das Board bearbeiten dürfen |
| `board_notes` | Notizen zum ganzen Board |
| `cloud_servers`, `cloud_accounts` | Von der Administration eingetragene Nextcloud- und WebDAV-Server und die Zugangsdaten jeder Person dafür, verschlüsselt mit `CREDENTIALS_KEY` |
| `cloud_revokes` | App-Kennwörter, die in der Nextcloud noch zu widerrufen sind, verschlüsselt; nach höchstens 7 Tagen entfernt |
| `unfinished_copies` | Kopien eines Ordners, der gerade dupliziert wird; Übriges legt der nächste Start in den Papierkorb |
| `announcements`, `announcement_teams`, `announcement_seen` | Ankündigungen der Administration, die Teams, für die sie gelten, und wer sie ausgeblendet hat |
| `due_told` | An welche fälligen Aufgaben jemand schon erinnert wurde (ohne Inhalte) |
| `legal_holds`, `legal_hold_boards`, `legal_archive` | Aufbewahrungen, die erfassten Boards und Kopien dessen, was dort inzwischen gelöscht wurde |

- Ausgehende Verbindungen gibt es nur zum konfigurierten Mailserver und, falls aktiviert, zur Pwned-Passwords-API und
  zu den von Nutzenden eingerichteten Webhooks und zu eingefügten Webadressen (Linkvorschau und Einfügen von Dateien, nur öffentliche Adressen) sowie zu Pixabay für die Bildsuche und zu den von der Administration eingetragenen Nextcloud- und WebDAV-Servern und dem dort eingetragenen KI-Dienst.
  Sind Hosts für eingebettete Inhalte erlaubt, verbindet sich der Browser direkt mit ihnen, aber erst nach einem Klick.
- Im Browser speichert vibeboard nur Ansichtseinstellungen (Zoom, eine Kopie des gewählten Erscheinungsbilds, Werkzeugoptionen) im `localStorage`;
  der Service Worker der installierbaren App hält Oberfläche und Skripte für den Offline-Fall vor (keine Board-Daten).
- Das Repository enthält keine Nutzerdaten: `data/`, `.env` und Datenbankdateien sind in `.gitignore` ausgeschlossen.

---

## Aktualisierung der Abhängigkeiten

Dependabot überwacht npm-Pakete, GitHub Actions und das Docker-Basis-Image. Sicherheitsupdates kommen sofort; andere Updates warten sieben Tage, damit manipulierte Veröffentlichungen vorher auffallen können. Patch- und Minor-Updates werden nach bestandener Prüfung automatisch übernommen, Major-Updates brauchen eine Durchsicht. Auf deinen Server gelangen Updates erst mit dem nächsten `git pull` und Neubau. Die übrigen Images holt `docker compose pull`. Sie folgen beweglichen Tags; wer einen Stand festhalten will, trägt den Digest ein (`name@sha256:…`).

## Anforderungen und Mitarbeit

- [docs/anforderungen](docs/anforderungen/README.md) beschreibt alle Funktionen als Anforderungen mit dauerhaften IDs
  und Akzeptanzkriterien.
- [CONTRIBUTING.md](CONTRIBUTING.md) legt fest, was bei jeder neuen Funktion dazugehört:
  - Anforderung ergänzen
  - Version erhöhen
  - CHANGELOG ergänzen
  - Migration plus Upgrade-Test

---

## Architektur

```
server.js              HTTP-Server, Seiten-Routing, Sicherheits-Header, CSRF-Schutz, Timeouts
lib/
  db.js                PostgreSQL-Pool, Schema-Migrationen
  auth.js              Kennwort-Hashes, Sessions, Einmal-Tokens, Zwei-Faktor-Tickets, Rate-Limits
  password.js          Kennwortrichtlinie (Länge, Listen, Muster, optional HIBP)
  email.js             E-Mail-Prüfung, Wegwerf-Domains, Sperr-/Erlaubnislisten
  totp.js              Zeitbasierte Einmalcodes (RFC 6238), Wiederherstellungscodes
  audit.js             Sicherheitsprotokoll
  audit-search.js      Sicherheitsprotokoll durchsuchen und als CSV-Datei ausgeben
  announcements.js     Ankündigungen der Administration
  version.js           Versionsverwaltung, automatisches Upgrade, Sicherung, Downgrade-Schutz
  virusscan.js         ClamAV-Anbindung (clamd), Dateityp-Prüfung
  uploads.js           Prüfrichtlinie für hochgeladene Dateien
  boards.js            Zugriffsrechte, Board-Cache, verzögertes Speichern, Echtzeit-Räume, Long-Polling,
                       privater Modus, Schätzrunden, Versionen, Moderation
  comments.js          Kommentar-Operationen (Autorschaft, Erwähnungen, Zuweisung)
  comment-images.js    Bilder und Sprachnachrichten in Kommentaren (Prüfung, Grenzen, Aufräumen)
  board-follows.js     Änderungen an Boards abonnieren und gebündelt melden
  comment-follows.js   Kommentar-Threads folgen
  comment-marks.js     Angeheftete und als ungelesen gemerkte Threads
  text-mentions.js     @Name in Elementen
  follow-next.js       Folgen über den Boardwechsel hinweg
  profiles.js          Profilbild und Kurzbeschreibung
  review-content.js    Geprüfter Inhalt: Fingerabdruck und Sperre
  notify.js            Benachrichtigungen (Glocke, live, E-Mail)
  activity.js          Aktivitätsverlauf (zusammengefasst)
  deleted-elements.js  Gelöschte Elemente aufbewahren und wiederherstellen
  link-policy.js       Vorgaben für Link-Freigaben: höchste Stufe, Ablauf ohne Nutzung
  slide-notes.js       Sprechernotizen zu Frames
  board-notes.js       Notizen zum ganzen Board
  search.js            Suche in den Inhalten aller zugänglichen Boards
  guests.js            Gastlinks und Gastzugänge
  embeds.js            Einbettungen: Verwalten und Inhalt für fremde Seiten
  displays.js          Boards auf Displays: Code, Kopplung, Prüfung bei jedem Abruf
  conference.js        Konferenzadresse eines Boards
  teams.js             Teams und Ordner
  workspaces.js, workspace-access.js  Arbeitsbereiche und ihre Wirkung auf die Rechte an Boards
  synced.js, synced-watch.js  Synchronisierte Kopien: Rechte und Inhalt je Person, Meldung bei Änderungen
  ai.js, ai-provider.js  KI-Funktionen: Rechte, Inhalt und Prüfung der Antwort; Abrufe an den eingetragenen Dienst
  team-join.js         Teams nach Domain und Einladungslinks für Teams
  board-bulk.js, board-info.js, folder-copy.js  Sammelaktionen, Beschreibung und Status, Ordner duplizieren
  template-links.js    Vorlagenlinks (eigene Kopie eines Boards per Link)
  area-templates.js, board-links.js, copy-jobs.js  Vorlagen für ganze Bereiche, Verweise zwischen Boards, lange Vorgänge
  template-package.js, template-package-worker.js  Vorlagenpakete ausgeben und einlesen
  side-process.js      Rechnen mit fremden Daten in einem eigenen Prozess mit Speicher- und Zeitgrenze
  send-stored.js, gate.js  Dateien stückweise ausliefern, gleichzeitige Vorgänge begrenzen
  budget.js            Vorrat an Arbeitsspeicher für Anfragen und Antworten, je Person und gesamt
  branding.js          Erscheinungsbild: Logo, Kopfzeile, Willkommenstext, Hilfe-Link
  recordings.js        Aufgezeichnete Rundgänge (webm.js: Kamerabild und Ton neu verpacken und kürzen)
  sanitize.js          Prüfung von Board-Elementen
  settings.js          Einstellungen der Instanz
  mail.js              E-Mail-Versand
  setup.js             Admin aus Umgebungsvariablen, Import alter Boards, Aufräumen
  routes/              REST-API: auth.js, boards.js, collab.js, admin.js, legal.js
  data/                Liste der Wegwerf-Domains und häufigen Kennwörter
scripts/test-upgrade.js  Upgrade-Test für Datenbank-Migrationen (npm run test:upgrade)
docs/anforderungen/      Anforderungsdokumente
public/
  auth.html            Anmelden, Registrieren, Bestätigen, Kennwort  → js/auth.js
  legal.html           Impressum, Datenschutzerklärung (öffentlich)  → js/legal.js, js/markdown.js
  index.html           Board-Übersicht                               → js/dashboard.js, js/notifications.js
  guest.html           Beitritt per Gastlink                         → js/guest.js
  join.html            Beitritt zu einem Team per Link               → js/join.js
  use.html             Kopie über einen Vorlagenlink                 → js/use.js
  embed.html           Eingebettetes Board, nur ansehen              → js/embed.js
  display.html         Board auf einem Display, nur ansehen          → js/display.js (Betrachter: board-viewer.js)
  board.html           Board-Editor                                  → js/main.js (core, ui, collab, render, sync, …)
                       teamwork.js (privater Modus, Schätzrunde), planning.js (Aufgaben, Versionen, CSV-Import),
                       moderation.js, activity.js, recording.js, recording-camera.js, notifications.js, banners.js (Arbeiten im Team),
                       diagram-parse.js / diagram-text.js (Diagramm aus Text), highlight.js (Code-Blöcke),
                       templates.js / templates-tech.js / templates-diagrams.js / template-kit.js (Vorlagen)
  admin.html           Administration                                → js/admin.js
```

**Echtzeit:**
- Jeder Client empfängt Änderungen über Server-Sent Events (`/api/boards/:id/events`) und sendet eigene Änderungen
  gebündelt per POST.
- Kommt über den Stream innerhalb von 4 Sekunden keine Begrüßung an, nutzt der Client Long-Polling
  (`/api/boards/:id/poll`). Zum Testen lässt sich das mit `?transport=poll` erzwingen.
- Der Server hält aktive Boards im Arbeitsspeicher, verteilt Änderungen sofort und schreibt sie gesammelt in die
  Datenbank.
- Ändern zwei Personen gleichzeitig verschiedene Eigenschaften desselben Elements, bleiben beide Änderungen. Bei derselben
  Eigenschaft gewinnt die letzte. Gemeinsam getippter Text wird zusammengeführt, Tabellen werden zellgenau
  abgeglichen, Kommentare über eigene Operationen (der Server ergänzt Autor und Zeitpunkt).

---

## Lizenz

vibeboard steht unter der [MIT-Lizenz](LICENSE).

Ausnahmen und Inhalte Dritter, Details in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md):

- **Business Model Canvas**: Adaption des „Business Model Canvas“ von Strategyzer AG (strategyzer.com), lizenziert unter
  [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).
- **Allgemeine Symbole**: [Tabler Icons](https://tabler.io/icons) von Paweł Kuna, npm-Paket `@tabler/icons` 3.50.0, [MIT-Lizenz](public/vendor/icons/LICENSE). Marken-Logos aus dem Satz sind nicht enthalten.
- **Kubernetes-Symbole**: [Kubernetes Icons Set](https://github.com/kubernetes/community/tree/main/icons) von The Kubernetes Authors, [Apache License 2.0](public/vendor/symbols/LICENSE-APACHE-2.0). Das Kubernetes-Logo ist nicht enthalten.
- **IT und Technik**: [IBM Carbon Icons](https://github.com/carbon-design-system/carbon/tree/main/packages/icons), npm-Paket `@carbon/icons` 11.91.0, [Apache License 2.0](public/vendor/symbols/LICENSE-APACHE-2.0). IBM-Produkte und Logos Dritter sind nicht enthalten.
- **Affinity**: [Netzwerksymbole](https://github.com/ecceman/affinity) von ecceman, gemeinfrei ([Unlicense](public/vendor/symbols/LICENSE-UNLICENSE)).
- **Red Hat**: [Red Hat Icons](https://github.com/RedHat-UX/red-hat-icons) 2.3.1 von Red Hat, Inc., [CC BY 4.0](public/vendor/symbols/LICENSE-CC-BY-4.0). Auswahl mit übersetzten Namen. Das Red-Hat-Logo ist nicht enthalten. vibeboard steht in keiner Verbindung zu Red Hat.
- **Cisco**: [Network Topology Icons](https://www.cisco.com/c/en/us/about/brand-center/network-topology-icons.html), © Cisco Systems, Inc. Sie dürfen unverändert und nur in Netzwerkplänen verwendet werden, siehe [Nutzungsbedingungen von Cisco](https://www.cisco.com/c/en/us/about/brand-center/copyright-use.html). Sie stehen nicht unter der MIT-Lizenz. vibeboard steht in keiner Verbindung zu Cisco.
- **Elektro- und Verfahrenstechnik**: für vibeboard gezeichnet nach IEC 60617 und ISO 10628-2, MIT wie vibeboard.
- **Lean Canvas**: Adaption des „Lean Canvas“ von Ash Maurya (leanstack.com), basierend auf dem Business Model Canvas,
  lizenziert unter [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).
- **Icons**: teilweise aus bzw. nach [Lucide](https://lucide.dev) (ISC) und [Feather](https://feathericons.com) (MIT).
- **Wegwerf-Domains**: [disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains) (CC0).
- **Häufige Kennwörter**: [SecLists](https://github.com/danielmiessler/SecLists) (MIT).

Erwähnte Produkt- und Methodennamen (z. B. Jira, Azure DevOps, Excel, Microsoft Teams, Slack, Mattermost, Rocket.Chat,
Matrix, Kubernetes, Mermaid, PlantUML, UML, BPMN, Nextcloud, Visio) gehören ihren jeweiligen Inhabern und dienen nur der Beschreibung; das bedeutet
keine Verbindung oder Billigung. vibeboard ist ein unabhängiges Open-Source-Projekt ohne Verbindung zu Vibe, Inc. oder
deren Produkten. Es gibt keine Gewährleistung; siehe [LICENSE](LICENSE).
