# 01 – Leinwand und Navigation

### REQ-CANVAS-001 Unendliche Leinwand
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Jedes Board ist eine unbegrenzte zweidimensionale Fläche, auf der Elemente an beliebigen Koordinaten liegen können.
- **Akzeptanzkriterien:**
  - Elemente können in alle Richtungen weit vom Ursprung entfernt platziert werden.
  - Geändert in 4.55.3: „Unbegrenzt“ heißt bis zu 1 Milliarde Einheiten in jede Richtung, bei 100 % also Bildpunkte. Breite und Höhe eines Elements
    enden bei 10 Millionen. Darüber hinaus lehnt der Server neue Werte mit einer Meldung ab. Was in älteren Boards weiter außen liegt, bleibt
    dort und lässt sich bewegen, gestalten und löschen.
  - Die Darstellung erfolgt vektorbasiert (SVG) und bleibt in jeder Zoomstufe scharf.

### REQ-CANVAS-002 Zoomen
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Die Ansicht lässt sich zwischen 1 % und 800 % zoomen.
- **Akzeptanzkriterien:**
  - Zoom per Mausrad oder Strg + Mausrad, per Strg +/−, über die Zoomleiste und per Pinch-Geste auf Touch-Geräten.
  - Der Punkt unter dem Mauszeiger bzw. der Gestenmitte bleibt beim Zoomen an Ort und Stelle.
  - Geändert in 4.17.0: Das Mausrad zoomt immer, das Wischen auf dem Trackpad verschiebt weiter. In den Ansichtseinstellungen lässt sich das Rad aufs Verschieben umstellen.
  - Strg+0 setzt auf 100 %, Umschalt+1 zeigt alle Inhalte, Umschalt+2 die Auswahl.
  - Die Zoomstufe wird in der Zoomleiste angezeigt und ist dort über ein Menü wählbar.
  - Geändert in 4.56.10: Strg + Mausrad zoomt auch über der Kontextleiste und der Minikarte das Board statt der ganzen Seite. Das Aufziehen auf dem Trackpad zoomt auch in Safari das Board, und ein Mausrad, das ganze Seiten meldet, bewegt eine Seite weit.

### REQ-CANVAS-003 Verschieben der Ansicht
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Die sichtbare Ansicht lässt sich verschieben.
- **Akzeptanzkriterien:**
  - Verschieben mit gehaltener Leertaste, Hand-Werkzeug, mittlerer Maustaste, Trackpad-Scrollen oder Umschalt + Mausrad (horizontal).
  - Geändert in 3.2.1: Verschieben mit der mittleren Maustaste fügt nichts ein (unter Linux löst der Mittelklick sonst das Einfügen der markierten Auswahl aus).
  - Wird die Leertaste losgelassen, während ein anderes Fenster aktiv ist, bleibt der Verschiebemodus nicht hängen.
  - Geändert in 4.17.0: Auch mit gedrückter rechter Maustaste, auch über Elementen. Ein Rechtsklick ohne Bewegung öffnet weiter das Kontextmenü, die mittlere Maustaste bleibt erhalten.
  - Geändert in 4.56.5: Leertaste und Ziehen verschiebt die Ansicht auch, nachdem ein Knopf mit der Maus angeklickt wurde.

### REQ-CANVAS-004 Minimap
- **Seit:** 1.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Eine verkleinerte Übersicht zeigt alle Inhalte und den sichtbaren Ausschnitt.
- **Akzeptanzkriterien:**
  - Klicken oder Ziehen in der Minimap verschiebt die Ansicht dorthin.
  - Die Minimap lässt sich ein- und ausblenden und funktioniert auch per Touch.

