# 02 – Board-Elemente

### REQ-ELEM-001 Notizen
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Farbige Notizzettel mit Text.
- **Akzeptanzkriterien:**
  - 16 Farben; die Textfarbe passt sich automatisch für ausreichenden Kontrast an.
  - Geändert in 3.5.0: Text in Notizen, Formen und Textfeldern kann zusätzlich unterstrichen und durchgestrichen werden; Notizen und Formen haben eine senkrechte Ausrichtung (oben/Mitte/unten).
  - Die Schriftgröße passt sich automatisch an (ohne Wörter zu zerteilen, sofern möglich) oder wird fest eingestellt.
  - Optional wird der Name der Person angezeigt, die die Notiz erstellt hat.
  - Anlegen per Werkzeug (N), Doppelklick auf eine freie Fläche oder Kontextmenü.
  - Geändert in 4.12.0: Passt Text in der gewählten Größe nicht in Notiz oder Form, wird er so weit verkleinert, dass er hineinpasst. Die gewählte Größe bleibt gespeichert und gilt wieder, sobald der Text passt.
  - Geändert in 4.16.0: Die Schriftgröße liegt für alle Elemente zwischen 1 und 128. Der Server begrenzt neue Werte, die Darstellung klemmt ältere, gespeicherte Daten bleiben unverändert, bis das Element sich ändert. Text wächst beim Ziehen an der Ecke höchstens bis 128.

### REQ-ELEM-002 Text
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Freie Textfelder mit Formatierung.
- **Akzeptanzkriterien:**
  - Schriftgröße, Farbe, fett, kursiv, Ausrichtung und Hintergrundfarbe sind einstellbar.
  - Die Höhe passt sich dem Text an; leere Textfelder werden beim Verlassen entfernt.

### REQ-ELEM-003 Formen
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Geometrische Formen mit optionalem Text.
- **Akzeptanzkriterien:**
  - Verfügbar: Rechteck, abgerundet, Ellipse, Raute, Dreieck, Sechseck, Parallelogramm, Trapez, Stern, Pille, Zylinder, Blockpfeil, Sprechblase, Kreuz, Dokument, Wolke.
  - Füllung, Rahmenfarbe, Rahmenstärke, Strichart (durchgezogen, gestrichelt, gepunktet), Textfarbe, Schriftgröße, fett und Ausrichtung sind einstellbar.
  - Die Form kann nachträglich gewechselt werden.
  - Geändert in 3.2.0: zusätzliche Formen für Flussdiagramme, UML und IT-Architektur – Unterprozess, Verzögerung, Notiz, Paket, Komponente, Akteur, Server, Warteschlange, Container, Browser/UI, Endgerät, Firewall. Die Formenauswahl ist in die Gruppen „Grundformen“, „Flussdiagramm & UML“ und „Software & IT“ gegliedert. Alle Formen sind eigene Zeichnungen (keine Symbole Dritter).
  - Geändert in 3.6.0 – weitere Formen in sieben Gruppen:
    - Flussdiagramm: mehrere Dokumente, manuelle Eingabe, manuelle Tätigkeit, Anzeige, interner Speicher, Verweis auf andere Seite.
    - UML: Klasse (Abschnitte für Name, Attribute und Operationen werden durch eine Zeile „--“ getrennt; der Name steht fett und mittig, Stereotypen wie «interface» darüber), Knoten (Verteilung), Start- und Endzustand, Gabelung/Vereinigung, Signal senden und empfangen.
    - BPMN: Start-, Zwischen- und Endereignis, exklusives, paralleles und inklusives Gateway.
    - Netzwerk & Rechenzentrum: Router, Switch, Load Balancer, WLAN-Access-Point, Internet, Serverschrank, Speichersystem, Arbeitsplatz-PC, Smartphone/Tablet, Benutzergruppe.
    - Software & IT: zusätzlich Dienst/Konfiguration und Sicherheit/Zugriffsschutz.
    - Container-Plattform (z. B. Kubernetes): Pod, Deployment/ReplicaSet, Service, Ingress, Knoten (Node), ConfigMap, Secret, Volume.
    - Symbole (Router, Pod, …) behalten ihr Seitenverhältnis; die Beschriftung steht darunter. Bei kleinen Formen (Ereignisse, Gateways, Start/Ende, Gabelung) steht sie unter der Form.
    - Neue Formen erhalten eine passende Standardgröße. Legt man eine Form mit Beschriftung außerhalb im dunklen Design an, ist die Beschriftung hell.
    - Alle Symbole sind eigene, allgemeine Zeichnungen. Herstellersymbole (z. B. von Cisco), Logos und die Gestaltung fremder Symbolsätze (z. B. das Siebeneck der Kubernetes-Symbole) werden nicht verwendet.
  - Geändert in 4.18.0: Der Katalog wächst auf 146 Formen in elf Paketen. Neu sind weitere Grundformen (Fünfeck, Achteck, runde Sprechblase, Doppelpfeil, Linkspfeil, geschweifte Klammern, Chevron, Pfeilfähnchen, Prozess mit Seitenbalken, Wolkenvarianten, Rechteck mit Eckenschnitt), das vollständige Flussdiagramm nach ISO 5807, BPMN (Ereignisse je Art mit Nachricht, Zeit, Fehler, Signal und Abbruch, Aufgabentypen, Teilprozess, weitere Gateways, Datenobjekt, Datenspeicher, Pool, Lane), UML (Schnittstelle, Objekt, Lebenslinie, Aktivierung, Fragment), ERD, Data Flow, Value Stream und Architektur. Jede Form hat Textbereich und Andockpunkte; BPMN-Ereignisse zeigen ihre Art an der Kontur. Eine unbekannte Form erscheint als Rechteck mit ihrem Text, ihr Name bleibt am Element erhalten. Der Formname ist auf dem Server auf Buchstaben, Ziffern, `_` und `-` begrenzt. Siehe REQ-ELEM-022 und REQ-ADMIN-012.
  - Geändert in 4.44.0: Der Katalog umfasst 169 Formen in zwölf Paketen, neu ist das Paket „Wireframe (Oberflächen)“ (REQ-ELEM-046).
  - Geändert in 4.18.0: Alle neuen Formen sind eigene Zeichnungen aus allgemeiner Geometrie und offenen Notationen.

### REQ-ELEM-004 Verbindungen
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Linien und Pfeile zwischen Elementen oder freien Punkten.
- **Akzeptanzkriterien:**
  - Verlauf gerade, gewinkelt oder als Kurve; Pfeilspitzen an Anfang und/oder Ende; Farbe, Stärke, Strichart, Beschriftung.
  - Mit Elementen verbundene Enden folgen den Elementen beim Verschieben.
  - Endpunkte lassen sich an andere Elemente umhängen.
  - Werden verbundene Elemente gelöscht (auch per Rückgängig), werden die Verbindungen mit entfernt; verwaiste Verbindungen werden nicht dargestellt.
  - Geändert in 3.3.0 – Andocken:
    - Ein Ende lässt sich an jeder Stelle des Umrisses andocken, auch bei Ellipsen und Rauten (der Punkt liegt auf dem tatsächlichen Umriss).
    - Nahe einer Seitenmitte rastet es dort ein. Wird es im Inneren einer Form losgelassen, dockt es automatisch an der jeweils günstigsten Seite an.
    - Beim Ziehen zeigen Markierungen, wo das Ende andocken wird.
    - Feste Andockpunkte bleiben beim Verschieben und Vergrößern relativ zur Form erhalten.
  - Geändert in 3.3.0 – Verlauf:
    - Eine angedockte Linie anfassen und ziehen biegt sie (Knickpunkt). An jedem Abschnitt der ausgewählten Linie fügt ein Griff weitere Knickpunkte ein.
    - Knickpunkte lassen sich verschieben (mit Einrasten waagerecht/senkrecht zu den Nachbarpunkten) und per Doppelklick entfernen. Das gilt für Kurven, gewinkelte und gerade Linien.
    - Knickpunkte wandern mit, wenn beide verbundenen Elemente gemeinsam verschoben werden.
  - Geändert in 3.3.0 – Beschriftung, Linienenden, Menü:
    - Die Beschriftung lässt sich entlang der Linie verschieben.
    - Linienenden sind getrennt für Anfang und Ende wählbar: ohne, Pfeil, Pfeil offen, Dreieck hohl, Raute, Raute gefüllt, Kreis, Querstrich, Krähenfuß (z. B. für ER-Diagramme).
    - Das Menü „Verlauf & Andocken“ bietet: Knickpunkte entfernen, Beschriftung mittig, Richtung umkehren, beide Enden automatisch andocken.
  - Geändert in 4.44.0: Ist die Linienfarbe auf dem Feld der Beschriftung nicht lesbar (unter 3 : 1), erscheint die Beschriftung schwarz oder weiß, auch in Exporten.
  - Geändert in 4.56.1: Auch an Sprechblasen, Wolke, Paket und Dokument enden Linien auf der gezeichneten Form statt auf ihrem Rahmen.
  - Geändert in 4.56.5: Ein Klick auf „+“ knickt die Linie nicht, der Knickpunkt entsteht erst beim Ziehen.

### REQ-ELEM-005 Quick Connect
- **Seit:** 1.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** An einem ausgewählten Element erscheinen vier Punkte, mit denen sich schnell verbundene Elemente erzeugen lassen.
- **Akzeptanzkriterien:**
  - Klick auf einen Punkt erzeugt eine Kopie in dieser Richtung inklusive Verbindung und startet die Texteingabe.
  - Ziehen auf ein anderes Element verbindet die beiden; Ziehen auf eine freie Fläche erzeugt dort ein neues verbundenes Element.
  - Geändert in 4.15.0: Eine per Griffpunkt angelegte Notiz, die leer bleibt, verschwindet samt Linie ohne Eintrag im Verlauf. Die Ansicht folgt, wenn sie nicht ganz im Fenster liegt.
  - Geändert in 4.56.3: Reaktionen und die Rückseite einer Wendekarte gehen nicht auf die Kopie über.

### REQ-ELEM-006 Freihandzeichnen
- **Seit:** 1.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Stift, Textmarker und Radierer.
- **Akzeptanzkriterien:**
  - Stift mit 8 Farben und 5 Stärken; Textmarker halbtransparent; Radierer entfernt Freihandstriche.
  - Striche werden geglättet dargestellt.
  - Geändert in 4.30.0: Der Radierer entfernt wahlweise nur Teile eines Strichs, siehe REQ-ELEM-032.
  - Geändert in 4.55.3: Ein Strich hat höchstens 50.000 Punkte. Ein längerer Zug wird beim Loslassen zu mehreren Strichen, die aneinander anschließen.

### REQ-ELEM-007 Frames
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Benannte Bereiche, die Inhalte gruppieren und als Präsentationsfolien dienen.
- **Akzeptanzkriterien:**
  - Formatvorlagen 16:9, 4:3, A4 hoch/quer, Quadrat, Smartphone.
  - Beim Verschieben eines Frames wandern die darin liegenden Elemente mit.
  - Ein Frame wird über seinen Titel ausgewählt; Ziehen in einer leeren Frame-Fläche erzeugt einen Auswahlrahmen.
  - Reihenfolge und Navigation über das Frames-Panel.
  - Geändert in 4.15.0: Jeder neue Frame steht in der Reihenfolge hinten, auch in Vorlagen-Boards, deren Frames vorher nach ihrer Lage durchnummeriert werden. Liste, Präsentation und Export verwenden dieselbe Reihenfolge. Titel-Nummern sind eindeutig, eine Kopie steht direkt hinter dem Original. „+ Frame“ im Panel setzt den Frame mit Abstand rechts neben den letzten.
  - Geändert in 4.38.0: Weitere Formate sind Letter und Tablet (hoch und quer), Desktop und eine freie Größe. Das aktuelle Format ist markiert.
  - Geändert in 4.56.1: Zum Inhalt eines Frames gehören Linien, deren Enden jeweils an seinem Inhalt hängen oder frei im Frame liegen. Das gilt gleich für Verschieben, Kopieren, Vorschau, Farbschema und PowerPoint. Führt eine Linie aus dem Frame hinaus, gehört sie nicht dazu.
  - Geändert in 4.56.6: Kopien von einem anderen Board, Importe und eigene Vorlagen behalten die Reihenfolge ihrer Folien und stehen hinter den vorhandenen.

### REQ-ELEM-008 Karten (Aufgaben)
- **Seit:** 1.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Aufgabenkarten mit strukturierten Angaben.
- **Akzeptanzkriterien:**
  - Titel, Beschreibung, Zuständigkeit (mit Vorschlägen aus bekannten Namen), Fälligkeitsdatum, Status und Farbe.
  - Überfällige Termine werden rot dargestellt.
  - Geändert in 3.2.0: zusätzlich Schlüssel/Ticketnummer (z. B. „VB-42“), Priorität (Kritisch, Hoch, Mittel, Niedrig – auch über die Kontextleiste), Story Points und bis zu 8 Labels. Alle Angaben erscheinen auf der Karte, ohne sich zu überlappen.
  - Karten bilden die Aufgaben des Boards (Aufgaben-Panel, „Meine Aufgaben“, siehe [16](16-projektarbeit.md)).
  - Geändert in 4.16.0: Das Karten-Werkzeug legt die Karte an, der Titel entsteht direkt auf der Karte wie der Text einer Notiz, auch beim gemeinsamen Tippen. Enter oder Esc beendet die Eingabe, Tab legt die nächste Karte an. Details stehen unter „Karte bearbeiten“. Der Dialog öffnet sich nicht mehr von selbst.
  - Geändert in 4.16.0: Bleibt der Titel einer neuen Karte leer, verschwindet sie ohne Eintrag im Verlauf. Sie bleibt, wenn jemand sie inzwischen geändert oder mit Linie, Kommentar oder Abhängigkeit genutzt hat.
  - Geändert in 4.16.0: Wer bei offener Schnelleingabe „Karte bearbeiten“ wählt, speichert den Titel aus dem Dialog wie Getipptes, Speichern beendet die Eingabe.
  - Geändert in 4.15.0: Beim Öffnen einer neuen Karte ist der Titel markiert. Bricht man sie unverändert ab (Esc, Abbrechen, Schließen), verschwindet sie ohne Eintrag im Verlauf. Das Statusfeld bietet die Spalten und vorhandenen Status an und gleicht die Schreibweise an eine vorhandene an; eine Änderung nimmt die Karte auf dem Board in die passende Spalte mit.
  - Geändert in 4.28.0: Eine Karte hat bis zu drei Zuständige, siehe [REQ-PROJ-010](16-projektarbeit.md).
  - Geändert in 4.56.7: Wird die Karte gesperrt oder gelöscht, während ihr Dialog offen ist, sagt das eine Meldung beim Speichern, und der Dialog bleibt mit der Eingabe offen. Dasselbe gilt für Maßnahmen und interaktive Sticker.

