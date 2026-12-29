# 07 – Export und Import

### REQ-IO-001 Bild-Export
- **Seit:** 1.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - PNG des ganzen Boards (doppelte Auflösung, max. 8000 px) oder der Auswahl; SVG des ganzen Boards.
  - Der Export enthält keine Kommentare und keine verwaisten Verbindungen.
  - Geändert in 4.16.0: SVG und JSON melden das Ergebnis wie PNG. Ein leeres Board meldet „Nichts zu exportieren“.
  - Geändert in 4.22.0: Der Besitzer kann alle Exporte (REQ-IO-001 bis 003, 008, 009, 011 und 012) auf Bearbeitende oder sich selbst beschränken ([REQ-BOARD-019](08-boards-teilen.md)).

### REQ-IO-002 PDF-Export
- **Seit:** 1.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Jeder Frame wird zu einer Seite im Querformat; ohne Frames wird das ganze Board eine Seite.
  - Die Erzeugung läuft über den Druckdialog des Browsers und verletzt die Content-Security-Policy nicht.
  - Geändert in 4.16.0: Der Menüpunkt heißt „PDF drucken (Text markierbar)“. Die Seiten gehen als Vektorgrafik in den Druck, so bleibt der Text im Ergebnis markierbar. Die PDF-Datei ohne Druckdialog beschreibt [REQ-IO-009](#req-io-009-pdf-datei).
  - Geändert in 4.16.0: Eine Druckseite enthält nur die Bilder, die auf ihr liegen. Der Druckdialog öffnet sich, wenn die Bilder geladen sind, spätestens nach 30 Sekunden.
  - Geändert in 4.56.10: Auch in Firefox gibt es je Folie genau eine Seite, ohne leere Seite dahinter.

### REQ-IO-003 JSON-Backup und Import
- **Seit:** 1.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Export aller Elemente als JSON-Datei.
  - Import in ein bestehendes Board (an der Ansichtsmitte) oder als neues Board über die Übersicht; Dateien früherer Versionen (`*.dlzboard.json`) werden akzeptiert.
  - Importierte Inhalte werden geprüft wie alle anderen Eingaben ([REQ-SEC-010](11-sicherheit.md), [REQ-UPL-001](12-uploads-virenschutz.md)).
  - Betrachter können nicht importieren.
  - Geändert in 4.16.0: Exportieren und Importieren sind im Boardmenü getrennt. „Inhalte aus Datei importieren“ erzeugt bearbeitbare Elemente, „Datei als Anhang einfügen“ legt die Datei selbst ab. Betrachter sehen „Importieren“ nicht.
  - Geändert in 4.55.2: Export und Import nennen, was fehlt: Inhalte von Dateianhängen, Bilder und Sprachnachrichten in Kommentaren, Sprechernotizen, beim Import außerdem Kommentare (in ein bestehendes Board), ungültige oder doppelte Elemente, abgewiesene Bilder sowie Kartenfelder, Ebenen und Labels über der Höchstzahl. Fehlt nichts, erscheint kein Dialog. Die Zahl der Sprechernotizen erfährt nur, wer das Board bearbeiten darf.
  - Geändert in 4.55.3: Ein Board darf beim Anlegen höchstens 100.000 Elemente enthalten. Große Importe dürfen über langsame Leitungen länger als eine Minute dauern, solange stetig etwas ankommt.
  - Geändert in 4.55.3: Elemente über den Grenzen aus REQ-CANVAS-001 und REQ-EDIT-003 kommen beim Import nicht mit und werden mit ihrer Zahl genannt. Das gilt auch für ein neues Board aus einer Vorlage.
  - Geändert in 4.55.5: Lehnt die Prüfung beim Import auf der Startseite Bilder ab, erscheinen auch die übrigen Hinweise zum Import, und das Board öffnet sich erst danach.
  - Geändert in 4.55.5: Export und eigene Vorlagen nennen auch Dokumente, deren Inhalt sich nicht laden ließ.
  - Geändert in 4.56.2: Die Datei enthält auch die Notizen zum Board und die Startansicht. Ein neues Board übernimmt beide; Verweise der Notizen auf mitgekommene Elemente führen auf das neue Board. Beim Import in ein bestehendes Board bleiben sie weg und werden genannt.
  - Geändert in 4.56.5: Eine Datei, die kein Board enthält, lehnt auch die Übersicht mit einer Meldung ab, statt ein leeres Board anzulegen.
  - Geändert in 4.56.6: Die Verknüpfung einer Karte mit einem Konto bleibt beim Import nur, wenn die Person aus einem gemeinsamen Team oder Board bekannt ist und so heißt. Sonst bleibt der Name. Auch Personen, die einem gemeinsamen Arbeitsbereich direkt angehören, zählen. Beim Einfügen aus der Zwischenablage einer anderen Installation bleibt nur der Name.
  - Geändert in 4.56.11: Auch das Herunterladen mehrerer Boards enthält Notizen zum Board und Startansicht und nennt zusammengefasst, was den Dateien fehlt. Enthält ein Board Links auf eigene Elemente, nennt die Datei seine Kennung; Links und Verweise der Notizen auf andere Boards bleiben beim Import unverändert.
  - Geändert in 4.56.11: Reaktionen, die Nummern erwähnter Personen und der Status von Frames kommen beim Import nicht mit. Linien, deren Ziel fehlt, entfallen und zählen zu den ungültigen Elementen.

### REQ-IO-004 Vorschaubilder
- **Seit:** 1.0.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Einige Sekunden nach einer Änderung erzeugt der Browser ein Vorschaubild für die Board-Übersicht und lädt es hoch (Prüfung wie ein Upload).
  - Geändert in 4.0.0: Hat ein Board Inhalt, aber noch kein Vorschaubild (z. B. aus einer Vorlage erstellt, importiert oder kopiert), erzeugt es der Browser einer bearbeitenden Person einige Sekunden nach dem Öffnen – ohne dass erst etwas geändert werden muss.
  - Geändert in 4.0.2: Boards aus Vorlagen erhalten ihr Vorschaubild bereits beim Anlegen auf der Startseite; andere Boards ohne Vorschaubild erzeugen es direkt nach dem Laden (nicht erst nach der Wartezeit für Änderungen).

### REQ-IO-005 Karten aus CSV importieren
- **Seit:** 3.2.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Aufgaben aus Tabellen oder Ticketsystemen (z. B. Excel, Jira, Azure DevOps) als Karten auf das Board holen.
- **Akzeptanzkriterien:**
  - Eingabe als CSV-Datei oder eingefügter Text; Trennzeichen Komma, Semikolon oder Tab werden erkannt; Felder in Anführungszeichen dürfen Trennzeichen und Zeilenumbrüche enthalten.
  - Spalten werden über deutsche und englische Namen zugeordnet: Titel/Summary, Beschreibung, Zuständig/Assignee, Status, Fällig/Due Date, Story Points, Priorität, Schlüssel/Issue Key, Labels (auch mehrere Label-Spalten). Ohne erkennbare Kopfzeile wird jede Zeile zu einer Karte.
  - Datumsangaben im Format JJJJ-MM-TT, TT.MM.JJJJ und im Jira-Format werden übernommen; Prioritätsnamen (z. B. Highest, Blocker, Hoch, Low) werden auf die vier Prioritäten abgebildet.
  - Vorschau der erkannten Anzahl; optional Anordnung nach Status in Spalten (Kanban). Höchstens 500 Karten je Import.
  - Geändert in 4.56.6: Ohne Anordnung nach Status überlappen sich auch hohe Karten nicht.
  - Geändert in 4.56.8: Spalten mit dem Namen eines eigenen Kartenfelds füllen dieses Feld, auch wenn der Name sonst etwas anderes bedeutet (REQ-PROJ-011); nur der Titel bleibt Titel. Umbrüche in einzeiligen Angaben werden zu Leerzeichen. Eine Datei ersetzt eigenen Text nur nach Rückfrage. Wird das Bearbeiten gesperrt, während der Dialog offen ist, sagt das eine Meldung beim Einfügen, und der Dialog bleibt mit dem Text offen.
  - Geändert in 4.56.11: Eigene Kartenfelder mit den Namen „Art“, „Frame“ oder „Link“ erhalten beim Einlesen des eigenen Exports ihren Wert und nicht den der gleichnamigen festen Spalte.

### REQ-IO-006 Import aus draw.io
- **Seit:** 4.4.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Geändert in 4.18.0: Der draw.io-Import bildet auch die Flussdiagramm-Formen und weitere Formen auf den neuen Katalog ab, Unbekanntes wird zum Rechteck.
  - `.drawio`-Dateien, auch komprimiert und mit mehreren Seiten, werden zu bearbeitbaren Formen, Texten, Frames und angedockten Verbindungen. Beschriftungen kommen als reiner Text.
  - Geändert in 4.20.0: Die Drehung von Formen, Texten und Bildern (Stil `rotation`) wird übernommen (REQ-EDIT-026).
  - Geändert in 4.55.5: Knicke und freie Enden von Linien in Rahmen und Gruppen liegen an ihrer Stelle. Bei Farbpaaren für helles und dunkles Design gilt die helle Farbe. Ein Dialog nennt, was fehlt oder vereinfacht ist: Bilder, die nur als Adresse oder SVG vorliegen, weitere Beschriftungen einer Linie, Beschriftungen von Gruppen und Farben in anderer Schreibweise.
  - Geändert in 4.56.1: Zeilen aus HTML-Beschriftungen bleiben getrennt, auch wenn die erste ohne eigenen Block dasteht. Mehrere Seiten liegen auch bei negativen Koordinaten nebeneinander. Relative Lagen (etwa Anschlüsse am Rand) gelten als Anteil der Form darunter. Richtung und Spiegelung von Formen kommen an, soweit das Board sie kennt; der Dialog nennt die übrigen. Inhalte ausgeblendeter Ebenen fehlen wie beim Visio-Import und werden genannt.
  - Geändert in 4.56.5: Eine draw.io-Datei lässt sich auch auf das Board ziehen.

### REQ-IO-007 Import aus PowerPoint
- **Seit:** 4.4.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - `.pptx`-Dateien: Jede Folie wird ein Frame; Texte, Formen, Bilder, Linien, Tabellen und Gruppen bleiben bearbeitbar. Nicht Übernommenes wird gezählt. Das alte Format `.ppt` wird nicht unterstützt.
  - Möglich im Board und auf der Startseite (neues Board). Die Datei wird im Browser gelesen, beschädigte Dateien ergeben eine klare Meldung.
  - Geändert in 4.20.0: Die Drehung von Formen, Texten und Bildern (`rot`) wird übernommen; in ungleich gestreckten Gruppen bleiben sie gerade.
  - Geändert in 4.55.3: Tabellen werden bis 200 Zeilen und 50 Spalten übernommen, größere zählen als nicht vollständig übernommen. Bilder zählen je Verwendung, zusammen bis 100 MB; weitere werden als nicht übernommen gezählt.
  - Geändert in 4.55.5: Ein Dialog nennt getrennt, was fehlt: Folien, Bilder, Sprechernotizen und andere Inhalte. Leere Platzhalter zählen nicht mit. Ausgeblendete Folien bleiben ausgeblendet; Linien behalten ihre Enden und ihre Strichart.
  - Geändert in 4.56.1: Der Frame erhält die Hintergrundfarbe der Folie, ihres Layouts oder Masters. Textfelder behalten ihre Füllung, mit Rahmen oder nur durchscheinender Fläche werden sie zu Formen. Bilder behalten Zuschnitt und Deckkraft, Formen Umriss, Strichstärke, Strichart, Deckkraft, Eckenradius und Ausrichtung des Textes. Gedrehte und gespiegelte Gruppen und Linien liegen an ihrer Stelle, gewinkelte Verbinder behalten ihre Knicke. Schriftgrößen ohne eigene Angabe kommen aus Layout, Master oder Vorgabe (18 Punkt). Bilder behalten runde Ecken. Der Dialog nennt zusätzlich unbekannte Formen und Bildumrisse, Verläufe und Muster, vereinfachte Hintergründe und Inhalte, deren Drehung oder Spiegelung sich nicht abbilden ließ.

### REQ-IO-008 Export nach PowerPoint
- **Seit:** 4.4.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Jeder Frame wird eine Folie (16:9), ohne Frames das ganze Board. Notizen, Text, Formen, Linien, Bilder und Tabellen bleiben bearbeitbar, alles andere kommt als Bild. Private Inhalte und verborgene Bereiche fehlen.
  - Geändert in 4.18.0: Formen mit passender PowerPoint-Vorlage bleiben als Form bearbeitbar, die übrigen kommen als Bild. Eine Beschriftung unter der Form gehört mit ins Bild.
  - Geändert in 4.18.0: Allgemeine Symbole kommen in SVG als Vektor, in PNG, PDF und PPTX als Bild. Alle Exporte warten auf die Symboldatei (REQ-ELEM-023).
  - Geändert in 4.19.0: Gleiches gilt für Fachsymbole und eigene Formenpakete (REQ-ELEM-024, REQ-ADMIN-014). Fehlt ein gelöschtes eigenes Paket, zeigt der Export den Platzhalter.
  - Geändert in 4.20.0: Gedrehte Notizen, Texte, Formen und Bilder behalten ihre Drehung (`rot`); eingeklappte Mindmap-Äste fehlen (REQ-ELEM-025).
  - Geändert in 4.16.0: Der Frame-Titel steht im Titelfeld der Folie (Platzhalter `title`, sichtbar in der Gliederung von PowerPoint), die Inhalte rücken darunter. Folien ohne Titel und der Export ohne Frames nutzen die ganze Fläche.
  - Geändert in 4.20.0: Bilder tragen ihre Bildbeschreibung als Alternativtext, Listenpunkte in Notizen, Texten und Formen einen hängenden Einzug (REQ-ELEM-026, REQ-EDIT-024).
  - Geändert in 4.45.0: Beschriftungen von Linien werden als bearbeitbare Textfelder ausgegeben, in lesbarer Farbe auf dem Untergrund der Linie. Bei Kurven, die hier gerade sind, stehen sie auf der geraden Linie.
  - Geändert in 4.21.0: Ausgeblendete Folien sind enthalten und in PowerPoint als ausgeblendet gekennzeichnet (`show="0"`). Die Deckkraft kommt als Alphawert mit (REQ-MOD-013, REQ-ELEM-027).
  - Geändert in 4.34.0: Die Schriftart kommt mit (REQ-EDIT-032).
  - Geändert in 4.55.5: Linien behalten ihre Enden und Linien wie Formen ihre Strichart (gestrichelt, gepunktet). Querstrich und Krähenfuß gibt es in PowerPoint nicht, sie werden zum Pfeil. Sprache der Texte und Namen der Objekte folgen der Sprache der Oberfläche.
  - Geändert in 4.56.1: Die Folie trägt die Farbe ihres Frames, Titel und automatische Schriftfarben richten sich danach. Swimlanes kommen als Linien und Textfelder mit. Tabellen behalten Zellfarben, Schriftfarbe, -größe und -schnitt, Ausrichtung und Zeilenhöhen. Linienstärken wachsen mit dem Maßstab der Folie, Text in Notizen und Formen behält seine senkrechte Ausrichtung.

### REQ-IO-009 PDF-Datei
- **Seit:** 4.16.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Das Board als PDF-Datei laden, ohne Druckdialog und ohne nachgeladene Bibliothek.
- **Akzeptanzkriterien:**
  - „Als PDF-Datei“ lädt eine Datei mit einer Seite je Frame, in der Reihenfolge der Frames und in der Größe des Frames. Ohne Frames steht das ganze Board auf einer Seite.
  - Frame-Titel sind Lesezeichen der Datei, Titel ohne Namen heißen „Folie n“. Der Boardname ist der Dokumenttitel.
  - Jede Seite ist ein Bild der vorhandenen Darstellung (JPEG). Text lässt sich darin nicht markieren, dafür gibt es „PDF drucken (Text markierbar)“.
  - Die Datei entsteht im Browser. Es kommt keine Abhängigkeit hinzu, die Content-Security-Policy bleibt unverändert.
  - Große Boards: Höchstens 2400 Pixel je Seite, ab 31 Seiten 1600. Die Seiten werden nacheinander gerendert. Über 300 MB bricht der Export mit einem Hinweis ab.
  - Private Inhalte, verborgene Bereiche und Kommentare fehlen wie beim Export nach PowerPoint.
  - Geändert in 4.21.0: Ausgeblendete Folien fehlen, ebenso beim Drucken. Die Meldung nennt ihre Zahl; sind alle ausgeblendet, entsteht keine Datei (REQ-MOD-013).
  - Geändert in 4.42.0: Gekennzeichnete Überschriften (REQ-ELEM-042) stehen als verschachtelte Lesezeichen unter ihrer Seite.

### REQ-IO-010 Öffentliche API
- **Seit:** 4.21.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Programme lesen und ändern Boards über `/api/v1` mit einem persönlichen Zugriffstoken ([REQ-AUTH-016](09-konten-anmeldung.md)). Anleitung: [docs/api.md](../api.md), Beschreibung aller Felder: [docs/openapi.yaml](../openapi.yaml). Sicherheit: [REQ-SEC-015](11-sicherheit.md).
- **Akzeptanzkriterien:**
  - Boards: auflisten, lesen, anlegen, umbenennen. Elemente: auflisten (Filter nach Typ), lesen, anlegen, ändern, löschen. Kommentare: lesen. Löschen von Boards und Freigaben gehören nicht dazu.
  - Listen sind geblättert (`limit` 1–200, Standard 50; `cursor`, `nextCursor`) und nach Kennung geordnet, sodass nichts doppelt oder ausgelassen wird, was die ganze Zeit vorhanden ist.
  - Eingabe und Ausgabe sind Positivlisten. Unbekannte Felder werden mit 400 abgelehnt, interne Felder nie ausgegeben. Ein geändertes Element ändert nur die genannten Felder.
  - Änderungen erscheinen sofort bei allen, die das Board offen haben. Autor ist die Person, der das Token gehört.
  - Stifteingaben, Dateien und Diagramme lassen sich lesen, verschieben und löschen, aber nicht anlegen. Beim Löschen verschwinden angeschlossene Verbinder mit, die Antwort nennt alle gelöschten Kennungen.
  - Fehler haben eine einheitliche Form `{ error: { code, message, requestId } }`; `code` ist zugesagt.
  - Innerhalb von v1 werden Felder und Codes weder umbenannt noch entfernt.
  - Geändert in 4.22.0: Elemente und Kommentare zu lesen gilt als Export. Darf die Person auf dem Board nicht kopieren, antwortet die API mit 403 `copy_restricted`; Board lesen und Ändern bleiben möglich.
  - Geändert in 4.32.0: Der Typ `link` (Karte zu einer Webadresse) lässt sich lesen, anlegen und ändern. Die API ruft die Adresse nicht auf.
  - Geändert in 4.55.2: Beim Anlegen von Boards und Elementen verhindert die Kopfzeile `Idempotency-Key` doppelte Einträge: Eine Wiederholung innerhalb von 24 Stunden liefert das schon Angelegte in seinem heutigen Stand (Kopfzeile `Idempotency-Replayed`) und prüft die Rechte neu. Inzwischen Gelöschtes entsteht nicht neu (404), derselbe Schlüssel mit anderem Inhalt wird abgelehnt (422). Gespeichert werden je Token höchstens 10.000 Schlüssel, nur als Hash und ohne Inhalte.
  - Geändert in 4.56.3: Eine Wiederholung mit `Idempotency-Key` antwortet auch bei eingeschränktem Kopieren mit 201 und dem angelegten Element, wie die erste Anfrage.
  - Geändert in 4.56.3: Startet der Server neu, hat auch diese Antwort die zugesagte Form (Code `restarting`, `Retry-After`). Zugleich Geändertes ergibt 409 statt 500. Elemente mit großen Bildern dürfen länger als 60 Sekunden brauchen, solange ein Mindesttempo ankommt. Die Beschreibung nennt alle Codes und Grenzen und sagt `link` und Farben nur so zu, wie der Server sie annimmt.
  - Geändert in 4.67.0: `basedOn` nennt beim Ändern den Text, aus dem der neue entstand. Hat ihn inzwischen jemand geändert, führt der Server beides zusammen. Ohne die Angabe ersetzt der gesendete Text den bisherigen.

### REQ-IO-011 CSV-Export
- **Seit:** 4.21.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Inhalte des Boards und einzelne Tabellen lassen sich in Tabellenprogrammen weiterverwenden.
- **Akzeptanzkriterien:**
  - „Exportieren“ im Boardmenü bietet „Als CSV-Tabelle“ und bei einer Auswahl „Auswahl als CSV“, das Kontextmenü „Als CSV
    exportieren“. Ein gewählter Frame nimmt seinen Inhalt mit. Verfügbar für alle, die auch die übrigen Exporte haben.
  - Spalten: Art, Frame, Text, Beschreibung, Status, Zuständig, Beginn, Fällig am, Priorität, Story Points, Schlüssel,
    Schlagwörter, Link. Eine Zeile je Element mit lesbarem Inhalt; Zeichnungen, Linien ohne Beschriftung und Bilder ohne
    Beschreibung fehlen. Reihenfolge: Frames wie im Panel, jeder gefolgt von seinem Inhalt von oben nach unten, zuletzt, was in
    keinem Frame liegt. Die Spalte „Frame“ nennt nur Frames, die selbst in die Datei dürften (nicht privat, nicht verborgen).
  - „Tabelle als CSV exportieren“ bei einer gewählten Tabelle schreibt deren Zeilen und Spalten; Formeln erscheinen als Ergebnis.
  - UTF-8 mit BOM, Zeilenende CRLF, Maskierung nach RFC 4180. Trennzeichen ist das Semikolon, wo die Sprache der Oberfläche ein
    Dezimalkomma hat, sonst das Komma.
  - Schutz vor Formeln: Zellen, die mit =, +, - oder @ (auch nach Leerraum oder in Vollbreite), Tabulator oder Wagenrücklauf
    beginnen, bekommen ein Hochkomma davor. Reine Zahlen wie „-5“ bleiben Zahlen.
  - Private Elemente, verborgene Bereiche, eingeklappte Mindmap-Äste und Kommentare fehlen wie im PDF.

### REQ-IO-012 Als Bild oder Text kopieren
- **Seit:** 4.21.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Die Auswahl gelangt ohne Umweg über eine Datei in andere Programme.
- **Akzeptanzkriterien:**
  - Das Kontextmenü bietet unter „Exportieren“ „Als Bild kopieren“ (PNG, doppelte Auflösung, weißer Grund) und „Als Text
    kopieren“. Strg+C kopiert weiterhin Board-Elemente.
  - Der Text steht in Lesereihenfolge (Frames wie im Panel, jeder gefolgt von seinem Inhalt von oben nach unten), bei Karten mit
    Beschreibung, Tabellen mit Tabulatoren zwischen den Spalten.
  - Private Elemente, verborgene Bereiche, eingeklappte Äste und Kommentare fehlen wie im PDF.
  - Kann oder erlaubt der Browser das Kopieren von Bildern nicht, sagt das eine Meldung und bietet die PNG-Datei an. Text wird
    ohne sichere Verbindung über den alten Kopierbefehl versucht; scheitert auch er, sagt das eine Meldung.
  - Bewusst angenommenes Restrisiko: Anders als beim CSV-Export steht vor Zellen, die ein Tabellenprogramm als Formel lesen könnte, kein Hochkomma. Das gilt auch für Strg+C in Tabellen. Derselbe Text geht an Textprogramme und zurück aufs Board und bliebe dort nicht unverändert.

### REQ-IO-013 Tabelle aus Datei
- **Seit:** 4.25.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Tabellen aus Tabellenprogrammen kommen ohne Umweg über die Zwischenablage auf das Board.
- **Akzeptanzkriterien:**
  - „Importieren“ im Boardmenü bietet „Tabelle aus Datei“ für .xlsx, .ods, .csv, .tsv und .txt bis 20 MB. Gelesen wird im Browser.
  - Hat die Datei mehrere Blätter mit Inhalt, fragt ein Dialog nach dem Blatt. Ausgeblendete Blätter in Excel-Dateien fehlen.
  - Übernommen werden Werte: von Formeln das gespeicherte Ergebnis, Datum, Uhrzeit, Prozent und Nachkommastellen nach dem Zellformat.
    Farben, verbundene Zellen, Währungszeichen und Tausenderpunkte aus Excel kommen nicht mit.
  - Leere Ränder fallen weg. Übernommen werden höchstens 200 Zeilen und 50 Spalten, die Meldung nennt eine Kürzung. Sehr
    große Textmengen (über 2 Mio. Zeichen) werden je Zelle gekürzt.
  - Spaltenbreite und Zeilenhöhe richten sich nach dem Inhalt.
  - Text, der mit = beginnt, wird nicht zur Formel: Er bekommt ein Hochkomma davor. Das Hochkomma, das der CSV-Export vor +, - und @
    setzt, entfällt beim Einlesen.
  - CSV: Trennzeichen Semikolon, Komma oder Tabulator, auch über eine Zeile `sep=`; Zeichensatz UTF-8, UTF-16 oder Windows-1252.
  - Alte Excel-Dateien (.xls), Dateien mit Kennwort und beschädigte Dateien nennt eine verständliche Meldung.
  - Geändert in 4.55.5: Eine Zelle fasst wie auf dem Board 10.000 Zeichen. Wird Text gekürzt, nennt es die Meldung.
  - Geändert in 4.56.1: Zahlen behalten beim Einlesen und im CSV-Export ihren Wert. Wäre die Schreibweise mit genau drei Nachkommastellen als Tausender lesbar, folgt eine Null („1,0850“). Gerundet wird kaufmännisch wie in Tabellenprogrammen.
  - Geändert in 4.56.1: Ein Datum erscheint als `JJJJ-MM-TT`, wo die Sprache Schrägstriche schreibt.
  - Geändert in 4.56.1: Das Trennzeichen einer CSV-Datei wird aus mehreren Zeilen bestimmt, Dezimalkommas in der ersten Zeile stören nicht.

### REQ-IO-014 Export als Visio-Zeichnung
- **Seit:** 4.34.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Diagramme lassen sich in Programmen weiterbearbeiten, die `.vsdx` lesen.
- **Akzeptanzkriterien:**
  - „Als Visio-Zeichnung“ legt das ganze Board auf ein Blatt. Über 200 Zoll Kantenlänge wird es verkleinert.
  - Notizen, Texte, Frames, Tabellen, Linien und die meisten Formen bleiben bearbeitbar, mit Farbe, Drehung, Deckkraft, Schriftart, einzeln formatierten Wörtern und Links. Textmarker fehlen. Karten, Symbole, Diagramme, Code, Zeichnungen, sehr große Tabellen und Formen mit überlappenden Flächen kommen als Bild.
  - Linien behalten Verlauf und Enden, kleben aber nicht an den Formen.
  - Private Inhalte, verborgene Bereiche und Kommentare fehlen. Ist das Kopieren eingeschränkt, fehlt der Menüpunkt wie bei allen Exporten.
  - Was sich nicht übernehmen ließ, zählt die Meldung.
  - Die Datei entsteht im Browser. `npm run test:vsdx` prüft Aufbau und Maskierung in der CI.
  - Geändert in 4.55.5: Die Namen der Formen folgen der Sprache der Oberfläche.
  - Geändert in 4.56.1: Swimlanes eines Frames kommen als Linien und Textfelder mit.

### REQ-IO-015 Einzelne Frames exportieren
- **Seit:** 4.42.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Ausgewählte Frames lassen sich ohne den Rest des Boards ausgeben.
- **Akzeptanzkriterien:**
  - Sind Frames ausgewählt, bieten „Mehr“ und das Export-Menü sie als PDF (eine Seite je Frame, in der Reihenfolge des Panels) und als PNG (eine Datei je Frame, genau der Ausschnitt des Frames) an.
  - Es gelten die Regeln der übrigen Exporte: Privates, verborgene Bereiche und Kommentare fehlen, und bei eingeschränktem Kopieren fehlen die Einträge.
  - Eine eigens ausgewählte ausgeblendete Folie wird mit ausgegeben.

### REQ-IO-016 Export als BPMN-Datei
- **Seit:** 4.44.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Mit BPMN-Formen gezeichnete Prozesse lassen sich als BPMN-2.0-Datei an andere Werkzeuge weitergeben.
- **Akzeptanzkriterien:**
  - Das Export-Menü gibt das ganze Board oder die Auswahl als `.bpmn` aus. Bei ausgewählten Frames ist ihr Inhalt dabei.
  - Die Datei enthält das Prozessmodell und die Anordnung (BPMNDI). Pools werden zu Teilnehmern, Lanes zu Lanes, Ereignisse am Rand einer Aufgabe zu Randereignissen, Linien zwischen Pools zu Nachrichtenflüssen und Linien zu Daten und Anmerkungen zu Zuordnungen.
  - Die Datei entspricht dem XML-Schema von BPMN 2.0. In fremden Programmen wurde sie nicht geprüft.
  - Was sich nicht abbilden lässt, nennt ein Dialog mit Grund und Anzahl: andere Elemente, nicht erlaubte Verbindungen, lose Linien, Drehungen, unpassende Auslöser, Links an Formen, zu tief verschachtelte Lanes. Ohne BPMN-Formen entsteht keine Datei.
  - Es gelten die Regeln der übrigen Exporte: Privates, verborgene Bereiche und Kommentare fehlen, und bei eingeschränktem Kopieren fehlen die Einträge. Kennungen des Boards und Namen von Personen stehen nicht in der Datei.
  - Höchstens 5000 Formen und 10.000 Linien je Datei.

### REQ-IO-017 Import aus Visio
- **Seit:** 4.49.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Zeichnungen im Format `.vsdx` werden zu bearbeitbaren Elementen.
- **Akzeptanzkriterien:**
  - Der Import geht auf dem Board (Menü, Hineinziehen) und als neues Board von der Startseite aus.
  - Formen, Texte, Verbinder, Lage, Größe, Drehung und Farben kommen an, auch wenn sie aus Schablonen, Formatvorlagen oder Gruppen geerbt sind. Bei mehreren Seiten wird jede zu einem Frame.
  - Unbekannte Formen werden zum Rechteck mit ihrem Text.
  - Ein Dialog nennt mit Anzahl, was fehlt oder vereinfacht ist: eingebettete Objekte, Bilder in anderen Formaten als PNG, JPEG und GIF, Verläufe und Muster, Hintergrundseiten, ausgeblendete Ebenen, Shape-Daten, Links an Linien, angenäherte Farben des Designs, gekürzte Texte, vereinfachte Linien und Umrisse, fehlende Schablonen, Formen mit unsinniger Lage oder Größe, Mengen über den Grenzen.
  - Makros, eingebettete Objekte und externe Verweise liest der Import nie.
  - Gerechnet wird im Browser der importierenden Person. Archiv und XML gelten als feindlich: höchstens 50 MB je Datei, 5000 Einträge, 200 MB entpackt, Verhältnis 300 je Eintrag, 100 Seiten, 10.000 Formen, begrenzte Tiefe, Schablonen im Kreis enden, keine DTD und keine eigenen Entitäten. Der Server prüft jedes Element wie sonst auch.
  - Rechenaufwand, Textmenge (4 Mio. Zeichen) und Bilddaten (40 MB im Ergebnis) gelten für die ganze Datei und zählen je Verwendung. Ist ein Vorrat verbraucht, bleibt das bis dahin Gelesene und der Dialog sagt es; ohne brauchbares Ergebnis heißt die Meldung, dass die Datei zu umfangreich ist. `npm run test:vsdx` prüft die Laufzeit mit kleinen Dateien, die sich vervielfachen.
  - Dateien aus dem eigenen Export ([REQ-IO-014](07-export-import.md)) ergeben wieder Notizen, Texte, Formen, Frames und Linien. `npm run test:vsdx` prüft das und nachgebaute Dateien. Mit Dateien aus Visio selbst wurde nicht getestet.
  - Das ältere Format `.vsd` und der Import mehrerer Dateien auf einmal gehören nicht dazu.

### REQ-IO-018 Dokumente als Markdown und PDF
- **Seit:** 4.51.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Texte aus Dokumenten ([REQ-ELEM-050](02-elemente.md)) lassen sich mit anderen Programmen austauschen.
- **Akzeptanzkriterien:**
  - „Als Markdown“ lädt Titel und Text als `.md`-Datei, „Als PDF drucken“ öffnet den Druckdialog des Browsers. Beides gibt es nur, wenn die Person Inhalte kopieren darf.
  - „Markdown einfügen“ übernimmt Text oder eine Datei an der Schreibmarke. Der Import am Board legt aus einer Markdown-Datei ein neues Dokument an; eine Überschrift der ersten Ebene ganz oben wird der Titel.
  - HTML, Bilder und Tabellen aus Markdown bleiben als Text stehen. Links gelten nur mit `http`, `https` und `mailto`. Dateien dürfen höchstens 1 MB groß sein, zu langer Text wird abgelehnt.
  - Der JSON-Export und eigene Vorlagen enthalten den ganzen Text, Bilder, PDF, PowerPoint und Visio die Karte, wie sie auf dem Board steht, CSV und „Als Text kopieren“ Titel und Anfang.
  - Was als Markdown ausgegeben und wieder eingelesen wird, behält Aufbau und Formatierung (`npm run test:docs`).
  - Geändert in 4.56.1: Das gilt auch für leere Listenpunkte und für Zeilen, die nur aus einem Listenzeichen bestehen.