### REQ-CANVAS-005 Raster, Einrasten und Hilfslinien
- **Seit:** 1.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Ein Punktraster dient der Orientierung, optional rasten Elemente ein; beim Verschieben erscheinen Hilfslinien an Kanten und Mitten anderer Elemente.
- **Akzeptanzkriterien:**
  - Raster, Einrasten (20-px-Raster) und intelligente Hilfslinien sind in den Einstellungen einzeln schaltbar.
  - Mit gedrückter Strg-Taste werden Hilfslinien beim Ziehen vorübergehend ignoriert.
  - Geändert in 3.4.0:
    - Die Rastergröße ist wählbar (10, 20, 40 oder 50 px) und gilt für Anzeige, Einrasten und Pfeiltasten.
    - Hilfslinien berücksichtigen auch Tabellenlinien, gleiche Abstände und gleiche Größen (siehe [REQ-EDIT-002](03-bearbeiten.md)).

### REQ-CANVAS-006 Helles und dunkles Design
- **Seit:** 1.0.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Die Oberfläche kann hell oder dunkel dargestellt werden.
- **Akzeptanzkriterien:**
  - Die Wahl gilt für alle Seiten und bleibt im Browser gespeichert.
  - Geändert in 3.5.0: zusätzlich ein Neon-Design.
  - Geändert in 3.6.0: Das Neon-Design ist wieder entfernt. Wer es gewählt hatte, erhält automatisch das dunkle Design.
  - Geändert in 4.15.0: Automatische Farben richten sich im dunklen Design nach der obersten Fläche unter dem Inhalt (Frame, Notiz, Form, Karte, Tabelle), auch bei Formen ohne Füllung. Frame-Titel erreichen 4,5:1. Exporte bleiben schwarz auf weiß.
  - Geändert in 4.15.0: Einpassen und das Anspringen von Elementen lassen die festen Leisten frei.
  - Geändert in 4.15.0: Im hellen Design folgen automatische Farben und Frame-Titel ebenfalls der obersten Fläche: Auf dunklen Formen ist der Text hell.
  - Geändert in 4.56.0:
    - Zur Wahl stehen „Automatisch“ (Standard), „Hell“ und „Dunkel“. „Automatisch“ folgt der Einstellung des Systems, auch wenn sie sich bei offener Seite ändert.
    - Die Wahl steht im Benutzerprofil und gilt auf allen Geräten, der Browser merkt sich eine Kopie für den Seitenstart. Für Gäste und vor der Anmeldung gilt, was im Browser steht.
    - Das Design steht vor dem ersten Zeichnen fest: Mit dem in diesem Browser gemerkten Erscheinungsbild lädt keine Seite zuerst hell, auch nicht das Vortragsfenster. Wurde die Wahl auf einem anderen Gerät geändert, gilt sie, sobald das Profil geladen ist; nach der Anmeldung mit Kennwort schon auf der ersten Seite.
    - Kleine Hinweisseiten des Servers (etwa während eines Neustarts) folgen dem System.
    - Wer vorher das dunkle Design eingeschaltet hatte, behält es. Einbettungen und Displays bleiben hell.

### REQ-CANVAS-007 Ansicht merken
- **Seit:** 1.0.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Zoom und Position werden pro Board im Browser gespeichert und beim nächsten Öffnen wiederhergestellt.
- **Akzeptanzkriterien:**
  - Beim ersten Öffnen eines Boards werden alle Inhalte eingepasst angezeigt.
  - Geändert in 4.21.0: Hat das Board eine Startansicht, beginnt das erste Öffnen dort (REQ-CANVAS-009).

### REQ-CANVAS-008 Gliederung und gemerkte Ansichten
- **Seit:** 4.10.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Auf großen Boards helfen Überschriften und gemerkte Stellen, sich zurechtzufinden.
- **Akzeptanzkriterien:**
  - Das Frames-Panel listet Textelemente ab Schriftgröße 28 als Überschriften, von oben nach unten. Ein Klick springt dorthin. Texte, die einem Frame-Titel gleichen, entfallen.
  - Die aktuelle Ansicht lässt sich unter einem Namen merken, bis zu 30 je Board; gleicher Name ersetzt sie an ihrem Platz. Ein Klick oder Alt+1 bis Alt+9 springt zurück, in einer Präsentation wirkt Alt+Ziffer nicht. Gemerkte Ansichten lassen sich entfernen.
  - Unter Linux belegen Browser Alt+Ziffer mit dem Tabwechsel; ohne gemerkte Ansicht auf dieser Ziffer bleibt es dabei.
  - Gemerkte Ansichten liegen nur im eigenen Browser und werden nicht geteilt.
  - Überschriften und gemerkte Ansichten sind auch über die Befehlspalette erreichbar.
  - Geändert in 4.42.0: Überschriften mit gewählter Textart (REQ-ELEM-042) erscheinen nach Ebene eingerückt, unabhängig von ihrer Schriftgröße.