### REQ-ELEM-009 Tabellen
- **Seit:** 1.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Einfache Tabellen mit bearbeitbaren Zellen.
- **Akzeptanzkriterien:**
  - Zeilen und Spalten hinzufügen und entfernen, Kopfzeile ein/aus, Schriftgröße.
  - Doppelklick bearbeitet eine Zelle; Tab/Umschalt+Tab springt zur nächsten/vorigen Zelle.
  - Entfernt jemand anderes die gerade bearbeitete Zeile, endet die Bearbeitung ohne Fehler.
  - Geändert in 3.5.0 – Zellauswahl:
    - Ein Klick in die ausgewählte Tabelle wählt eine Zelle; Umschalt-Klick oder Umschalt+Pfeil wählt einen Bereich.
    - Die Kontextleiste zeigt die Auswahl an („Zelle B2“, „A1:C3“, „Ganze Tabelle“).
    - Pfeiltasten bewegen die Auswahl; Enter oder F2 bearbeitet, Tippen überschreibt die Zelle, Entf leert, Esc hebt die Zellauswahl auf.
  - Geändert in 3.5.0 – Formatierung je Zelle: fett, kursiv, unterstrichen, durchgestrichen, Ausrichtung waagerecht (links/Mitte/rechts) und senkrecht (oben/Mitte/unten), Schriftgröße, Textfarbe, Zellenfarbe. Ohne Zellauswahl gilt sie für die ganze Tabelle. Der Editor zeigt die Formatierung der bearbeiteten Zelle.
  - Geändert in 3.5.0 – Zeilen, Spalten, Linien:
    - Zeilen und Spalten lassen sich an der Auswahl einfügen (oberhalb/unterhalb, links/rechts) und löschen, auch mehrere; Inhalte und Formate der übrigen Zellen bleiben erhalten.
    - Inhalt leeren, Formatierung entfernen, Spaltenbreiten bzw. Zeilenhöhen angleichen.
  - Geändert in 4.11.4: Enter übernimmt die Eingabe und geht eine Zeile tiefer, Umschalt+Enter macht einen Zeilenumbruch. Zu lange Zellen werden gekürzt angezeigt.
  - Geändert in 4.9.0: Beim Einfügen und Löschen von Zeilen und Spalten passen sich Bezüge in Formeln an ([REQ-ELEM-021](#req-elem-021-formeln-in-tabellen)).
    - Farben von Kopfzeile und Linien sind wählbar.
    - Spaltenbreiten und Zeilenhöhen lassen sich durch Ziehen an den inneren Linien ändern; beim Vergrößern der Tabelle bleiben die Verhältnisse erhalten.
  - Formate, Breiten und Höhen werden auf dem Server geprüft (nur bekannte Werte, gültige Farben).
  - Geändert in 3.5.0 – gemeinsames Bearbeiten:
    - Zellinhalte und -formate werden zellgenau übertragen. Bearbeiten oder formatieren zwei Personen gleichzeitig verschiedene Zellen, bleiben beide Änderungen erhalten, und alle sehen denselben Stand.
    - Fügt jemand Zeilen oder Spalten ein oder löscht sie, während eine andere Person eine Zelle bearbeitet oder ausgewählt hat, wandern Bearbeitung und Auswahl mit der Zelle mit. Wurde die Zelle gelöscht, endet die Bearbeitung.
    - Rückgängig nimmt nur die eigenen Zelländerungen zurück, nicht die anderer Personen.
  - Geändert in 4.12.0: Strg+C, Strg+X und Strg+V gelten bei ausgewählten Zellen für diese Zellen. Andere Programme erhalten die sichtbaren Werte als Tabellentext; Tabellentext aus Excel lässt sich einfügen; ein einzelner Wert füllt eine größere Auswahl. Innerhalb von vibeboard bleiben Formeln erhalten, und ihre Bezüge wandern mit (mit $ festgehaltene bleiben). Ohne Zellauswahl gilt Kopieren weiter für die ganze Tabelle.
  - Geändert in 4.28.0: Zellen lassen sich verbinden, siehe [REQ-ELEM-031](#req-elem-031-tabellenzellen-verbinden).
  - Geändert in 4.70.0: Zeilen lassen sich ordnen, filtern und gruppieren, siehe [REQ-ELEM-052](#req-elem-052-tabellenzeilen-ordnen-filtern-und-gruppieren).
  - Geändert in 4.55.5: Hat die Tabelle schon 200 Zeilen oder 50 Spalten, sagt eine Meldung das, statt dass Einfügen und Auswerten nichts tun.
  - Geändert in 4.56.5: Zellen aus Tabellenprogrammen kommen als Text an, auch wenn das Programm ein Bild davon mitliefert. In einer gewählten Zelle gehört jedes getippte Zeichen der Zelle, auch „/“ und „?“.
  - Geändert in 4.56.7: Löscht jemand anderes Zeilen oder Spalten einer Zellauswahl, schrumpft sie auf den Rest. Bleibt nichts übrig, ist auch die Tabelle nicht mehr gewählt, und eine Meldung sagt warum.

### REQ-ELEM-010 Mindmaps
- **Seit:** 1.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Hierarchische Knoten mit automatischer Platzierung und Verbindung.
- **Akzeptanzkriterien:**
  - Tab erzeugt einen Unterknoten, Enter (beim Tippen) bzw. Umschalt+Enter einen Geschwisterknoten.
  - Geändert in 4.8.0: Neue Knoten, die leer bleiben, verschwinden beim Beenden; aus einem leeren neuen Knoten heraus entsteht kein weiterer. Beim ersten Bearbeiten erklärt ein Hinweis die Tasten.
  - Hauptäste erhalten unterschiedliche Farben; Unterknoten werden ohne Überlappung untereinander angeordnet.
  - Geändert in 4.12.0: Ziehen und Pfeiltasten nehmen die Unterknoten mit. Gesperrte Knoten bleiben liegen, eine Alt-Kopie kopiert nur die Auswahl.
  - Geändert in 4.15.0: Neue Äste und die Mindmap-Vorlage geben keine Schriftfarbe mehr vor, die Schrift passt sich der Füllung an.
  - Geändert in 4.15.0: Ein neuer Knoten überlappt auch andere Äste nicht. Tiefer liegende Äste rücken samt Unterknoten so weit wie nötig nach unten, alles andere bleibt liegen. Der Schritt lässt sich mit dem Knoten zusammen rückgängig machen; bleibt der Knoten leer, kehren die Äste zurück.
  - Geändert in 4.20.0: Äste lassen sich einklappen, siehe REQ-ELEM-025.
  - Geändert in 4.27.0: Knoten lassen sich durch Ziehen umhängen, siehe REQ-ELEM-030.
  - Geändert in 4.30.0: Mindmaps lassen sich in einer gewählten Richtung ordnen, auch laufend, siehe REQ-ELEM-033.
  - Geändert in 4.56.8: Tab legt nur dann einen Knoten an, wenn der Fokus nicht mit der Tastatur auf einem Knopf steht; Umschalt+Tab legt nie einen an. Enter mit dem Werkzeug Mindmap beginnt eine in der Mitte der Ansicht.

### REQ-ELEM-025 Mindmap: Äste einklappen
- **Seit:** 4.20.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Große Mindmaps bleiben übersichtlich, wenn sich Äste einklappen lassen. Der Zustand gilt für alle.
- **Akzeptanzkriterien:**
  - Am gewählten Knoten mit Unterknoten erscheint auf der Seite der Unterknoten ein Knopf „−“. Ein Klick klappt den Ast ein; der
    Knopf zeigt dann immer (auch ohne Auswahl) die Zahl aller verborgenen Unterknoten, ein Klick klappt wieder aus.
  - Eingeklappt sind alle Unterknoten (auch tiefere), alle Linien an ihnen und an ihnen verankerte Kommentare verborgen. Sie lassen
    sich nicht auswählen (auch nicht mit Strg+A oder Rahmen) und erscheinen nicht in Minimap, PNG, SVG, PDF, PowerPoint und Vorschaubild.
    Die JSON-Sicherung enthält alles.
  - Strg+. und der Kontextmenü-Eintrag „Ast einklappen“/„Ast ausklappen“ schalten die gewählten Knoten um; die Hilfe nennt das Kürzel.
    Geändert in 4.42.0: An Elementen ohne Unterknoten öffnet Strg+. die Liste der Verbindungen (REQ-EDIT-041).
  - Gespeichert wird `collapsed: true` am Knoten (Server und Darstellung lassen nur `true` zu). Umklappen ist eine normale
    Änderung: Rückgängig, gleichzeitiges Bearbeiten und Long-Polling übernehmen sie. Wer nur ansehen darf, kann nicht umklappen
    und erhält einen Hinweis; die Zahl sieht er trotzdem.
  - Verschieben eines eingeklappten Knotens nimmt die verborgenen Unterknoten mit, ebenso automatisches Anordnen. Kopieren und
    Duplizieren nehmen den eingeklappten Ast mit, Löschen ebenso (Rückgängig holt alles zurück).
  - Tab an einem eingeklappten Knoten klappt ihn auf und legt den Unterknoten an.
  - Springt die Suche bewusst zu einem Treffer in einem eingeklappten Ast (Enter, Pfeile, Ersetzen), klappen die Äste darüber
    auf; wer nur ansehen darf, erhält stattdessen einen Hinweis. Beim bloßen Tippen ins Suchfeld bleibt der Ast zugeklappt,
    weil Aufklappen das Board für alle ändert.

### REQ-ELEM-011 Bilder
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Bilder auf dem Board.
- **Akzeptanzkriterien:**
  - Einfügen per Upload-Dialog, Drag & Drop oder Zwischenablage.
  - Bilder über 1800 px oder 1,5 MB werden vor dem Hochladen verkleinert.
  - Seitenverhältnis bleibt beim Skalieren erhalten. Alle Uploads werden geprüft (siehe [12](12-uploads-virenschutz.md)).
  - Geändert in 4.15.0: Ohne gewählten Zielpunkt (Werkzeug, Hochladen) suchen Bilder und Dateien freien Platz wie Vorlagen und legen sich nicht über Inhalte; die Ansicht folgt. Ablegen und Einfügen an einer Stelle bleiben dort.
  - Geändert in 4.20.0: Bilder und Dateien haben eine Bildbeschreibung (Alternativtext), siehe REQ-ELEM-026.
  - Geändert in 4.37.0: BMP, AVIF, HEIC und TIFF wandelt der Browser beim Einfügen in PNG oder JPEG um, soweit er sie lesen kann. Sonst nennt eine Meldung den Ausweg. Dateien über 60 MB lehnt er ab, ebenso Bilder über 100 Megapixel, die er dafür umwandeln oder verkleinern müsste. Das betrifft alle Formate außer GIF und SVG: Sie bleiben unverändert, für sie zählt nur die Dateigröße. Photoshop-Dateien werden nicht unterstützt.
  - Geändert in 4.37.0: „@2x“ und „@3x“ am Ende des Dateinamens stehen für hohe Auflösung: Das Bild erscheint entsprechend kleiner.
  - Geändert in 4.56.3: GIF- und SVG-Dateien bleiben unverändert und dürfen höchstens 5,5 MB haben. Größere lehnt der Browser mit einer Meldung ab. Ist ein Element insgesamt zu groß, nennt auch der Server den Grund. Bisher verschwand es ohne Meldung. Das gilt auch für Tabellen, die durch eine Änderung zu groß würden.

### REQ-ELEM-012 Sticker
- **Seit:** 1.0.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Emojis als frei platzier- und skalierbare Elemente (32 Auswahlmöglichkeiten).
- **Akzeptanzkriterien:**
  - Geändert in 4.45.0: Farbige Punkte lassen sich aufkleben (REQ-ELEM-048).

### REQ-ELEM-013 Links an Elementen
- **Seit:** 1.0.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Notizen, Formen, Texte, Karten, Bilder, Sticker und Frames können eine Web-Adresse tragen.
- **Akzeptanzkriterien:**
  - Ein Link-Symbol am Element öffnet die Adresse in einem neuen Tab (ohne Zugriff auf das Ursprungsfenster).
  - Erlaubt sind nur http(s)- und mailto-Adressen; Adressen ohne Schema werden als https ergänzt.
  - Geändert in 4.21.0: Auch der Server verwirft andere Adressen und solche über 65536 Zeichen; der Link-Dialog nimmt höchstens 4096 Zeichen an und sagt das in einer Meldung. Statt einer Adresse lässt sich ein Ziel auf demselben Board wählen (REQ-ELEM-028).
  - Geändert in 4.40.0: Vor fremden Seiten zeigt vibeboard auf Wunsch der Administration das Ziel ([REQ-SEC-021](11-sicherheit.md)).

### REQ-ELEM-014 Kommentare
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Diskussionen an beliebigen Stellen des Boards.
- **Akzeptanzkriterien:**
  - Kommentar-Threads mit Antworten, Autor und Zeitpunkt; @Erwähnungen werden hervorgehoben.
  - Kommentare lassen sich als erledigt markieren und ausblenden; ein Panel listet alle Kommentare.
  - Ein Kommentar ohne Text wird beim Schließen verworfen.
  - Kommentar-Symbole behalten in jeder Zoomstufe ihre Größe.
  - Geändert in 3.7.0 – Kommentare im Team:
    - Kommentieren dürfen alle ab der Rolle „Kommentieren“ ([REQ-BOARD-002](08-boards-teilen.md)), auch Gäste mit dieser Rolle.
    - Schreiben, Antworten, Erledigen, Zuweisen und Löschen laufen über eigene Operationen: Autor (Benutzer-ID und Name) und Zeitpunkt legt der Server fest. Ein Verschieben des Kommentars kann den Thread nicht überschreiben; neue Kommentare oder die Umwandlung anderer Elemente in Kommentare über normale Änderungen lehnt der Server ab. Rückgängig nach dem Löschen stellt den gespeicherten Kommentar wieder her.
    - Geändert in 3.7.1: Beim Kopieren, Duplizieren und JSON-Import in ein bestehendes Board werden Kommentare nicht übernommen (wie beim Export); ein Hinweis nennt die Anzahl. Ein neues Board aus einem Import übernimmt Kommentare, aber ohne Benutzerkennungen der Beiträge, ohne Zuweisungen und ohne Moderationssperren. Tasten im Kommentarfenster wirken nie als Board-Kürzel; ein angefangener Kommentar übersteht das Wiederverbinden.
    - Ein Thread fasst höchstens 500 Beiträge; Kommentare sind je Person auf 120 pro Minute begrenzt. Von der Moderation gesperrte Kommentare ändern nur Moderierende.
    - Geändert in 4.16.0: Zuständig kann nur sein, wer den Kommentar auch erledigen darf; Gäste der Stufe „Beiträge“ stehen nicht zur Wahl, der Server lehnt sie ab.
    - Beim Tippen von „@“ schlägt das Eingabefeld Personen mit Bezug zum Board vor (Besitzer, Mitglieder, Team, aktive Gäste, bei Link-Freigabe auch Besucher); Pfeiltasten wählen, Enter oder Tab übernimmt. Erwähnungen der eigenen Person sind hervorgehoben. Die Personenliste erhalten nur Personen ab der Rolle „Kommentieren“; Gäste sehen dabei keine Anmeldenamen (sie erwähnen über den Anzeigenamen).
    - Geändert in 4.0.0: Erwähnt wird über den Namen (`@Vorname Nachname`). Da Namen nicht eindeutig sind, schickt das Eingabefeld die IDs der ausgewählten Personen mit; maßgeblich sind diese, solange „@Name“ im Text steht. Von Hand getippte Namen zählen nur, wenn sie unter den Personen des Boards eindeutig sind. Der Kommentar speichert die erwähnten Personen; hervorgehoben wird danach (die eigene Person anhand der ID).
    - Löschen dürfen Bearbeitende jeden Kommentar, alle anderen nur eigene Threads ohne Antworten anderer.
    - Ein neuer Kommentar entsteht erst mit dem ersten Beitrag; ein leerer Entwurf verschwindet beim Schließen, ohne gespeichert zu werden.
    - Das Kommentar-Panel filtert nach „Offen“, „Mir zugewiesen“ und „Alle“.
  - Geändert in 4.12.0: Ein Kommentar auf einem Element hängt an diesem Element: Er folgt ihm bei jeder Bewegung und bleibt beim Skalieren an derselben Stelle. Zieht man ihn selbst, hängt er am Element unter ihm oder an keinem mehr. Wird das Element gelöscht, bleibt der Kommentar an seiner Stelle. Ältere Kommentare ändern sich erst, wenn sie verschoben werden.
  - Geändert in 4.12.0: Die Auswahl für Aufgaben enthält nur Personen, die den Kommentar auch erledigen dürfen.
  - Geändert in 4.15.0: Wird ein Kommentar gelöscht, während im Fenster eine Antwort steht, bleibt das Fenster mit Hinweis offen und der Entwurf lässt sich kopieren.
  - Geändert in 4.26.0: Beiträge können Bilder enthalten, siehe [REQ-COLLAB-023](04-zusammenarbeit.md). Ein Beitrag braucht Text oder mindestens ein Bild.
  - Geändert in 4.56.5: Wer einen anderen Kommentar öffnet, Esc drückt oder das Fenster schließt, findet Angefangenes beim nächsten Öffnen wieder vor. Löscht jemand den Kommentar inzwischen, zeigt ein Dialog den Text zum Kopieren, und vor dem Verlassen der Seite fragt der Browser nach.

### REQ-ELEM-015 Code-Blöcke
- **Seit:** 3.2.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Quelltext, Konfigurationen und Befehle lesbar auf dem Board zeigen (z. B. für API-Entwürfe, Code-Reviews, Runbooks).
- **Akzeptanzkriterien:**
  - Eigenes Werkzeug „Code-Block“; Bearbeiten per Doppelklick oder Enter in Festbreitenschrift, Tab rückt ein, Esc beendet.
  - Syntaxhervorhebung (Kommentare, Zeichenketten, Zahlen, Schlüsselwörter) für JavaScript/TypeScript, Python, Java/Kotlin, C#, Go, PHP, SQL, Shell, JSON, YAML, HTML/XML, CSS, Dockerfile sowie reinen Text.
  - Dunkles oder helles Farbschema, Schriftgröße, Zeilennummern ein/aus, optionaler Titel; „Code kopieren“ legt den Text in die Zwischenablage.
  - Die Höhe passt sich der Zeilenzahl an; zu lange Zeilen werden am Rand des Blocks abgeschnitten.
  - Code-Blöcke werden mit exportiert und sind über die Suche auffindbar.
  - Geändert in 4.55.5: Umschalt+Tab rückt die Zeile um eine Stufe aus.
  - Geändert in 4.56.7: Gezeigt werden 1000 Zeilen. Eine Schlusszeile nennt, wie viele fehlen.

### REQ-ELEM-016 Diagramm aus Text
- **Seit:** 3.2.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Fluss- und Sequenzdiagramme aus einer Textbeschreibung in der verbreiteten Mermaid-Schreibweise erzeugen („Diagrams as Code“).
- **Akzeptanzkriterien:**
  - Dialog „Diagramm aus Text“ (Werkzeugleiste und Boardmenü → Importieren) mit Live-Vorschau, Beispielen und Kurzreferenz; Fehler werden verständlich auf Deutsch gemeldet.
  - Flussdiagramme (`flowchart`/`graph` mit TD, LR, BT, RL): Knotenformen Rechteck, abgerundet, Raute, Kreis, Start/Ende, Datenbank, Unterprozess, Sechseck, Parallelogramm, Trapez; Kanten mit/ohne Pfeil, gestrichelt, dick, beidseitig, mit Beschriftung; `A & B --> C`; Gruppen (`subgraph … end`); Kommentare `%%`. Die Anordnung erfolgt automatisch in Ebenen, auch bei Zyklen.
  - Sequenzdiagramme (`sequenceDiagram`): Teilnehmer und Akteure (mit `as`-Namen), synchrone/asynchrone Nachrichten, Antworten, Selbstnachrichten, Notizen, `autonumber`, Blöcke `alt/else`, `loop`, `opt`, `par`, `critical`, `break`.
  - Geändert in 4.31.0: Zustandsdiagramme (`stateDiagram`, `stateDiagram-v2`), Klassendiagramme (`classDiagram`) und Datenmodelle (`erDiagram`) entstehen als bearbeitbare UML- und Tabellenformen, mit passenden Linienenden für Vererbung, Komposition, Aggregation und Kardinalitäten. Zusammengesetzte Zustände werden zu Rahmen. Angaben zum Aussehen werden übergangen. Ein Diagramm hat höchstens 400 Knoten und 1000 Verbindungen.
  - Geändert in 4.44.0: Texte, die mit `@startuml` beginnen, werden als PlantUML gelesen: Sequenz-, Klassen-, Aktivitäts- (neue Schreibweise), Zustands-, Komponenten-, Verteilungs- und Use-Case-Diagramme. Unterstützt ist ein fester Teil der Schreibweise, die Kurzreferenz im Dialog nennt ihn.
  - Geändert in 4.44.0: Der Dialog nennt mit Zeilennummern, was er übersprungen hat, etwa Schwimmbahnen, Aktivierungen, Zweige ohne nächsten Schritt, Titel und Angaben zum Aussehen. Nicht abgeschlossene Blöcke ergeben eine Fehlermeldung mit Zeile.
  - Geändert in 4.44.0: Vorverarbeitung (`!include`, `!define`) wird nie ausgeführt, nichts wird nachgeladen und kein Server gefragt.
  - Geändert in 4.44.0: Ein Text hat höchstens 200.000 Zeichen, ein Sequenzdiagramm höchstens 2000 Schritte und 100 Teilnehmende.
  - Ergebnis sind normale, frei bearbeitbare Formen, Verbindungen und Texte; sie werden ohne Überlappung mit bestehenden Inhalten eingefügt und ausgewählt.
  - Eigene Umsetzung ohne fremde Bibliothek.
  - Geändert in 4.56.1: Eine Verbindung zu einer Gruppe (`subgraph S[Titel]`, `S --> C`) endet an ihrem Rahmen. `autonumber` gilt ab seiner Zeile und nimmt Startwert, Schrittweite (`autonumber 10 5`) und `off` an.
  - Geändert in 4.56.8: Wird das Bearbeiten gesperrt, während der Dialog offen ist, sagt das eine Meldung beim Einfügen, und der Dialog bleibt mit dem Text offen. Ein Beispiel ersetzt eigenen Text nur nach Rückfrage.

### REQ-ELEM-017 Dateianhänge
- **Seit:** 4.1.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Hochladen über das Werkzeug „Bild oder Datei hochladen“, das Menü „Exportieren & Importieren“ oder per Ablegen auf dem Board. Erlaubt: PDF, Word, Excel, PowerPoint (auch ältere Formate), OpenDocument, Text, Markdown, CSV, JSON.
  - Der Server erkennt den Typ am Inhalt (passend zur Endung), prüft Größe (Standard 20 MB, einstellbar) und Virenscan; höchstens 200 Dateien je Board. Hochladen dürfen Bearbeitende.
  - Das Element zeigt Dateityp, Name und Größe, bei PDFs die erste Seite als Vorschau.
  - Doppelklick öffnet den Betrachter – auch für Betrachter und Gäste: PDF-Seiten (bis 50), Text direkt, Office-Dateien mit Hinweis; jederzeit Download.
  - Kopien eines Boards und Versionskopien übernehmen die Dateien. Dateien ohne Verweis aus Elementen oder Versionen werden nach sieben Tagen entfernt; mit dem Board werden sie gelöscht.
  - Geändert in 4.31.0: Ein Speicherkontingent je Konto ist möglich, siehe REQ-ADMIN-018.
  - Geändert in 4.37.0: Eine Liste zeigt alle Dateien des Boards und löscht sie auf Wunsch, siehe [REQ-UPL-008](12-uploads-virenschutz.md).
  - Geändert in 4.47.0: Auch Ton und Video sind erlaubt, siehe REQ-ELEM-049.
  - Geändert in 4.55.2: Die sieben Tage zählen ab dem Wegfall des letzten Verweises, nicht ab dem Hochladen. Die Höchstzahl je Board gilt auch bei gleichzeitigem Hochladen.
  - Geändert in 4.55.5: Namen über 200 Zeichen werden vor der Endung gekürzt.
  - Geändert in 4.56.5: Wer die Seite verlässt, während etwas hochgeladen wird, wird vorher gefragt. Eine Datei, die neben der Fläche abgelegt wird, ersetzt die Seite nicht mehr.
  - Geändert in 4.56.7: Kommen von mehreren Dateien einige nicht an, nennt eine Meldung am Ende alle mit Grund und bietet einen neuen Versuch an. Endet die Sitzung während des Hochladens, geht es nach der Anmeldung mit derselben Datei weiter.
  - Geändert in 4.56.8: Wird das Bearbeiten gesperrt, während eine Datei hochgeladen oder in Seiten zerlegt wird, sagt das eine Meldung. Die Datei bleibt gespeichert und lässt sich über „Erneut versuchen“ ablegen, ohne sie noch einmal hochzuladen.
  - Geändert in 4.71.0: Dateien lassen sich auch an Karten hängen, dort zusätzlich Bilder, siehe [REQ-PROJ-017](16-projektarbeit.md). Als Verweis, der eine Datei vor dem Entfernen bewahrt, zählen auch Karten.

### REQ-ELEM-018 Diagramme aus Tabellen
- **Seit:** 4.4.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Aus einer Tabelle entsteht ein Balken-, Linien- oder Tortendiagramm. Erste Zeile: Reihen, erste Spalte: Beschriftung.
  - Das Diagramm folgt Änderungen der Tabelle sofort. Zahlen dürfen Tausendertrenner, Dezimalkomma, Prozent- und Währungszeichen enthalten.
  - Diagrammart und Titel sind änderbar; Kopien behalten die Verbindung zur mitkopierten Tabelle. Ohne Zahlen erscheint ein Hinweis.
  - Geändert in 4.9.0: Zellen mit Formeln fließen mit ihrem Ergebnis ein.
  - Geändert in 4.55.5: Die Marken der Achsen haben so viele Nachkommastellen, wie ihr Abstand braucht, in der Schreibweise der Sprache.
  - Geändert in 4.56.1: Leere Zellen und Text sind Lücken, keine Null: Linien brechen dort ab. Ein Datum zählt nicht als Zahl, Datumsspalten fehlen im Diagramm.
  - Geändert in 4.56.1: Eine Torte zeigt höchstens 14 Stücke in unterscheidbaren Farben, die kleinsten übrigen stehen als „Weitere (n)“ zusammen. Passt die Legende nicht ganz, nennt sie die Zahl der fehlenden Einträge. Negative Werte fehlen mit Hinweis.

### REQ-ELEM-019 Bilder zuschneiden
- **Seit:** 4.4.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Zuschneiden per Griffen oder Zahlenfeldern, jederzeit umkehrbar; das Original bleibt erhalten.
  - Geändert in 4.37.0: „Als Kopie herausziehen“ legt den Bereich als eigenes Bild neben das Original, das unverändert bleibt. Bei PNG, JPEG und WebP enthält die Kopie nur den Ausschnitt, bei GIF und SVG das ganze Bild mit Zuschnitt. Rahmen und Link übernimmt sie nicht.

### REQ-ELEM-020 Stift und Skizzen
- **Seit:** 4.4.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Druckempfindliche Stifte erzeugen Linien, deren Breite dem Druck folgt; Maus und Finger bleiben gleichmäßig.
  - Ausgewählte Freihandlinien lassen sich in Linie, Kreis, Rechteck, Dreieck oder Raute umwandeln. Ohne eindeutiges Ergebnis bleibt die Linie unverändert.

### REQ-ELEM-021 Formeln in Tabellen
- **Seit:** 4.9.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Zellen, die mit „=“ beginnen, rechnen. Gespeichert wird die Formel, angezeigt das Ergebnis; zum Bearbeiten erscheint wieder die Formel.
- **Akzeptanzkriterien:**
  - Grundrechenarten, Klammern, `^`, `%`, Vergleiche, Bezüge wie `B2` und `$B$2`, Bereiche wie `B2:B5`.
  - Funktionen in vier Sprachen: Summe (`SUMME`, `SUM`, `SUMA`, `SOMME`), Mittelwert (`MITTELWERT`, `AVERAGE`, `AVG`, `PROMEDIO`, `MOYENNE`), `MIN`, `MAX`, Anzahl (`ANZAHL`, `COUNT`, `CONTAR`, `NB`), Anzahl nicht leerer Zellen (`ANZAHL2`, `COUNTA`, `CONTARA`, `NBVAL`), Runden (`RUNDEN`, `ROUND`, `REDONDEAR`, `ARRONDI`), `ABS` und Bedingung (`WENN`, `IF`, `SI`).
  - Argumente trennt `;` oder `,`. Ein Komma zwischen Ziffern ist ein Dezimalkomma, wenn die Formel `;` oder eine deutsche, spanische oder französische Funktion enthält oder außerhalb von Klammern steht. Sonst gilt es als Trennzeichen, etwa in `=MAX(1,5)`. Das Ergebnis hängt nicht von der Sprache der Oberfläche ab, nur seine Schreibweise.
  - Zellinhalte gelten auch mit Tausendertrennern und Währung als Zahl, „19 %“ als 0,19. Ein Datum oder „1.2.3“ ist keine Zahl. In Bereichen werden Text und Leeres übergangen, beim direkten Rechnen ergibt Text `#VALUE!`. Eine leere Zelle gleicht je nach Vergleich dem leeren Text oder der Null.
  - Fehler erscheinen in der Zelle: `#DIV/0!`, `#VALUE!`, `#NAME?`, `#REF!`, `#CYCLE!`, `#NUM!`. Text mit „=“ am Anfang, der keine gültige Formel ist, bleibt Text, sodass bestehende Tabellen unverändert aussehen.
  - Während eine Formel entsteht, zeigt die Tabelle Spalten- und Zeilennamen und markiert die Bezüge farbig. Wo ein Bezug stehen kann, fügt ein Klick auf eine Zelle ihn ein, Ziehen einen Bereich.
  - Die Schaltfläche Σ erzeugt aus der Zellauswahl Summe, Mittelwert, Anzahl, Minimum oder Maximum: unter jeder Spalte oder, bei einer einzelnen Zeile, rechts daneben, wenn nötig in einer neuen Zeile oder Spalte. Eine einzelne leere Zelle nimmt die Zahlen darüber oder links davon.
  - Beim Einfügen und Löschen von Zeilen und Spalten passen sich Bezüge an, gelöschte werden zu `#REF!`. Beim Kopieren von Zellen bleiben sie unverändert.
  - Bezüge gelten innerhalb derselben Tabelle. Diagramme und Exporte nutzen die Ergebnisse. Die Suche findet die Formel, nicht das Ergebnis.
  - Formeln werden nie als Code ausgeführt. Berechnungen sind begrenzt, damit gegenseitige Bezüge ein Board nicht einfrieren. Eine zu tiefe oder zu große Berechnung zeigt `#NUM!`, die Tabelle bleibt sichtbar.
  - Grenze: Schreibt jemand eine Zelle, während eine andere Person im selben Moment davor eine Zeile einfügt, bezieht sich die Zelle auf die alte Position. Alle sehen denselben Stand; er lässt sich rückgängig machen oder korrigieren.
  - Geändert in 4.55.3: Die Obergrenze an Rechenschritten gilt für die ganze Tabelle und alle Funktionen. Ist sie erreicht, zeigen die übrigen Formeln einen Fehler, alle anderen Zellen ihren Inhalt.
  - Geändert in 4.56.1: Eine leere Zelle gilt im Vergleich mit einer Zahl aus einer anderen Zelle als Null. Vergleiche, Summen und Differenzen rechnen auf 15 Stellen, ganze Zahlen bis 9 Billiarden vergleichen genau. `=0,1+0,2=0,3` ist wahr.
  - Geändert in 4.56.1: Σ lässt eine Kopfzeile aus, auch wenn dort eine Zahl wie „2025“ steht.
  - Geändert in 4.56.1: Führt das Kopieren einen Bereich über den Rand der Tabelle hinaus, wird der ganze Bereich zu `#REF!`.

### REQ-ELEM-022 Panel „Alle Formen“ und Formenpakete
- **Seit:** 4.18.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Das Formen-Menü bleibt für den schnellen Zugriff. Der ganze Katalog liegt in einem Seitenpanel, und jede Person wählt die Pakete, die sie braucht.
- **Akzeptanzkriterien:**
  - Das Formen-Menü zeigt zuletzt verwendete Formen, die Grundformen und „Alle Formen“. Das Panel ist auch über die Befehlssuche erreichbar, liegt links und öffnet in unter 200 ms.
  - Das Suchfeld findet Namen und Synonyme auch mit einem Tippfehler. Gruppen lassen sich klappen, „Zuletzt verwendet“ steht oben, jede Form hat Vorschau und Tooltip.
  - Ein Klick wählt Form und Werkzeug wie im Menü, die nächste Stelle auf dem Board bekommt die Form. Ziehen aufs Board legt sie an der Stelle ab. Enter legt sie in der Mitte der Ansicht an, Pfeiltasten bewegen sich im Raster, Esc leert die Suche und schließt das Panel.
  - Auf dem Handy macht Antippen einer Form das Board frei, Antippen des Boards legt sie ab.
  - „Formen verwalten“ blendet Pakete je Person aus und speichert das im Konto. Die Grundformen bleiben immer da. Vorhandene Elemente ändern sich dadurch nicht.
  - Wer nur lesen darf und Gäste bekommen das Panel nicht; Gäste legen weiterhin nur Notizen an.
  - Geändert in 4.18.0: Das Panel enthält auch die Allgemeinen Symbole, die Suche findet Formen und Symbole zusammen. Siehe REQ-ELEM-023.
  - Geändert in 4.19.0: Dazu kommen die Fachsymbole (REQ-ELEM-024) und eigene Pakete der Administration (REQ-ADMIN-014). Symbolpakete außer den Allgemeinen Symbolen starten zugeklappt und laden erst beim Aufklappen oder Suchen. Kleine Sätze zeigen ihre Untergruppen gleich offen. „Formen verwalten“ nennt bei jedem Symbolpaket Herkunft und Lizenz.
  - Geändert in 4.42.0: Oben im Panel stehen eigene Pakete der Person und ihrer Teams (REQ-ELEM-044).
  - Geändert in 4.57.0: Die Suche findet auch Kategorien, also Pakete und ihre Untergruppen, und zeigt sie über den Formen, höchstens acht. Untergruppen nennen ihr Paket. Ein Klick leert die Suche, klappt die Kategorie auf und springt zu ihr. Ausgeblendete Pakete erscheinen nicht. Enter im Suchfeld wählt weiter die erste Form und springt nur ohne passende Form zur ersten Kategorie.
  - Geändert in 4.59.0: Das Formen-Menü hat oben ein Suchfeld mit derselben Suche wie das Panel. Nach einem Klick auf den Knopf oder der Taste S steht der Cursor darin, auf Touch-Geräten nicht. Beim nächsten Öffnen steht der letzte Suchbegriff samt Treffern wieder da und ist markiert, Tippen ersetzt ihn. Er gilt für das offene Board bis zum Neuladen und wird nicht gespeichert. Enter nimmt den ersten Treffer, bei leerem Feld legt es die gewählte Form in der Mitte an. Die Tasten R und O wählen Rechteck und Ellipse, ohne den Fokus ins Suchfeld zu setzen.

### REQ-ELEM-023 Allgemeine Symbole
- **Seit:** 4.18.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Neben den Diagrammformen stehen rund 4700 Liniensymbole aus Tabler Icons (MIT) bereit: Pfeile, Kommunikation, Personen, Dateien, Geräte, Geschäft, Wetter, Zeit und mehr. Logos fremder Marken gehören nicht dazu.
- **Akzeptanzkriterien:**
  - Eine statische Symboldatei unter `public/vendor/icons/` liegt im Repo, `scripts/build-icons.js` erzeugt sie. Das Paket `@tabler/icons` wird nur zum Erzeugen gebraucht, im Betrieb gibt es keinen Build-Schritt. Die Lizenz wird mit ausgeliefert, die Content-Security-Policy bleibt unverändert.
  - Die Datei lädt nur beim Öffnen des Panels oder beim ersten Zeichnen eines Symbols. Eine Boardseite ohne Symbole lädt sie nicht.
  - Ein Symbol ist eine Form mit dem Namen `ti-…`. Das Element trägt nur den Namen. Der Server prüft ihn streng und entfernt mitgeschickte Pfade oder SVG-Inhalte. Das Zeichnen nimmt die Pfade immer aus der Symboldatei.
  - Linienfarbe und Linienstärke lassen sich ändern. Die Stärke zählt im 24er-Raster des Symbols und wächst mit der Größe. Das Symbol verzerrt nicht, es sitzt mittig im Rahmen. Die Standardfarbe folgt dem Untergrund, auch in Exporten.
  - Beschriftung steht unter dem Symbol, Linien docken am Rahmen an, Vorlagen und Kopien behalten das Symbol. „Format übertragen“ überträgt Linie und Schrift, das Symbol bleibt das Symbol.
  - Solange die Datei fehlt, zeigt das Board einen gestrichelten Rahmen und zeichnet danach ohne Zutun neu. Ein unbekannter Name erscheint als Rahmen mit dem Namen, ohne Fehler.
  - SVG, PNG, PDF, Druck und PPTX warten auf die Daten. Fehlen sie endgültig, meldet der Export das, statt Platzhalter auszugeben.
  - Das Paket steht im Panel in Untergruppen und baut seine Knöpfe seitenweise auf. Das Panel öffnet auch mit dem Paket unter 200 ms.
  - Die Suche arbeitet auf Deutsch über eine gepflegte Liste von mindestens 400 Motiven und auf Englisch über die Stichwörter des Satzes. Die Liste gilt in jeder Sprache der Oberfläche, die häufigsten Motive haben auch spanische und französische Wörter. Der Tooltip nennt den Namen.
  - In der Befehlssuche stehen keine einzelnen Symbole. Sie führt über „Alle Formen“ zum Paket.
  - Das Paket lässt sich wie die anderen abwählen, persönlich und in der Administration. Vorhandene Symbole bleiben sichtbar. Gäste der Stufe „Beiträge“ legen keine Symbole an, auch nicht direkt über die Schnittstelle.
  - Geändert in 4.19.0: Weitere Symbolsätze nutzen dieselbe Technik mit eigenem Kürzel, siehe REQ-ELEM-024. Ein unbekanntes Symbol aus einem gelöschten eigenen Paket erscheint als Rahmen mit „Symbol fehlt“.

### REQ-ELEM-024 Fachsymbole für IT und Technik
- **Seit:** 4.19.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Für Architektur-, Schalt- und Anlagenbilder stehen sieben weitere Symbolpakete bereit. Sie stammen aus frei lizenzierten Quellen oder sind selbst nach Norm gezeichnet. Logos gehören nicht dazu.
  - **Kubernetes** (`kc-…`): die 41 Symbole des Kubernetes Icons Set (Apache-2.0), farbig, ohne das Kubernetes-Logo.
  - **IT und Technik** (`cb-…`): rund 1700 Flächensymbole aus IBM Carbon (Apache-2.0) in elf Gruppen, darunter KI und maschinelles Lernen, Cloud und Infrastruktur, Daten, Sicherheit, Entwicklung und Betrieb, Geräte, Dateien, Finanzen und Bedienelemente. Produkte von IBM und Marken Dritter fehlen mit Absicht.
  - **Affinity** (`af-…`): 555 Netzwerksymbole von ecceman (Unlicense, gemeinfrei), etwa Router, Switch, Firewall, Load Balancer und WLAN-Controller. Untergruppen sind die neun Stile der Quelle: ohne Rahmen sowie rund und eckig in Blau, Grau, Grün und Rot.
  - **Red Hat** (`rh-…`): 550 Flächensymbole aus den Red Hat Icons (CC BY 4.0) in 15 Untergruppen, darunter Software und Technologien, Künstliche Intelligenz, Hardware, Diagramme, Personen und Gebäude. Ohne Red-Hat-Logo und ohne Marken Dritter.
  - **Cisco** (`cs-…`): 289 Netzwerksymbole aus den Cisco Network Topology Icons in zehn Untergruppen, darunter Router, Switches, Sicherheit, WLAN, Telefonie und Server. Form und Farbe bleiben unverändert, das verlangt Cisco. Produktbilder und Logo fehlen.
  - **Elektrotechnik** (`el-…`): 81 selbst gezeichnete Schaltzeichen nach IEC 60617, europäische Darstellung.
  - **Verfahrenstechnik** (`pi-…`): 76 selbst gezeichnete Symbole für Fließbilder nach DIN EN ISO 10628-2 mit PLT-Stellen nach DIN EN 62424.
- **Akzeptanzkriterien:**
  - Die Sätze liegen als statische Dateien unter `public/vendor/symbols/` im Repo, `scripts/build-symbols.js` erzeugt sie aus den Quellen und prüft dabei deren Lizenz. Im Betrieb gibt es keinen Build-Schritt. Der Dateiname enthält einen Prüfwert, Browser dürfen die Dateien dauerhaft behalten.
  - Jede Zeichnung läuft beim Erzeugen durch dieselbe Bereinigung wie hochgeladene Dateien (REQ-ADMIN-014). Der Browser baut das SVG aus einer Liste erlaubter Elemente und maskiert jeden Wert.
  - Ein Satz lädt erst, wenn ein Symbol daraus auf dem Board steht, sein Paket aufgeklappt oder im Panel gesucht wird.
  - Elektro- und Verfahrenstechnik sind Linien in Linienfarbe und -stärke und werden in ihrer gezeichneten Größe abgelegt, etwa ein Widerstand mit 96 × 32. Anschlüsse liegen auf dem Rand des Rahmens, Verbinder docken dort an.
  - IT und Technik sowie Red Hat sind Flächen in der Symbolfarbe, ohne Linienstärke. Kubernetes, Affinity und Cisco behalten ihre Farben und bieten keine Farbwahl.
  - Die Suche findet die Fachsymbole über deutsche, englische, spanische und französische Namen und Stichwörter, etwa „Widerstand“, „Kreiselpumpe“, „machine learning“ oder „Ingress“.
  - Die Pakete lassen sich wie die anderen persönlich und in der Administration abwählen. Vorhandene Elemente bleiben sichtbar.
  - SVG, PNG, PDF, Druck und PPTX zeigen die Fachsymbole wie die Allgemeinen Symbole.
  - Herkunft und Lizenz stehen in „Formen verwalten“ und in `THIRD_PARTY_NOTICES.md`.
  - Geändert in 4.58.0: Alle Kubernetes-Symbole tragen ihr Kürzel im Bild („pod“, „svc“), wie in der beschrifteten Fassung des Originals. Das gilt auch für Symbole auf vorhandenen Boards. Neu sind Cluster Autoscaler und Vertical Pod Autoscaler, der Satz ist damit vollständig.
  - Geändert in 4.60.0: Die Pakete Affinity und Red Hat kommen dazu. Affinity-Namen gibt es in allen vier Sprachen, Red-Hat-Namen auf Deutsch und Englisch.
  - Geändert in 4.61.0: Das Paket Cisco kommt dazu. Aufgeklappt und in „Formen verwalten“ steht, wofür die Symbole genutzt werden dürfen, mit Link zu den Bedingungen von Cisco.
  - Geändert in 4.61.0: Die Suche trennt Begriffe an Bindestrichen wie die Namen. Der Name des Pakets darf mithelfen („Cisco Router“).

### REQ-ELEM-026 Bildbeschreibung (Alternativtext)
- **Seit:** 4.20.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Bilder brauchen für Bildschirmleser eine Textbeschreibung (WCAG 1.1.1). Dasselbe gilt für die Vorschau von Dateien.
- **Akzeptanzkriterien:**
  - Bei einem einzelnen Bild oder einer Datei bieten Kontextmenü, „Mehr“ und Befehlssuche „Bildbeschreibung hinzufügen …“ bzw. „… ändern …“. Leer gelassen wird die Beschreibung entfernt. Rückgängig gilt wie bei jeder Änderung.
  - Ändern darf, wer das Element bearbeiten darf (nicht gesperrt, nicht von der Moderation gesperrt, nicht nur ansehen).
  - Der Server nimmt die Beschreibung nur an Bildern und Dateien an, als eine Zeile mit höchstens 1000 Zeichen; Steuerzeichen werden zu Leerzeichen. Die Darstellung (`safeEl`) begrenzt ebenso.
  - Auf dem Board und im SVG-Export trägt das Bild `<title>` und `aria-label` mit der Beschreibung; im PowerPoint-Export steht sie als Alternativtext (`descr`). Die PDF-Datei besteht aus Seitenbildern und enthält sie nicht; der Druck („PDF drucken“) übernimmt das SVG.
  - Die Elementliste und die Ansage der Auswahl nennen die Beschreibung („Bild: …“), Bilder ohne Beschreibung heißen dort „Bild ohne Beschreibung“. Suche und Befehlssuche finden sie.
  - Fremde private Elemente erreichen den Browser ohne Beschreibung (wie ohne Inhalt).

### REQ-ELEM-027 Deckkraft
- **Seit:** 4.21.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Notizen, Formen, Symbole, Texte, Bilder, Sticker und Stiftstriche lassen sich durchscheinend machen.
- **Akzeptanzkriterien:**
  - Regler von 10 bis 100 % in den Farben der Auswahl (Notiz und Text: im Farbfenster, sonst Knopf „Deckkraft“) und unter
    „Deckkraft …“ im Kontextmenü, auch für gemischte Auswahl. Mit den Pfeiltasten bedienbar. Ein Zug am Regler ist ein Schritt
    für Rückgängig. Gesperrte Elemente bleiben unverändert.
  - Bei Notizen, Formen und Symbolen scheinen Fläche und Linien durch, die Schrift bleibt deckend. Text, Bild und Sticker
    verblassen ganz. Marken (Link, Privat, Prüfungen), Schlagwörter und Reaktionen bleiben immer deckend.
  - Die automatische Schriftfarbe richtet sich nach der sichtbaren Mischfarbe aus Fläche und Untergrund, auch über mehrere
    durchscheinende Flächen hinweg und im dunklen Design; ändert sich der Untergrund, folgt sie.
  - Gespeichert wird `opacity` von 0,1 bis 1. Server (`lib/sanitize.js`) und Darstellung (`safeEl`) begrenzen auf diesen Bereich,
    damit nichts unauffindbar wird, und verwerfen ungültige Werte und das Feld an anderen Elementarten.
  - SVG, PNG, PDF, Druck, Vorschaubilder und Minimap zeigen die Deckkraft. PowerPoint erhält sie als echten Alphawert an
    Füllung, Linie, Schrift (Text) und Bild.
  - Format übertragen nimmt sie zwischen Notizen, Formen und Texten mit. Gäste mit „Beiträge“ dürfen sie an eigenen Notizen ändern.
  - Die öffentliche API (REQ-IO-010) liest und setzt `opacity` an Notizen, Formen, Texten, Bildern und Stickern in denselben
    Grenzen; an Stiftstrichen ist sie nur lesbar.

### REQ-ELEM-028 Links auf Elemente desselben Boards
- **Seit:** 4.21.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Notizen, Formen, Texte, Karten, Bilder, Sticker, Frames und Code-Blöcke können auf ein anderes Element oder einen Frame desselben Boards verweisen.
- **Akzeptanzkriterien:**
  - Der Link-Dialog bietet neben der Adresse eine durchsuchbare Liste der Frames und Elemente. Ein eingefügter „Link zu diesem
    Element“ desselben Boards wird ebenfalls zum Verweis. Ein Element trägt eine Adresse oder einen Verweis; auf sich selbst
    kann es nicht verweisen.
  - Ein Klick auf das Pfeil-Symbol springt zum Ziel und wählt es. Per Tastatur geht das über „Mehr“, das Kontextmenü und die Elementliste
    („Link folgen“), auch für Personen, die nur ansehen dürfen.
  - Danach führt „Zurück“ Schritt für Schritt zu den vorigen Ansichten (bis zu 20 Sprünge).
  - Liegt das Ziel in einem eingeklappten Mindmap-Ast, klappt er auf; wer nicht bearbeiten darf, erhält den Hinweis darauf.
  - In der Präsentation wechselt der Klick zur Folie, auf der das Ziel liegt, mit „Zurück“. Wer einer Präsentation für alle
    folgt, bleibt bei der gezeigten Folie.
  - Gelöschte, private und verborgene Ziele werden mit derselben Meldung und demselben grauen Symbol angezeigt, ohne Namen. Auch der Server gibt
    keine Auskunft, ob es ein Ziel gibt.
  - Kopieren, Duplizieren und Vorlagen richten Verweise innerhalb der Kopie auf die Kopien. Ziele außerhalb bleiben auf demselben Board
    erhalten und entfallen auf einem anderen, ebenso beim Duplizieren des Boards, wenn das Ziel nicht mitkommt.
  - Gespeichert wird `linkTo` mit der Kennung des Ziels; Server und Darstellung verwerfen andere Werte und Elementarten. Exporte zeigen das Symbol nicht.
  - Die öffentliche API kennt Verweise nicht und lässt sie bei Änderungen stehen. Setzt sie eine Adresse (`link`), ersetzt diese den Verweis.

### REQ-ELEM-029 Linienbrücken
- **Seit:** 4.25.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** An Kreuzungen ist zu erkennen, dass sich zwei Verbindungen nicht treffen.
- **Akzeptanzkriterien:**
  - Einstellung „Linienbrücken an Kreuzungen“, von Haus aus aus, je Person und Browser. Am Board ändert sie nichts.
  - Die obere von zwei sich kreuzenden Linien überspringt die untere mit einem Bogen nach oben, bei senkrechten Linien nach rechts.
    Kurven bleiben glatt: Kreuzt eine Kurve eine gerade oder gewinkelte Linie, springt diese; zwei Kurven kreuzen sich ohne Brücke.
  - Dicht nebeneinander liegende Linien überspannt ein gemeinsamer Bogen. An Ecken und Enden fehlt der Platz, dort gibt es keine Brücke.
  - Die Bögen folgen beim Verschieben, auch wenn andere verschieben. PNG, SVG und PDF zeigen sie wie die eigene Ansicht, PowerPoint und
    Vorschaubilder nicht.

### REQ-ELEM-030 Mindmap-Knoten umhängen
- **Seit:** 4.27.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Eine Mindmap lässt sich durch Ziehen umbauen, ohne Verbindungen von Hand zu lösen.
- **Akzeptanzkriterien:**
  - Wird ein einzelner Mindmap-Knoten so gezogen, dass der Mauszeiger über einem anderen Knoten steht, hebt dieser sich mit „Hier anhängen“ hervor. Loslassen hängt den Knoten samt Ast dort an.
  - Der eigene Ast und der bisherige Elternknoten sind keine Ziele, ebenso verdeckte und von der Moderation gesperrte Knoten. Mit Strg (Mac: Cmd) bleibt es beim Verschieben; eine Alt-Kopie wird nie umgehängt.
  - Der Ast liegt danach neben dem neuen Elternknoten wie ein neuer Unterknoten. Wechselt er die Seite, wird er gespiegelt. Tiefer liegende Äste rücken so weit wie nötig nach unten.
  - Verbindungen und Knoten in der alten Astfarbe übernehmen die Farbe des neuen Asts; direkt am Hauptthema behält der Ast seine Farbe. Form, Größe und Text bleiben.
  - Auch ein Hauptthema lässt sich anhängen, es wird dann mit allen Ästen zum Unterast. Ein eingeklapptes Ziel klappt auf.
  - Gesperrte Knoten bleiben liegen. Alles ist ein Rückgängig-Schritt.

### REQ-ELEM-031 Tabellenzellen verbinden
- **Seit:** 4.28.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Überschriften über mehrere Spalten oder Zeilen, ohne dass Inhalte verloren gehen.
- **Akzeptanzkriterien:**
  - Sind mehrere Zellen ausgewählt, bietet das Menü der Tabelle „Zellen verbinden“. Der Bereich erscheint als eine Zelle mit dem Format der ersten; der Text aller Zellen steht untereinander darin. „Verbundene Zellen trennen“ macht daraus wieder einzelne Zellen.
  - Enthält der Bereich eine Formel und weiteren Inhalt, oder wäre der Text zusammen zu lang, wird nicht verbunden; ein Hinweis nennt den Grund.
  - Auswahl, Pfeiltasten, Tab, Enter, Doppelklick und Formelbezüge behandeln den Bereich als eine Zelle. Eine Auswahl, die ihn berührt, umfasst ihn ganz.
  - Werden mitten im Bereich Zeilen oder Spalten eingefügt, wächst er; beim Löschen schrumpft er. Fällt dabei nur sein Anfang weg, bleiben Inhalt und Format erhalten.
  - Formatierung entfernen, Format übertragen und das Rückgängigmachen einer Formatierung lösen die Verbindung nicht. Verbinden und Trennen lassen sich rückgängig machen.
  - Einzelne Formelbezüge auf eine verdeckte Zelle meinen den sichtbaren Inhalt des Bereichs. Bezüge auf mehrere Zellen (`A1:B5`) zählen ihn einmal, sofern sie seine erste Zelle enthalten.
  - Hat inzwischen jemand anderes im Bereich geschrieben, ihn umgebaut oder einen überlappenden verbunden, lehnt der Server das Verbinden mit einem Hinweis ab; kein Text geht verloren. Wer gerade in einer Zelle schreibt, die jemand anderes verbindet, erfährt es, und die Bearbeitung endet.
  - Eingefügter Text landet nicht unsichtbar in verdeckten Zellen; passt etwas nicht, sagt es ein Hinweis.
  - Bild-, PDF- und PowerPoint-Export zeigen verbundene Zellen, der PowerPoint-Import übernimmt sie. CSV und Klartext enthalten den Inhalt an der ersten Zelle.

### REQ-ELEM-032 Teile eines Strichs radieren
- **Seit:** 4.30.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Kleine Korrekturen an einer Zeichnung, ohne den ganzen Strich neu zu ziehen.
- **Akzeptanzkriterien:**
  - Am Radierer lässt sich zwischen „Ganze Striche“ (Vorgabe) und „Nur Berührtes“ wählen, dazu eine von vier Größen in Bildschirmpunkten. Der Mauszeiger zeigt die Größe. Die Wahl merkt sich der Browser.
  - „Nur Berührtes“ entfernt die Teile eines Strichs, über die der Radierer fährt, auch bei schnellen Bewegungen. Übrige Stücke sind eigene Striche mit gleicher Farbe, Stärke, Deckkraft, Ebene und Gruppe; das längste behält Verbinder und Kommentare. Stiftdruck und Drehung bleiben sichtbar gleich.
  - Bleibt nichts übrig, verschwindet der Strich. Eine Bewegung mit gedrückter Taste ist ein Rückgängig-Schritt.
  - Gesperrte Striche bleiben unverändert, ebenso der Teil eines Strichs, der unter einem deckenden Element liegt. Bei Formen, die ihren Rahmen nicht ausfüllen (etwa Kreis oder Raute), zählt nur ihre Mitte.

### REQ-ELEM-033 Mindmap anordnen
- **Seit:** 4.30.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Eine gewachsene Mindmap lässt sich mit einem Klick aufräumen und bleibt auf Wunsch von selbst geordnet.
- **Akzeptanzkriterien:**
  - „Mindmap anordnen“ in Leiste und Kontextmenü eines Knotens bietet „Nach beiden Seiten“ (Vorgabe), „Nach rechts“ und „Nach unten“ und ordnet die ganze Mindmap. Das Hauptthema bleibt liegen, die Reihenfolge der Äste bleibt erhalten, kein Knoten überlappt einen anderen derselben Mindmap.
  - Die Richtung gilt für alle und für neue und umgehängte Knoten. Ein Ast, der aus einer Mindmap mit anderer Richtung kommt, wird passend umgelegt.
  - Mit „Immer automatisch anordnen“ ordnet sich die Mindmap nach jeder eigenen Änderung neu: anlegen, löschen, ziehen, Größe ändern, ein- und ausklappen. Ziehen ändert dann die Reihenfolge der Äste bzw. ihre Seite. Änderung und Anordnen sind ein Rückgängig-Schritt; haben andere inzwischen Knoten angelegt, ordnen Rückgängig und Wiederholen sie mit ein.
  - Eingeklappte Äste wandern mit ihrem Knoten. Gesperrte Knoten bleiben samt ihrem Ast liegen und können dann überlappen. Ist das Hauptthema gesperrt, lässt sich nichts umstellen, und die Automatik ruht.
  - Gespeichert werden `mindDir` (`right`, `down`; ohne Angabe beide Seiten) und `mindAuto` (`true`) am Hauptthema; Server und Darstellung verwerfen andere Werte. Wird das Hauptthema an eine andere Mindmap gehängt, entfallen beide.

### REQ-ELEM-034 Karten zu Webadressen
- **Seit:** 4.32.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Eine eingefügte Adresse zeigt, wohin sie führt, ohne dass man sie öffnen muss.
- **Akzeptanzkriterien:**
  - Ist die Linkvorschau eingeschaltet (REQ-ADMIN-019), wird aus einer einzelnen eingefügten Webadresse eine Karte mit Titel, Beschreibung, Seitenname und Bild, soweit die Seite sie nennt. Das ist ein Rückgängig-Schritt.
  - Gelingt die Vorschau nicht oder ist sie abgeschaltet, entsteht wie bisher ein Text mit der Adresse.
  - Doppelklick und „In neuem Tab öffnen“ öffnen die Seite. „Titel ändern …“ und „Vorschau aktualisieren“ stehen im Kontextmenü.
  - Angaben und Bild werden mit dem Board gespeichert. Wer das Board öffnet, ruft die fremde Seite nicht auf. Bilder verkleinert der Browser beim Einfügen auf 640 Bildpunkte Breite.
  - Suche, Suchen und Ersetzen, Elementliste, Minimap, Kopieren und die Exporte (PNG, SVG, PDF, PowerPoint, Text, CSV, JSON) kennen den Typ. Für verborgene und private Karten gilt derselbe Schutz wie für andere Elemente.
  - Gespeichert wird der Typ `link` mit `url` (nur http und https), `title`, `description`, `name`, `src` (PNG, JPEG, GIF oder WebP als Data-URL) und `embed`; Server und Darstellung verwerfen andere Werte.
  - Sicherheit: [REQ-SEC-017](11-sicherheit.md).

### REQ-ELEM-035 Eingebettete Inhalte
- **Seit:** 4.32.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Videos und andere Webinhalte lassen sich ansehen, ohne das Board zu verlassen.
- **Akzeptanzkriterien:**
  - Eine eingefügte https-Adresse, deren Host erlaubt ist (REQ-ADMIN-019), wird zu einer Karte mit Abspielknopf, auch ohne Linkvorschau. Im Kontextmenü lässt sich zwischen Karte und eingebettetem Inhalt wechseln.
  - Der Inhalt lädt erst nach einem Klick, nur bei der Person, die geklickt hat. Höchstens vier Inhalte sind gleichzeitig offen; der älteste schließt sich.
  - Der Rahmen folgt Ansicht und Element und verschwindet, wenn das Element gelöscht, verborgen oder seine Adresse geändert wird. Auch wer nur ansehen darf, kann Inhalte öffnen.
  - Exporte zeigen die Karte ohne Knopf.
  - Es wird genau die eingefügte Adresse geladen. Bietet ein Dienst eine eigene Adresse zum Einbetten an, ist diese einzufügen.

### REQ-ELEM-036 Feldtypen in Tabellenspalten
- **Seit:** 4.35.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Tabellen zeigen Beträge, Termine, Fortschritt und Zustände so, dass sie auf einen Blick zu lesen sind.
- **Akzeptanzkriterien:**
  - Je Spalte wählbar: Text, Zahl, Währung, Prozent, Fortschrittsbalken, Datum, Auswahl (bis 30 Werte mit Farbe) und Person. Nachkommastellen sind bei Zahl, Währung und Prozent einstellbar.
  - Der Zellinhalt bleibt der getippte Text. Typ setzen, ändern und entfernen verändert ihn nie; nur das Umbenennen eines Auswahlwerts ändert die Zellen, die ihn tragen.
  - Was nicht zum Typ passt, erscheint wie eingegeben mit einer Markierung. Die Kopfzeile bleibt Text.
  - In Prozent- und Fortschrittsspalten bedeuten „45“ und „45 %“ dasselbe, auch in Formeln. Zahlen und Daten erscheinen in der Schreibweise des Browsers. Ein Datum gilt als `JJJJ-MM-TT` oder `TT.MM.JJJJ`; Schreibweisen mit Schrägstrich nur, wenn Tag und Monat eindeutig sind.
  - Auswahl, Datum und Person lassen sich aus einem Menü wählen. Tippen bleibt möglich.
  - Summe, Mittelwert und Anzahl stehen auf Wunsch als Formel (REQ-ELEM-021) unter der Spalte.
  - Bis zu fünf Bedingungen je Spalte heben Zellen farbig hervor (größer, kleiner, gleich, enthält, leer …). Die erste zutreffende zählt.
  - Einfügen und Löschen von Spalten nimmt die Typen mit, auch wenn jemand anderes gleichzeitig die Struktur ändert. Verschiedene Spalten lassen sich gleichzeitig einrichten.
  - PNG, SVG, PDF, PowerPoint und Visio zeigen die Werte wie auf dem Board, CSV enthält den getippten Text. Die API nennt die Typen nur zum Lesen.
  - Rückgängig nimmt einen Typ auch dann von der richtigen Spalte, wenn andere inzwischen Spalten eingefügt oder gelöscht haben. Lässt sie sich nicht eindeutig zuordnen, bleibt der Typ.
  - Tabellen ohne Feldtypen verhalten sich wie vorher.
  - Geändert in 4.55.5: Steht in einer Datumsspalte etwas anderes als ein Datum, löscht „Übernehmen“ ohne gewähltes Datum es nicht. Dafür gibt es den Knopf „Leeren“.

### REQ-ELEM-037 Bilder gestalten
- **Seit:** 4.37.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Bilder erhalten Rahmen und Form, ohne sie vorher zu bearbeiten.
- **Akzeptanzkriterien:**
  - „Rahmen und Form“ stellt Farbe, Stärke (bis 40 px) und Deckkraft (10 bis 100 %) des Rahmens, runde Ecken und den Kreis ein, für alle gewählten Bilder zugleich. Gesperrte bleiben. Jeder Zug am Regler ist ein Schritt für Rückgängig.
  - Der Rahmen liegt innen, die Außenmaße ändern sich nicht. Der Kreis zeigt die Mitte des Bildes, unverzerrt.
  - Bilder ohne diese Angaben sehen aus wie vorher.
  - Der Server begrenzt alle Werte und entfernt sie an anderen Elementen. Die Darstellung prüft sie noch einmal.
  - PNG, PDF und SVG zeigen die Gestaltung. PowerPoint übernimmt Rahmen und runde Ecken bearbeitbar, einen Kreis ohne eigenen Zuschnitt als fertiges Bild. Visio erhält gestaltete Bilder als fertiges Bild.
  - Vorlagen, Kopien, Einbettungen und die API ([REQ-IO-010](07-export-import.md)) nehmen die Angaben mit. „Format übertragen“ überträgt Rahmen, Ecken und Deckkraft, nicht den Kreis.
  - Zuschnitt und Kreis blenden den Rest nur aus: Alle auf dem Board, Einbettungen und die API erhalten das ganze Bild. Das sagen der Dialog zum Zuschneiden und der zum Einbetten.
  - Beim Zuschneiden entfernt „Rest des Bildes entfernen“ bei PNG, JPEG und WebP den ausgeblendeten Teil aus den Bilddaten. Lage und Aussehen bleiben, Rückgängig holt das ganze Bild zurück. Frühere Versionen des Boards enthalten es weiter. Bei einem Kreis bleiben die Ecken des umschließenden Quadrats im Bild.
  - Bei GIF und SVG geht das nicht. Der Dialog und die Meldung nach „Als Kopie herausziehen“ sagen, dass auch die Kopie das ganze Bild enthält.
  - PowerPoint übernimmt auch Rahmenfarben mit eigener Deckkraft.

### REQ-ELEM-038 Bilder ersetzen und auf Originalgröße bringen
- **Seit:** 4.37.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Ein Bild bekommt neuen Inhalt oder ein bestimmtes Größenverhältnis, ohne neu angelegt zu werden.
- **Akzeptanzkriterien:**
  - Beim Ersetzen bleiben Stelle, Breite, Gestaltung, Verbinder, Kommentare und Bildbeschreibung. Die Höhe folgt dem neuen Seitenverhältnis, beim Kreis bleibt sie. Der alte Zuschnitt entfällt. Gibt es eine Bildbeschreibung, erinnert ein Hinweis daran, sie zu prüfen.
  - Gesperrte Bilder lassen sich nicht ersetzen, auch wenn die Sperre erst während des Lesens dazukommt.
  - Skaliert wird auf 100, 150, 200, 300 % oder einen freien Wert von 1 bis 1000 %, für alle gewählten Bilder. Die Mitte bleibt, Zuschnitt und Kreis bleiben erhalten. Keine Seite wird länger als 20000 px.
  - 100 % ist die Größe der eingefügten Datei, auch wenn das Bild zum Speichern verkleinert wurde. Bei Bildern aus älteren Versionen zählt die gespeicherte Größe.

### REQ-ELEM-039 Eckenradius von Rechtecken
- **Seit:** 4.38.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Rechtecke bekommen stufenlos runde Ecken.
- **Akzeptanzkriterien:**
  - Der Regler reicht von eckig bis ganz rund (höchstens 500 px) und gilt für alle gewählten Rechtecke. Gesperrte bleiben. Jeder Zug ist ein Schritt für Rückgängig.
  - Der Wert gilt für Rechteck und abgerundetes Rechteck. Ohne eigenen Wert sehen beide aus wie vorher. Wer eine andere Form wählt, beginnt mit deren Rundung.
  - Der Server begrenzt den Wert und entfernt ihn an anderen Formen. PNG, PDF, SVG, PowerPoint und Visio, Einbettung, Vorlagen, „Format übertragen“ und die API ([REQ-IO-010](07-export-import.md)) nehmen ihn mit.

### REQ-ELEM-040 Format von Notizen
- **Seit:** 4.38.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Notizen sind quadratisch oder rechteckig.
- **Akzeptanzkriterien:**
  - Am Werkzeug „Notiz“ lässt sich die Form neuer Notizen wählen; Standard ist quadratisch. Der Browser merkt sie sich.
  - Vorhandene Notizen wechseln über „Form der Notiz“, auch mehrere zugleich. Fläche und Mitte bleiben.
  - „Alle auf gleiche Größe“ gleicht die gewählten Notizen an die zuerst gewählte an.

### REQ-ELEM-041 Status an Frames
- **Seit:** 4.40.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Über „Status …“ in der Kontextleiste erhalten ein oder mehrere Frames einen Status: Entwurf, in Prüfung, freigegeben, fertig, veraltet. Er steht als Etikett neben dem Titel, in der Frameliste und in Bildexporten und lässt sich rückgängig machen.
  - Er hat keine Wirkung auf Rechte und ist unabhängig von Prüfungen und vom Status des Boards.
  - Der Server nimmt nur bekannte Werte an und nur an Frames. In Vorlagen kommt der Status nicht mit.
  - In der öffentlichen API heißt das Feld `status`.

### REQ-ELEM-042 Überschriften
- **Seit:** 4.42.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Textfelder lassen sich als Überschrift der Ebenen 1 bis 5 kennzeichnen und gliedern so das Board.
- **Akzeptanzkriterien:**
  - Die Auswahl „Textart“ setzt die Ebene und schlägt dazu Größe (48, 40, 32, 24, 20) und Fettdruck vor. Beides lässt sich danach frei ändern. „Normaler Text“ nimmt den Vorschlag zurück, eine selbst gewählte Größe bleibt.
  - Gliederung und Befehlssuche nennen jede gekennzeichnete Überschrift, die Gliederung rückt sie nach Ebene ein. Texte ohne Kennzeichnung gelten wie bisher ab Schriftgröße 28 als Überschrift.
  - Elementliste und Ansage der Auswahl sprechen von „Überschrift 1“ bis „Überschrift 5“. SVG-Dateien tragen `role="heading"` mit `aria-level`, PDF-Dateien Lesezeichen unter der Seite (REQ-IO-009), PowerPoint-Dateien nennen die Textfelder so.
  - Der Server nimmt die Ebene nur an Textfeldern und nur als ganze Zahl von 1 bis 5 an. Vorhandene Texte bleiben unverändert, erteilte Genehmigungen gültig.
  - Die öffentliche API liest und schreibt die Ebene als `headingLevel`.
  - Geändert in 4.56.3: Gliederung und Befehlssuche nennen alle Überschriften, bisher nur die ersten 60.

### REQ-ELEM-043 Rahmen je Tabellenzelle
- **Seit:** 4.42.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Rahmenfarbe und Strichart lassen sich für Zellen, Zeilen, Spalten oder die ganze Tabelle wählen.
- **Akzeptanzkriterien:**
  - „Rahmen der Zellen“ gilt für die gewählten Zellen, ohne Zellauswahl für die ganze Tabelle. Zur Wahl stehen eine Farbe und durchgezogen, gestrichelt, gepunktet oder ohne Linie. „Wie die Tabelle“ entfernt den eigenen Rahmen.
  - Haben zwei benachbarte Zellen einen eigenen Rahmen, gilt an der gemeinsamen Kante der rechten bzw. unteren. Verbundene Zellen haben einen Rahmen ringsum.
  - Rahmen wandern mit, wenn Zeilen und Spalten eingefügt, gelöscht oder verschoben werden, und erscheinen in SVG, PNG, PDF, PowerPoint und Visio.
  - Der Server prüft Farbe und Strichart. Tabellen ohne eigene Rahmen sehen aus wie vorher.

### REQ-ELEM-044 Eigene Formen
- **Seit:** 4.42.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Personen und Teams laden eigene SVG-Zeichnungen hoch und legen sie auf ihre Boards.
- **Akzeptanzkriterien:**
  - Im Panel „Alle Formen“ lassen sich SVG-Dateien oder ein ZIP-Archiv hochladen, für die Person selbst oder für ein Team, das sie verwaltet. Die Pakete erscheinen oben im Panel und in der Suche.
  - Persönliche Pakete sieht nur die Person selbst, auch die Administration nicht. Pakete eines Teams sehen seine Mitglieder, ändern können sie Team-Verwaltende. Fremde und unbekannte Pakete beantwortet der Server gleich (404). Gäste haben keinen Zugriff.
  - Jede Datei wird auf Schadsoftware geprüft ([REQ-UPL-001](12-uploads-virenschutz.md)) und durchläuft dieselbe Bereinigung wie die Pakete der Administration ([REQ-ADMIN-014](10-administration.md)); gespeichert wird nur die bereinigte Zeichnung.
  - Grenzen: 10 Pakete je Person und je Team, 300 Formen und 3 MB je Paket, 100 Dateien und 4 MB je Aufruf. Sie gelten auch bei gleichzeitigen Aufrufen.
  - Dazu kommt eine Grenze je Person über alles, was sie hochgeladen hat, auch in Teams: 1500 Formen und 15 MB. Es zählt, bis die Formen gelöscht sind.
  - Geprüft wird in einem eigenen Thread mit Grenzen für Zeit (2 s je Datei) und Speicher, ohne offene Transaktion. Keine Datei hält den Server auf. Je Person
    läuft ein Aufruf zugleich, auf dem Server zwei, für die Administration ein eigener. Wer länger als 15 s auf einen Platz wartet, bekommt eine Meldung (429).
    In zehn Minuten nimmt der Server je Person höchstens 40 MB an und rechnet höchstens 30 s, abgelehnte Dateien zählen mit.
  - Geändert in 4.47.0: Auch das Ergebnis ist schon während der Umwandlung begrenzt. Eine Stilregel an tausenden Elementen konnte den Speicher des Servers sonst für einen Augenblick auf ein Vielfaches treiben.
  - Eine Datei darf höchstens 128 KB Stilregeln mit 5000 Selektoren, 1000 Angaben zu Namensräumen und 32 Ebenen enthalten. `npm run test:svg` misst feindliche Dateien in voller Größe.
  - Auf dem Board liegt eine Kopie als Bild mit dem Namen der Form als Beschreibung. Wer das Paket ändert oder löscht, verändert kein Board, und kein Board verrät ein Paket: Die Kopie enthält Zeichnung und Namen der Form, aber keine Kennung des Pakets.
  - Mit dem Konto bzw. dem Team werden auch seine Pakete gelöscht. Anlegen, Hochladen und Löschen stehen im Sicherheitsprotokoll.
  - Geändert in 4.46.1: Der Server begrenzt das Ergebnis schon beim Umwandeln einer SVG-Datei, nicht erst danach.
  - Geändert in 4.56.8: Die Suche zeigt alle passenden eigenen Formen und lädt sie seitenweise nach. Vorher endete sie nach 60.

### REQ-ELEM-045 Organigramm aus Text oder CSV
- **Seit:** 4.43.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Ein Organigramm entsteht aus einer Liste von Personen und Rollen und ordnet sich von selbst.
- **Akzeptanzkriterien:**
  - „Organigramm …“ im Bereich „Importieren“ des Boardmenüs nimmt eine Person je Zeile („Name – Rolle“), Einrückung bestimmt, an wen sie berichtet. Eine Vorschau zeigt das Ergebnis vor dem Einfügen.
  - Eine CSV-Datei mit den Spalten Name, Rolle und Vorgesetzte füllt den Text. Eine Spalte ID macht gleiche Namen eindeutig. Die Datei bleibt im Browser. Fehlende Vorgesetzte, Kreise und mehrdeutige Namen nennt eine Meldung, statt geraten zu werden.
  - Mehrere Spitzen stehen nebeneinander. Höchstens 300 Personen und 20 Ebenen auf einmal.
  - Es entstehen Formen und Verbindungen einer Mindmap, die nach unten wächst und sich laufend ordnet (REQ-ELEM-033). Anlegen, Umhängen, Einklappen, Exporte und Rechte gelten daher wie dort. Die Personen sind keine Karten und erscheinen nicht unter den Aufgaben.
  - Geändert in 4.55.5: Der Dialog nennt gekürzte Namen und Rollen (über 120 Zeichen) und Zeilen der CSV-Datei ohne Namen.
  - Geändert in 4.56.1: Tragen mehrere Personen einer CSV-Datei dieselbe ID und berichtet jemand an diese ID, wird das gemeldet, statt eine der Personen zu wählen.
  - Geändert in 4.56.8: Wird das Bearbeiten gesperrt, während der Dialog offen ist, sagt das eine Meldung beim Einfügen, und der Dialog bleibt mit dem Text offen.

### REQ-ELEM-046 Bausteine für Wireframes
- **Seit:** 4.44.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Oberflächen von Programmen und Apps lassen sich mit fertigen Bausteinen skizzieren.
- **Akzeptanzkriterien:**
  - Das Paket „Wireframe (Oberflächen)“ im Panel „Alle Formen“ enthält Fenster, Browser, Telefon- und Tablet-Rahmen, Navigationsleiste, Menüpunkt, Reiter, Knopf, Eingabefelder, Auswahlliste, Suchfeld, Kontrollkästchen, Optionsfeld, Schalter, Schieberegler, Fortschrittsanzeige, Tabelle, Liste, Bildplatzhalter und Meldung.
  - Jeder Baustein ist eine gewöhnliche Form: Beschriftung, Farben, Größe, Verbindungen, Sperren und Exporte verhalten sich wie bei allen Formen. Zustände wie „leer“ und „aktiv“ sind eigene Formen.
  - Das Paket lässt sich je Person und durch die Administration ausblenden (REQ-ELEM-022, Einstellung „Formenpakete“). Vorhandene Elemente bleiben dabei sichtbar.
  - Alle Bausteine sind eigene Zeichnungen aus allgemeiner Geometrie.

### REQ-ELEM-047 Wendekarten
- **Seit:** 4.45.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Eine Notiz kann eine Rückseite haben, etwa für Lernkarten oder Frage und Antwort.
- **Akzeptanzkriterien:**
  - „Zur Wendekarte machen …“ im Kontextmenü einer Notiz gibt ihr eine Rückseite mit bis zu 10.000 Zeichen. Notizstapel haben keine: Beim Umwandeln in einen Stapel fragt der Browser nach, wenn Text verloren geht. Beim Umwandeln in Form, Text oder Frame bleibt die obenliegende Seite, die andere nennt die Rückfrage.
  - Der Knopf an der Karte dreht sie für alle um. Das dürfen Bearbeitende. Wer nur kommentieren darf, dreht sie um, wenn die Karte das erlaubt. Sperren, Moderation, Prüfungen und Rolle prüft der Server.
  - Wer nicht umdrehen darf, liest die andere Seite in einem Fenster nur für sich. Enter an der gewählten Karte tut dasselbe.
  - Die Rückseite ist kein Geheimnis, und der Dialog sagt das. Sie gilt für die Rechte wie der übrige Text der Notiz: Private und verborgene Karten geben sie nicht heraus.
  - Suchen und Ersetzen auf dem Board finden beide Seiten. Bilder, PDF, PowerPoint und Visio zeigen die obenliegende Seite, der Textexport beide.
  - Geändert in 4.47.0: Auch die Suche über alle Boards findet die Rückseite.

### REQ-ELEM-048 Punkte zum Aufkleben
- **Seit:** 4.45.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Farbige Punkte zum schnellen Gewichten, ohne eine Abstimmung zu starten.
- **Akzeptanzkriterien:**
  - Das Sticker-Werkzeug bietet Punkte in sieben Farben. Ein Klick auf ein Element klebt den Punkt darauf. Er wandert mit dem Element und wird mit ihm gelöscht und kopiert. Auf freier Fläche bleibt er liegen.
  - „Punkte auswerten“ zählt je Element und Farbe, mit Sprung zum Element.
  - Ein Punkt ist ein Sticker (REQ-ELEM-012): Rechte, Sperren und Exporte gelten wie dort.
  - An etwas, das die Person nicht sehen darf, haftet kein Punkt. Der Server streicht den Bezug, ohne zu verraten, ob es das Ziel gibt.
  - Punkte sind nicht anonym, darauf weist ein Hinweis hin. Für verdeckte Stimmen gibt es Abstimmungen (REQ-MOD-002) und die Zustimmungsskala.
  - Geändert in 4.56.11: Punkte haften auch in Kopien über einen Vorlagenlink, in Bereichsvorlagen, Vorlagenpaketen und nach dem Lösen einer synchronisierten Kopie. Kam das Element nicht mit, liegen sie dort lose.
  - Geändert in 4.56.12: Mehrere mit Enter gesetzte Punkte haften jeweils an ihrer eigenen Stelle und behalten ihren Abstand, wenn das Element bewegt wird.

### REQ-ELEM-049 Ton und Video auf dem Board
- **Seit:** 4.47.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Aufnahmen liegen als Dateianhang auf dem Board und lassen sich dort abspielen.
- **Akzeptanzkriterien:**
  - Erlaubt sind MP4, WebM, MOV, MP3, M4A, OGG und WAV. Der Server erkennt sie am Inhalt und prüft sie auf Schadsoftware. Umgewandelt wird nichts: Kann der Browser eine Aufnahme nicht abspielen, was bei MOV vorkommt, bietet er sie als Datei an.
  - Die Administration kann Ton und Video abschalten und die größte Datei festlegen (1 bis 100 MB, Standard 25). Das Speicherkontingent gilt wie für andere Dateien.
  - Mehrere Dateien auf einmal lädt der Browser nacheinander hoch und zeigt, welche gerade läuft und wie weit sie ist. Ist auf dem Server kein Platz frei, wartet er und versucht es bis zu zehn Minuten lang von selbst noch einmal.
  - Das Hochladen darf so lange dauern, wie die Datei braucht, solange mindestens 64 KB je Sekunde ankommen; sonst endet es mit einer Meldung, bei Ton und Video nach 20 Sekunden, bei anderen Dateien nach 60 ([REQ-SEC-009](11-sicherheit.md)).
  - Doppelklick öffnet den Player. Nichts spielt von selbst, und auf dem Board lädt der Browser nichts davon.
  - Sonst gelten die Regeln für Dateianhänge (REQ-ELEM-017): Privates und Verborgenes, Kopien, Versionen, Einbettung, Vorlagenlink, API, Aufräumen. Wer nicht herunterladen darf, kann weiterhin abspielen; zum Abspielen erhält der Browser die Datei.
  - Angaben in der Datei, etwa Gerät oder Aufnahmeort, bleiben wie bei Office-Dokumenten unverändert. Im Inkognito-Modus lässt sich nichts hochladen.

### REQ-ELEM-050 Dokumente auf dem Board
- **Seit:** 4.51.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Längere formatierte Texte liegen als Dokument auf dem Board, neben den Inhalten, zu denen sie gehören.
- **Akzeptanzkriterien:**
  - Auf dem Board steht eine Karte mit Titel, Anfang des Textes und Länge, in veränderbarer Größe. Doppelklick, Eingabetaste oder das Kontextmenü öffnen das Dokument in einer eigenen Ansicht, zum Lesen auch für Personen, die nur ansehen oder kommentieren dürfen.
  - Formatierung: drei Stufen von Überschriften, Absätze, Aufzählungen, nummerierte Listen und Listen zum Abhaken mit Einrückung, Zitat, Trennlinie, Codeblock, dazu Fett, Kursiv, Unterstrichen, Durchgestrichen, Code und Links. Die Eingabetaste führt Listen fort und beendet sie auf einem leeren Punkt. Beim Lesen lassen sich Punkte abhaken, wenn die Person das Dokument ändern darf.
  - Eine Gliederung aus den Überschriften springt zur gewählten Stelle, beim Lesen und beim Schreiben. Alles ist mit der Tastatur erreichbar, Änderungen am Speicherstand liest ein Vorleseprogramm vor.
  - Schreiben mehrere zugleich, führt der Browser die Texte zusammen. Der Server lehnt eine Speicherung auf veraltetem Stand ab, statt fremden Text zu überschreiben. Rückgängig nimmt nur eigene Eingaben zurück. Andere sehen Änderungen nach dem Speichern, nicht Zeichen für Zeichen.
  - Zusammengeführt wird nach ganzen Wörtern: Löscht oder ersetzt eine Person etwas neben einer fremden Eingabe, bleiben beide Wörter unverstümmelt. Ändern zwei dasselbe Wort zugleich, kann das Ergebnis beide Fassungen enthalten.
  - Grenzen, die der Server prüft: 80.000 Zeichen und 2.000 einzeln formatierte Stellen je Dokument, 2 Millionen Zeichen aller Dokumente eines Boards. Zu Großes wird mit Meldung abgelehnt, nie gekürzt, auch beim Einfügen, beim Import und beim Speichern einer Vorlage. Vorhandene Vorlagen bleiben nutzbar, wenn umgeschriebene Verweise den Text verlängern.
  - Der Aufwand zum Umwandeln wächst nur im Verhältnis zur Länge, auch bei langen Folgen von Leerzeichen, `#`, Backslashes oder Backticks.
  - Den Text erhält nur, wer das Dokument öffnet, und nur, wenn die Person das Element sehen darf. Beim Laden des Boards und bei Änderungen gehen Titel, Anfang und Länge hinaus. Für fremde private und verborgene Dokumente antwortet der Server wie für gelöschte.
  - Für Änderungen gelten dieselben Sperren wie für andere Elemente: Rolle, Archiv, Moderation, Ebenen, verborgene Bereiche, Prüfungen, privater Modus und Inkognito-Modus.
  - Was beim Ende des Inkognito-Modus noch nicht gespeichert war, übernimmt der Server ohne Namen nicht mehr, auch nicht kurz danach. Der Browser fragt, ob er es mit Namen speichern soll.
  - Entfällt das Schreibrecht, solange etwas ungespeichert ist, sagt die Ansicht das. Der Text bleibt sichtbar, Schließen und Verlassen der Seite weisen darauf hin, und nach dem Ende der Sperre wird er gespeichert.
  - Kopien von Elementen, Boards und Ordnern, Vorlagen, Bereichsvorlagen, Vorlagenpakete, Versionen, Rückgängig und Wiederherstellen übernehmen den ganzen Text. Ist der Text nicht mehr zugänglich, wird das abgelehnt und gemeldet, statt ein leeres Dokument anzulegen. Das gilt auch für eigene private Dokumente, die gelöscht wurden, bevor der Server neu gestartet oder das Board entladen hat: Private Inhalte hebt er nach dem Löschen nicht auf. Einbettungen, Displays und die Vorschau eines Vorlagenlinks zeigen nur die Karte.
  - Die Suche über alle Boards findet den ganzen Text, die Suche im geöffneten Board Titel und Anfang.
  - Nicht vorgesehen sind Tabellen, Bilder und Farben im Dokument, Schreibmarken anderer Personen, Kommentare an Textstellen und Benachrichtigungen durch @Name.
  - Geändert in 4.56.8: Wird ein Dokument gelöscht und zurückgeholt, während jemand schreibt, geht das Schreiben weiter. Bleibt es gelöscht, wird der ungespeicherte Text zum Kopieren angeboten, auch wenn das Dokument schon geschlossen war. Schreiben andere davor, bleibt die Markierung auch bei offenem Dialog auf denselben Wörtern. Nach einer Sperre geht das Schreiben an derselben Stelle weiter.
  - Geändert in 4.56.10: Tab im Text führt zum nächsten Knopf und verlässt den Dialog nicht. Im Link-Dialog ist die vorgeschlagene Adresse markiert.

### REQ-ELEM-051 Synchronisierte Kopien
- **Seit:** 4.53.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Ein Ausschnitt eines Boards erscheint an anderer Stelle desselben oder eines anderen Boards und folgt dem Original.
- **Akzeptanzkriterien:**
  - Ausgangspunkt ist ein Element, eine Auswahl oder ein Frame samt Inhalt. Das Kontextmenü fügt die Kopie auf demselben Board ein oder legt sie für ein anderes Board in die Zwischenablage. Anlegen können Konten, die den Inhalt des Originals kopieren dürfen, Gäste nicht.
  - Die Kopie ist schreibgeschützt. Verschieben, Skalieren, Sperren und Löschen gehen, der Inhalt ändert sich nur am Original. „Zum Original“, Doppelklick oder die Eingabetaste öffnen es an der richtigen Stelle.
  - Änderungen am Original erscheinen gebündelt nach wenigen Sekunden. Kommt später etwas in einen kopierten Frame hinein, erscheint es auch in der Kopie.
  - **Rechte:** Den Inhalt liefert der Server jeder Person einzeln und nur, wenn sie das Board des Originals in diesem Augenblick öffnen darf und es schon kennt: als Besitzer, Mitglied, über Team oder Arbeitsbereich oder weil sie es schon einmal geöffnet hat. Ein offener Link allein oder das Recht der Administration, jedes Board zu öffnen, genügt nicht.
  - Alle anderen sehen einen neutralen Platzhalter. Er unterscheidet nicht, ob das Recht fehlt oder das Original gelöscht, verborgen oder im Papierkorb ist. Gäste sehen Kopien nur, wenn das Original auf demselben Board liegt.
  - Ein Entzug wirkt sofort, auch bei offenem Board. Ohne Verbindung zum Server verschwindet der Inhalt spätestens nach drei Minuten, bei einer eindeutigen Ablehnung gleich.
  - Gespeichert ist auf dem Zielboard nur eine zufällige Kennung, weder Inhalt noch Name oder Adresse des Originals. Die Meldung über eine Änderung nennt beides nicht und geht nur an Personen, die den Inhalt zuletzt erhalten haben.
  - Private und verborgene Inhalte, Kommentare, Reaktionen, Zuständige und Autoren gehören nie zum Ausschnitt, auch nicht für Personen, die sie am Original sehen. Von Dokumenten und Dateien erscheint nur die Karte. Linien erscheinen, wenn beide Enden im Ausschnitt liegen. Eigene Kartenfelder fehlen.
  - Vorschaubilder, Einbettungen, Displays, Vorlagen, Bereichsvorlagen, Vorlagenpakete, die Wiedergabe früherer Stände, die Suche, die öffentliche API und PowerPoint- und Visio-Dateien zeigen nur den Platzhalter. Bild- und PDF-Exporte enthalten den Inhalt, wenn die exportierende Person ihn am Original kopieren darf.
  - Vorlagen und die öffentliche API enthalten auch die Kennung nicht. Duplizierte Boards und JSON-Dateien behalten sie, damit die Verbindung bestehen bleibt; sie gewährt niemandem Zugriff.
  - Eine Kopie in einer Kopie bleibt ein Platzhalter. Kreise können dadurch nicht entstehen.
  - „Verbindung lösen“ ersetzt die Kopie nach Rückfrage durch eigene Elemente in der Größe des Originals. Nötig sind „Bearbeiten“ am Zielboard und das Recht, das Original zu kopieren. Hat das Original eine höhere Vertraulichkeitsstufe als das Zielboard, lehnt der Server ab. Dateien und eigene Kartenfelder kommen nur auf demselben Board mit. Linien an der Kopie behalten ein freies Ende. Geändert in 4.55.3: Enthält das Original etwas über den Größengrenzen, bleibt die Kopie bestehen, und eine Meldung sagt es.
  - Grenzen: 200 ausgewählte Elemente, je Kopie 1.000 Elemente und 5 MB, je Board 100 Kopien, je Person und Board 300 verschiedene Ausschnitte. Wird ein Original zu groß, sagt der Platzhalter das, gekürzt wird nicht.
  - Das Ansehen einer Kopie zählt am Original weder als Besuch noch als Nutzung des Links.

### REQ-ELEM-052 Tabellenzeilen ordnen, filtern und gruppieren
- **Seit:** 4.70.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Zeilen einer Tabelle lassen sich für alle ordnen. Wer nur etwas nachsehen will, filtert, gruppiert und ordnet für sich allein, ohne das Board zu ändern.
- **Akzeptanzkriterien:**
  - **Für alle ordnen:** Das Spaltenmenü ordnet auf- oder absteigend, „Zeilen ordnen …“ nach bis zu drei Spalten. Das wirkt einmal, später Eingetragenes rückt nicht von selbst nach.
  - Zahlen ordnen sich nach ihrem Wert, Daten nur in Spalten vom Typ „Datum“, sonst wie Text. Darauf weist der Dialog hin. Auswahlwerte ordnen sich in der Reihenfolge ihrer Liste, Text nach den Regeln der eingestellten Sprache. Was nicht zum Typ passt, steht danach, Leeres immer zuletzt. Bei Gleichstand bleibt die Reihenfolge.
  - Kopfzeile sowie leere Zeilen und Ergebniszeilen am Ende bleiben stehen. Formate, Zeilenhöhen und Bezüge in Formeln wandern mit ihrer Zeile.
  - Abgelehnt wird es mit Hinweis, wenn dabei über mehrere Zeilen verbundene Zellen zerrissen oder eine Formel danach mit anderen Zeilen rechnen würde. Steht schon alles in dieser Reihenfolge, wird nichts gesendet.
  - **Zusammenarbeit:** Schreibt jemand gleichzeitig in eine Zelle, bleibt die Eingabe bei ihrer Zeile, auch mit offenem Editor. Ordnen zwei Personen dieselben Zeilen, gilt, was später beim Server eintrifft. Seiten, die vor dem Update geöffnet wurden, erhalten den ganzen Stand; was sie davor begonnen haben, nimmt der Server mit Hinweis nicht an.
  - Rückgängig und Wiederholen stellen nur die Reihenfolge um, was andere inzwischen geschrieben oder eingefügt haben, bleibt. Hat jemand dieselben Zeilen danach anders geordnet, bleibt es dabei, mit Hinweis.
  - Liegen mehrere gewählte Zeilen danach nicht mehr beisammen, bleibt nur die aktive Zelle gewählt.
  - Der Server prüft Rolle und Sperren wie bei anderen Änderungen und nimmt nur vollständige Umordnungen von höchstens 200 Zeilen an.
  - **Tabellenansicht:** „Tabellenansicht …“ zeigt eine Tabelle in einem Dialog. Sie steht allen offen, die die Tabelle sehen, auch mit der Rolle „Ansehen“, als Gast und bei gesperrten Tabellen. Wer nicht bearbeiten darf, öffnet sie per Doppelklick auf die Tabelle oder im Kontextmenü unter den Reaktionen.
  - Die Knöpfe in den Spaltenköpfen ordnen auf-, absteigend und wieder wie auf dem Board. Gruppen lassen sich zuklappen und nennen ihre Anzahl. Gefiltert wird nach Text und nach Werten einzelner Spalten, die Zahl der Treffer steht dabei. Mit Filter entfallen Ergebniszeilen, sie gälten für alle Zeilen.
  - Die Ansicht ändert nichts am Board, für andere oder in Exporten. Ordnung und Gruppierung merkt sich der Browser bis zum Abmelden, Filter nicht, weil sie Namen enthalten können.
  - Sie zeigt nur, was der Browser ohnehin hat. Für verborgene Tabellen öffnet sie nicht. Wird die Tabelle gelöscht oder verborgen, schließt sie sich mit Hinweis.
  - Änderungen anderer erscheinen sofort, Rollposition und ein gewählter Filterwert bleiben dabei stehen. Baut jemand die Tabelle um, bleiben Ordnung, Gruppierung und Filter bei ihrer Spalte, und ein Klick trifft weiter die gezeigte Zeile.
  - Alles geht mit der Tastatur: Pfeiltasten wandern durch die Zeilen, die Eingabetaste springt zur Zeile auf dem Board. Bildschirmleser erfahren die Ordnung am Spaltenkopf und nach jedem Ordnen eine Ansage.