### REQ-CANVAS-009 Startansicht des Boards
- **Seit:** 4.21.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Wer ein Board zum ersten Mal öffnet, landet an einer festgelegten Stelle statt vor dem ganzen Board.
- **Akzeptanzkriterien:**
  - Boardmenü „Startansicht“: „Aktuellen Ausschnitt als Startansicht“, bei einem gewählten Frame „Gewählten Frame als
    Startansicht“, „Startansicht entfernen“ und für alle „Zur Startansicht“. Das Kontextmenü eines Frames bietet dasselbe, das
    Panel „Frames“ nennt den gewählten Frame.
  - Festlegen und entfernen dürfen Besitzer und Bearbeitende, nicht während einer Bearbeitungssperre der Moderation. Der Server
    prüft das Recht, den Frame (vorhanden, sichtbar, nicht privat, keine Themengruppe) und die Zahlen des Ausschnitts;
    Ungültiges ändert nichts.
  - Sie gilt beim ersten Öffnen in einem Browser, der für das Board noch keine eigene Ansicht hat, auch für Gäste. Eine eigene
    gemerkte Ansicht, ein Direktlink auf ein Element und eine laufende Präsentation für alle haben Vorrang.
  - Ist der Frame gelöscht oder für die Person nicht sichtbar, wird wie bisher der ganze Inhalt eingepasst.
  - Gespeichert wird sie bei den übrigen boardweiten Einstellungen (`boards.session`, Feld `startView`). Eine Kopie des Boards
    übernimmt sie, das Wiederherstellen einer Version ändert sie nicht.
  - Geändert in 4.48.0: Besitzer können stattdessen eine Ansicht oder einen Fokus festlegen, die bei jedem Öffnen gelten ([REQ-CANVAS-015](#req-canvas-015-standardansicht-und-fokusmodus)).

### REQ-CANVAS-010 Ebenen
- **Seit:** 4.33.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Auf vollen Boards lassen sich Inhalte in benannte Ebenen sortieren, sperren und in der eigenen Ansicht ausblenden.
- **Akzeptanzkriterien:**
  - Das Panel „Ebenen“ im Boardmenü legt höchstens 30 Ebenen an, benennt, ordnet, sperrt und löscht sie. Unter ihnen liegt immer die Grundebene. Name, Reihenfolge und Sperre gelten für alle; ändern darf sie, wer das Board bearbeiten darf, nicht aber während einer Bearbeitungssperre.
  - **Ausblenden gilt nur für die eigene Ansicht** und wird im Browser je Board gemerkt. Es ist **kein Zugriffsschutz**: Der Inhalt wird weiter an alle übertragen, die das Board öffnen dürfen. Das Panel sagt das. Um etwas zu verbergen, gibt es verborgene Bereiche.
  - Verbinder und Kommentare an einem ausgeblendeten Element sind mit ausgeblendet. Exporte zeigen, was die eigene Ansicht zeigt; die JSON-Datei enthält alles. Springt die Suche zu einem Treffer auf einer ausgeblendeten Ebene, wird sie eingeblendet.
  - Die Reihenfolge der Ebenen bestimmt, was vorn liegt; „Nach vorn“ und „Nach hinten“ wirken innerhalb der Ebene. Frames liegen immer hinter den Inhalten, Kommentare immer davor und gehören zu keiner Ebene.
  - „Auf Ebene verschieben“ im Kontextmenü und im Panel verlegt die Auswahl. Neues entsteht auf der im Panel gewählten Ebene, aber nie auf einer gesperrten.
  - Auf gesperrten Ebenen lässt sich nichts ändern, löschen, dorthin oder von dort weg verschieben. Der Server lehnt das für alle ab, auch über die API (409 `locked`) und bei Gästen mit Beiträgen. Entsperren darf, wer bearbeiten darf. Verbinder verschwinden mit dem Element, an dem sie hängen, aber nur, wenn es wirklich gelöscht ist.
  - Eine Version, die auf einer gesperrten Ebene vom aktuellen Stand abweicht, lässt sich erst nach dem Entsperren wiederherstellen.
  - Der Abgleich mit Tickets lässt Karten auf gesperrten Ebenen aus, weist darauf hin und holt beide Richtungen nach dem Entsperren nach.
  - „Frame samt Inhalt löschen“ lässt Inhalte gesperrter Ebenen stehen und fragt nach, wenn Inhalte ausgeblendeter Ebenen dabei sind.
  - Bewusste Ausnahmen von der Sperre: Gelöschtes kommt aus dem Verlauf auf seine Ebene zurück, auch wenn sie inzwischen gesperrt ist. Aufdecken nach dem privaten Modus zeigt auch Beiträge auf gesperrten Ebenen. Reaktionen, Stimmen und Kommentare bleiben dort möglich. Das Löschen eines Kartenfelds nimmt seine Werte auch dort (REQ-PROJ-011).
  - Beim Löschen einer Ebene bleiben ihre Inhalte erhalten und liegen in der Grundebene, auch wenn die Ebene gesperrt oder ausgeblendet war.
  - Kopien des Boards und JSON-Dateien nehmen die Ebenen mit. In andere Boards Eingefügtes liegt dort in der Grundebene oder auf der gewählten Ebene.

### REQ-CANVAS-011 Bereich vergrößern
- **Seit:** 4.38.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Ein Werkzeug zoomt auf einen aufgezogenen Bereich.
- **Akzeptanzkriterien:**
  - Das Werkzeug (Taste Z) steht allen offen, auch wer nur ansieht. Ein aufgezogenes Rechteck füllt danach die Ansicht, höchstens bis zur größten Zoomstufe.
  - Ein Klick zoomt an dieser Stelle heran, mit Umschalt oder Alt heraus. Enter und Umschalt+Enter zoomen ohne Maus um die Mitte.
  - Das Werkzeug bleibt aktiv, bis ein anderes gewählt oder Esc gedrückt wird, auch beim Ansehen. Ein Doppelklick zoomt zweimal und öffnet nichts. Am Board ändert es nichts.

### REQ-CANVAS-012 Hintergrundfarbe des Boards
- **Seit:** 4.38.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Ein Board bekommt eine eigene Hintergrundfarbe, die alle sehen.
- **Akzeptanzkriterien:**
  - „Hintergrundfarbe …“ im Boardmenü legt die Farbe fest, „Zurück zum Standard“ entfernt sie. Sie erscheint bei allen sofort. Die Meldung danach bietet „Rückgängig“ an; der Verlauf für Strg+Z enthält die Farbe nicht.
  - Ändern dürfen sie Besitzer und Bearbeitende. Der Server prüft Rolle, Bearbeitungssperre der Moderation und Archiv und nimmt nur Farben der Form `#rrggbb` an.
  - Raster, Frametitel und automatische Farben von Text, Linien und Symbolen richten sich nach der Farbe. Automatische Schrift direkt auf der Fläche hat mindestens einen Kontrast von 4,5 : 1. Selbst gewählte Farben bleiben. Der Auswahlrahmen bekommt auf ähnlichem Blau einen Saum.
  - Die Farbe gilt im hellen und dunklen Design, in Präsentation, Einbettung und Vorschaubild, in PNG, PDF, SVG und im Bild der Zwischenablage. In PowerPoint gilt sie für die Folie eines Boards ohne Frames, in Visio liegt sie als unterste Fläche auf dem Blatt.
  - Duplikate, Kopien aus Versionen und die JSON-Datei enthalten sie. Ein Import übernimmt sie nur auf ein leeres Board ohne eigene Farbe. Vorlagen enthalten sie nicht, und das Wiederherstellen einer Version ändert sie nicht.
  - Boards ohne eigene Farbe sehen aus wie vorher.

### REQ-CANVAS-013 Elemente am Bildschirmrand anheften
- **Seit:** 4.45.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Wichtige Elemente bleiben als Miniatur am Bildschirmrand sichtbar, während man sich auf dem Board bewegt.
- **Akzeptanzkriterien:**
  - „Am Bildschirmrand anheften“ und „Vom Bildschirmrand lösen“ stehen im Kontextmenü, auch für mehrere Elemente. Kommentare und Verbindungen lassen sich nicht anheften. Höchstens 12 Elemente je Board.
  - Ein Klick auf die Miniatur wählt das Original aus und zeigt es. Eingeklappte Äste klappen dabei auf. Frames zeigen ihren Inhalt. Die Miniatur folgt Änderungen des Originals.
  - Die Leiste liegt rechts, unten, links oder oben und lässt sich einklappen. In der Präsentation fehlt sie.
  - Die Auswahl gilt nur für diese Person in diesem Browser und wird nicht an den Server gesendet.
  - Gezeigt wird nur, was das Board dieser Person gerade zeigt: Private Notizen anderer, verborgene Bereiche, ausgeblendete Ebenen, eingeklappte Äste und gelöschte Elemente erscheinen nicht.

### REQ-CANVAS-014 Gliederung der Frames
- **Seit:** 4.45.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Das Panel „Frames“ zeigt Frames in Frames als Unterabschnitte.
- **Akzeptanzkriterien:**
  - Liegt ein Frame ganz in einem größeren, ist er dessen Unterabschnitt. Übergeordnet ist jeweils der kleinste umschließende Frame. Es gibt dafür kein eigenes Feld: Verschieben ändert die Gliederung.
  - Abschnitte mit Unterabschnitten lassen sich ein- und ausklappen. Die Nummern bleiben die der Folien. „Nach oben“ und „Nach unten“ tauschen mit dem Nachbarn derselben Ebene. Der ganze Abschnitt samt Unterabschnitten wandert mit.
  - Ab zwei Frames gibt es ein Suchfeld (Titel, ohne Rücksicht auf Groß- und Kleinschreibung und Akzente) und einen Filter nach Status und, für Bearbeitende, nach ausgeblendeten Folien. Über einem Treffer bleiben seine Abschnitte blass stehen.
  - Mehrere Abschnitte wählt man mit Kästchen, Strg-Klick, Umschalt-Klick oder „Alle auswählen“ (nur Treffer). Danach gelten alle Aktionen für mehrere Elemente.
  - Verborgene Frames erscheinen wie bisher nur bei denen, die sie sehen dürfen.

### REQ-CANVAS-015 Standardansicht und Fokusmodus
- **Seit:** 4.48.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Wer das Board verwaltet, legt fest, womit es sich öffnet: Leinwand, Ausschnitt, Frame, Kanban, Zeitleiste, Matrix oder Gliederung.
- **Akzeptanzkriterien:**
  - Frame, Kanban, Zeitleiste und Matrix gibt es wahlweise im Fokusmodus: Das Board zeigt dann nur diesen Inhalt, bis die Person „Ganzes Board öffnen“ wählt.
  - Der Fokus ist eine Anzeige und kein Zugriffsschutz. Wer Zugriff hat, kann alles Übrige weiterhin sehen und abrufen. Der Dialog sagt das ausdrücklich. Zum Verbergen dienen private Notizen und verborgene Bereiche.
  - Ansichten und Fokus legen nur Besitzer fest, der Server prüft es. Bearbeitende dürfen wie bisher einen Frame oder Ausschnitt ohne Fokus festlegen, eine Festlegung der Besitzer aber weder ändern noch aufheben.
  - Ansichten und Fokus gelten bei jedem Öffnen, Frame und Ausschnitt ohne Fokus nur beim ersten. Ein Direktlink auf ein Element, eine laufende Präsentation und Gruppenarbeit haben Vorrang.
  - In Frage kommen nur Frames, die alle sehen dürfen. Ist der Frame später gelöscht oder für die Person nicht sichtbar, erhält ihr Browser auch seine Kennung nicht: Das Board öffnet normal, ohne Hinweis auf den Grund.
