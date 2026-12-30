# 03 – Bearbeiten

### REQ-EDIT-001 Auswahl
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Einzelauswahl per Klick, Mehrfachauswahl per Umschalt-/Strg-Klick oder Auswahlrahmen, alles per Strg+A.
  - Geändert in 3.3.0: Ein Klick ohne Ziehen auf ein Element innerhalb einer Mehrfachauswahl (z. B. direkt nach dem Einfügen eines Diagramms) wählt nur dieses Element aus; Ziehen verschiebt weiterhin die ganze Auswahl.
  - Frames werden vom Auswahlrahmen nur erfasst, wenn sie vollständig innerhalb liegen.
  - Gesperrte Elemente werden per Klick ausgewählt, Ziehen auf ihnen erzeugt einen Auswahlrahmen.
  - Geändert in 4.56.5: Umschalt oder Strg und Klick auf die Fläche eines Frames lassen die Auswahl stehen, Gesperrtes kommt damit hinzu. Strg und Rahmen ergänzt die Auswahl wie Umschalt.

### REQ-EDIT-002 Verschieben und Größe ändern
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Verschieben per Maus, Touch oder Pfeiltasten (1 px, mit Umschalt 10 px); Alt-Ziehen verschiebt eine Kopie.
  - Größe über 8 Griffe; Umschalt oder Eckgriffe bei Mehrfachauswahl, Bildern und Stickern erhalten das Seitenverhältnis.
  - Eckgriffe skalieren bei Textfeldern auch die Schrift.
  - Gleichzeitige Änderungen anderer Personen (z. B. am Text) werden beim Ziehen nicht überschrieben; während des Ziehens gelöschte Elemente erscheinen nicht wieder.
  - Geändert in 3.4.0 – Griffe:
    - Seitengriffe ändern nur die Breite bzw. nur die Höhe.
    - Bei flachen oder schmalen Elementen (unter 30 px auf dem Bildschirm, z. B. Gantt-Balken) bleiben die Seitengriffe erhalten und die Eckgriffe entfallen; bei sehr kleinen Elementen gibt es nur Eckgriffe.
    - Griffe haben eine größere, unsichtbare Greiffläche.
  - Geändert in 3.4.0 – Größe ändern:
    - Die bewegte Kante rastet an Kanten, Mitten und Tabellenlinien anderer Elemente ein oder an der gleichen Breite/Höhe eines anderen Elements (Anzeige „= Breite“); der nähere Treffer gewinnt.
    - Während des Ziehens wird die Größe angezeigt.
    - Umschalt behält das Seitenverhältnis (bei Bildern, Stickern und Mehrfachauswahl umgekehrt), Alt ändert die Größe von der Mitte aus, Strg schaltet das Einrasten vorübergehend ab.
  - Geändert in 3.4.0 – Verschieben:
    - Umschalt beschränkt das Verschieben auf waagerecht oder senkrecht.
    - Elemente rasten auch an Tabellenlinien ein (z. B. Wochen im Gantt-Diagramm) und an gleichen Abständen zu Nachbarn in derselben Reihe oder Spalte (Abstandsmarken mit Zahl). Die Position wird angezeigt.
    - Mit eingeschaltetem Raster bewegen die Pfeiltasten um eine Rasterweite.
  - Geändert in 3.4.0 – Exakte Werte: Über „B×H“ in der Kontextleiste lassen sich X, Y, Breite und Höhe eingeben, optional mit festem Seitenverhältnis. Bei Mehrfachauswahl verschieben X/Y die Auswahl, Breite/Höhe gelten für jedes Element.
  - Geändert in 4.16.0: Die exakten Werte stehen im Menü „Mehr“ der Kontextleiste unter „Position und Größe …“ statt hinter „B×H“.
  - Geändert in 4.56.1: Flache Elemente wie ein waagerechter Strich behalten beim Ziehen an den Griffen ihr Maß, statt auf die Mindestgröße zu springen. Mit festem Seitenverhältnis lassen sie sich auch verkleinern. Aufgezogene Notizen und Quadrate liegen bei eingeschaltetem Raster auf dem Raster.
  - Geändert in 4.56.5: Esc bricht eine laufende Geste ab, ohne Spur im Verlauf (Ziehen, Größe, Drehen, Verbinden, Zeichnen, Aufziehen). Alt kopiert erst, wenn wirklich gezogen wird.

### REQ-EDIT-003 Texteingabe direkt auf dem Board
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Doppelklick oder Enter startet die Bearbeitung; Esc oder Strg+Enter beendet sie.
  - Die Eingabe ist für andere Teilnehmende live sichtbar.
  - Ändert jemand anderes den Text, bevor man selbst getippt hat, wird dessen Text übernommen.
  - Geändert in 4.55.3: Texte haben Obergrenzen: 100.000 Zeichen in Notizen, Texten, Formen und Beschreibungen, 10.000 je Tabellenzelle, 5.000 in Titeln,
    Beschriftungen und Status, 500 je Label einer Karte. Was nicht mehr passt, nimmt das Feld nicht an und sagt es; gekürzt wird nie. Längere Texte
    älterer Boards bleiben vollständig, auch beim Verschieben und Gestalten, und lassen sich kürzen, aber nicht verlängern.
    Wird es zu viel, weil mehrere gleichzeitig schreiben, zeigt ein Dialog den nicht übernommenen Text zum Kopieren. Suchen und Ersetzen lässt Texte, die zu lang
    würden, wie sie sind, und nennt ihre Zahl. Rückgängig bringt auch einen gekürzten langen Text zurück, allerdings nur, solange der Server
    nicht neu gestartet wurde; Gelöschtes kommt auch danach vollständig zurück.
  - Geändert in 4.56.5: Ein Doppelklick auf einen Griff meint das gewählte Element oder die Zelle darunter. Ein Doppelklick beim Anlegen beendet die gerade begonnene Eingabe nicht. Ein verwackelter Klick legt das Element in üblicher Größe an.

### REQ-EDIT-004 Ausrichten, Verteilen, Anordnen
- **Seit:** 1.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Links, horizontal mittig, rechts, oben, vertikal mittig, unten; horizontal/vertikal gleichmäßig verteilen; als Raster anordnen.
  - Notizen lassen sich nach Farbe in Gruppen clustern.
  - Geändert in 4.25.0: „Notizen gruppieren“ im Kontextmenü ordnet nach Farbe, Schlagwort (bei mehreren zählt das erste) oder Autor.
    Notizen ohne Schlagwort oder Autor sowie anonyme Beiträge kommen ans Ende. Eine Meldung nennt die Gruppen von links nach rechts.
  - Geändert in 3.4.0:
    - Gleiche Breite, gleiche Höhe oder gleiche Größe; Referenz ist das zuerst ausgewählte Element.
    - Lückenlos oder mit festem Abstand aneinanderreihen (Reihenfolge nach Lage).
    - Position und Größe am Raster ausrichten.
    - Größe kopieren und auf andere Elemente übernehmen (auch nur Breite oder Höhe).
    - Strg+D wiederholt den Versatz, um den die letzte Kopie verschoben wurde (z. B. für Reihen gleicher Balken).
  - Geändert in 4.11.3: Gruppen werden als Einheit behandelt, Frames nehmen ihren Inhalt mit, Kommentare und Linien bleiben unberührt.
  - Geändert in 4.56.1:
    - Gruppen und Frames gelten auch beim Aneinanderreihen und beim Ausrichten am Raster als Einheit. Freie Linien einer Gruppe gehen mit, gesperrte nicht. Am Raster rückt eine Gruppe als Ganzes, die Größe ihrer Teile bleibt. Ist nur eine Gruppe ausgewählt, reiht „Lückenlos“ ihre Teile aneinander. Gedrehtes zählt beim Aneinanderreihen mit seiner sichtbaren Hülle.
    - Knickpunkte und freie Enden von Linien wandern mit, wenn beide Enden der Linie denselben Weg gehen, auch innerhalb eines bewegten Frames.
    - Werden X oder Y zusammen mit Breite oder Höhe eingegeben, gilt die Lage für die neue Größe, auch bei Gedrehtem. Ausgewählte Linien gehen dabei mit wie beim Ziehen.
  - Geändert in 4.56.6: „Automatisch anordnen“ behandelt Gruppen als Einheit. Formen, die andere umschließen, behalten ihren Inhalt: Er wird für sich angeordnet, der Rahmen passt sich an. Umschließt ein Rahmen alles Verbundene, entsteht die Mindmap darin. Eine Fläche mit viel freiem Platz wird nicht kleiner.
  - Geändert in 4.56.12: Was in einem Rahmen nicht zur Mindmap gehört, liegt danach darüber oder darunter und ändert deren Form nicht. Aufgeklebte Punkte zählen nicht als eigene Elemente. Umschließt eine Form alles Gewählte und ist nichts verbunden, ordnet sich ihr Inhalt.

### REQ-EDIT-005 Gruppieren, Sperren, Ebenen
- **Seit:** 1.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Gruppieren (Strg+G) und Aufheben (Strg+Umschalt+G); ein Klick wählt die ganze Gruppe.
  - Geändert in 3.4.0:
    - Eine Gruppe bewegt sich immer vollständig: beim Ziehen an jedem Element (auch an einer Verbindungslinie der Gruppe), mit Pfeiltasten, beim Kopieren und wenn ein Frame verschoben wird, der nur einen Teil der Gruppe enthält.
    - Ein erneuter Klick auf ein Element der bereits ausgewählten Gruppe wählt nur dieses Element. Es lässt sich dann einzeln bearbeiten (Farbe, Größe, Position, Biegen einer Linie), ohne die Gruppe aufzulösen; ein Klick daneben wählt wieder die ganze Gruppe.
  - Geändert in 4.8.0: Neben der Sperre gibt es die Fixierung ([REQ-EDIT-010](#req-edit-010-position-fixieren)); gesperrte Teile wandern mit ihrem Frame mit.
  - Geändert in 4.11.3: Die Sperre gilt für alle Wege: Entf, Strg+X, Kontextmenü, Papierkorb, Radierer, Farben bei gemischter Auswahl. Ausdrücklich ausgenommen ist „Frame samt Inhalt löschen“.
  - Sperren (Strg+L) verhindert Verschieben, Größenänderung, Bearbeiten und Löschen. Geändert in 3.3.0: Ein Doppelklick auf ein gesperrtes Element erklärt, wie es sich entsperren lässt.
  - In den Vorder-/Hintergrund (Strg+] / Strg+[).
  - Geändert in 4.15.0: Sperren ändert die Ebene nicht, gesperrte Elemente bleiben auch bei Strg+] und Strg+[ liegen. Unter den Inhalten liegen nur Flächen aus Vorlagen; wer eine davon nach dem Entsperren nach vorn holt, macht sie zum normalen Element. Alle sehen dieselbe Reihenfolge.
  - Geändert in 4.56.5: „Gruppierung aufgehoben“ erscheint nur, wenn es eine Gruppe gab.

### REQ-EDIT-006 Kopieren, Einfügen, Duplizieren
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Strg+C/X/V über die System-Zwischenablage, auch zwischen Boards; Strg+D dupliziert.
  - Verbindungen zwischen kopierten Elementen bleiben erhalten; Frames werden mit Inhalt kopiert.
  - Mehrzeiliger Text erzeugt eine Notiz pro Zeile; eine einzelne URL wird als Link-Text eingefügt.
  - Geändert in 4.15.0: Einfügen und Enter mit Werkzeug legen nichts deckungsgleich ab, sondern versetzen um ein Rastermaß. Ein Verbinder, dessen eines Ende nicht mitkopiert wurde, bekommt beim Kopieren ein freies Ende an derselben Stelle und kommt so auch in anderen Boards an.
  - Geändert in 4.55.3: Elemente über den Grenzen aus REQ-CANVAS-001 und REQ-EDIT-003 werden nicht eingefügt oder dupliziert. Eine Meldung nennt ihre Zahl, alles andere kommt an. Linien an einem solchen Element bleiben mit freiem Ende.
  - Geändert in 4.55.5: Strg+X lässt Kommentare stehen und sagt es: Einfügen übernimmt sie nicht. Mehr als 400 Zeilen auf einmal werden abgelehnt, die Meldung nennt die Zahl. Wer nicht bearbeiten darf, erfährt beim Ablegen von Text oder Dateien, dass nichts eingefügt wird.
  - Geändert in 4.56.5: Eingefügtes landet unter dem Mauszeiger, auch wenn sich die Ansicht seitdem bewegt hat, und sonst in der Mitte der Ansicht. „Einfügen“ im Kontextmenü sagt bei Bildern, dass Strg+V nötig ist. Ein Mittelklick auf Leisten und Panels fügt nichts ein.
  - Geändert in 4.56.10: Kopieren, Ausschneiden und Einfügen gelten in Firefox auch dann den gewählten Elementen, wenn vorher in formatiertem Text geschrieben wurde.
  - Geändert in 4.56.11: Strg+X und Strg+V bringen auch ein Dokument samt Inhalt auf ein anderes Board, solange die Person das ursprüngliche Board bearbeiten darf. Aufgeklebte Punkte kommen bei jeder Art zu kopieren mit. Wer nur einen gesperrten Frame ausschneidet, lässt auch dessen Inhalt stehen. Sprechernotizen gehören zum Frame an seiner Stelle und ziehen beim Ausschneiden nicht mit um.
  - Geändert in 4.56.11: Eine verbundene Zelle wird als ein Wert eingefügt. Zellen, die in der Quelle von einer Verbindung verdeckt sind, lassen das Ziel unverändert.
  - Geändert in 4.56.11: Eine einzeln in eine Kanban-Spalte eingefügte Karte bekommt deren Status, außer sie ist gesperrt. Kommentare in der Auswahl verschieben die Einfügestelle nicht. Aus einem anderen Board Eingefügtes liegt auf der gewählten Ebene. Die Kopie gehört der kopierenden Person, und eine Sperre der Moderation gilt für sie nur, wenn diese Person selbst moderiert.
  - Geändert in 4.56.12: Hat in den Board-Notizen ein Knopf der Leiste den Fokus, gelten Kopieren, Ausschneiden und Einfügen weiter dem Text dort, nicht den gewählten Elementen.

### REQ-EDIT-007 Rückgängig und Wiederholen
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Strg+Z / Strg+Y bzw. Strg+Umschalt+Z; bis zu 300 Schritte; eine Zieh- oder Tippaktion ist ein Schritt.
  - Die Historie bleibt auch dann intakt, wenn ein gerade bearbeitetes Element von anderen gelöscht wird oder während des Ziehens eine Zwei-Finger-Geste beginnt.
  - Während eines laufenden Ziehvorgangs wird Rückgängig ignoriert.
  - Geändert in 4.11.3: Rückgängig und Wiederholen setzen nur die Felder zurück, die dieser Schritt geändert hat. In Tabellen gilt das je Zelle. Hat man selbst Zeilen oder Spalten geändert und andere haben inzwischen geschrieben, bleibt die Struktur stehen und ein Hinweis erklärt das.
  - Geändert in 4.11.5: Ein neu angelegtes Element samt eingetipptem Text verschwindet mit einem Rückgängig.
  - Geändert in 4.55.5: Was andere inzwischen gelöscht oder verborgen haben, bringen Rückgängig und Wiederholen nicht zurück, wenn der Schritt es nur geändert hat. Eine Meldung nennt die Zahl. Selbst Gelöschtes kommt zurück; eine Verbindung nur, wenn es ihre beiden Enden noch gibt. War etwas nur vorübergehend fort, etwa in einem verborgenen Bereich, löscht der Schritt es nicht.
  - Geändert in 4.55.5: Anlegen und erste Eingabe sind auf jedem Weg ein Schritt, auch per Doppelklick, Enter mit Werkzeug, Kontextmenü und vom Notizstapel. Der Knopf „Rückgängig“ in einer Meldung nimmt genau die gemeldete Aktion zurück, auch wenn danach etwas anderes geschah.
  - Geändert in 4.56.5: Eine gehaltene Pfeiltaste ist ein einziger Schritt.
  - Geändert in 4.56.11: Fügen andere Zeilen oder Spalten ein oder löschen sie welche, wandern die Zellen in den eigenen Schritten mit. Lässt sich das nicht nachvollziehen, etwa nach einer Unterbrechung oder hinter einem eigenen Umbau, der stehen bleibt, ändert der Schritt keine Zellen, und ein Hinweis erklärt es. Eine Verbindung von Zellen kommt nicht zurück, wenn sie inzwischen Geschriebenes verdecken würde.
  - Geändert in 4.56.11: Hat jemand ein gelöschtes Element schon zurückgeholt, bleibt es, wie es jetzt ist. Was andere inzwischen gesperrt haben, bleibt mit einem Hinweis stehen. Punkte, die andere auf ein neues Element geklebt haben, verschwinden mit ihm und kommen mit ihm wieder. Bei Schlagwörtern, Mitzuständigen und Abhängigkeiten nimmt ein Schritt nur die eigenen Einträge zurück.
  - Geändert in 4.67.0: Rückgängig und Wiederholen ändern Texte schrittweise wie beim Tippen (Notizen, Formen, Texte, Code, Frame-Namen, Linienbeschriftungen, Titel und Beschreibung von Karten, bis zu 100 Tabellenzellen je Schritt). Was andere in diesem Augenblick dazuschreiben oder fett setzen, bleibt auch dann erhalten, wenn es hier noch nicht angekommen ist. Im Ganzen gehen weiter: Formeln, Zellen mit geändertem Format, mehr als 100 Zellen sowie Schritte, vor denen noch eine eigene ganze Änderung am selben Element unbestätigt ist (Anlegen, Umwandeln, Zeilen einfügen). In diesem kurzen Moment zählt der zuletzt gezeigte eigene Stand. `scripts/browser/test-schnelle-schritte.js` prüft schnelle Folgen, auch zufällige.
  - Geändert in 4.68.0: Eingefügte oder gelöschte Zeilen und Spalten nimmt Rückgängig einzeln zurück, statt die ganze Tabelle zu ersetzen. Was andere im selben Augenblick an der Tabelle ändern, bleibt. Nur wenn ein Schritt Zeilen und Spalten zugleich betrifft, geht er im Ganzen; hat inzwischen jemand die Tabelle umgebaut, wird er nicht übernommen.
  - Geändert in 4.71.7: Löschen zwei Personen gleichzeitig dieselbe Zeile oder Spalte und nehmen es beide zurück, steht sie danach einmal da, mit dem zuletzt gültigen Inhalt. Haben beide seither Verschiedenes in dieselbe Zelle geschrieben, bleiben beide Zeilen. Gleich aussehende oder absichtlich doppelt eingefügte Zeilen werden nie zusammengelegt. Liegt zwischen Löschen und Zurücknehmen ein Neustart des Servers, kann die Zeile weiterhin doppelt erscheinen.

### REQ-EDIT-008 Kontextleiste, Kontextmenü, Suche, Tastenkürzel
- **Seit:** 1.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Über der Auswahl erscheint eine Leiste mit den zur Auswahl passenden Einstellungen.
  - Rechtsklick öffnet ein Kontextmenü (Auswahl bzw. freie Fläche).
  - Strg+F durchsucht Texte, Titel, Beschreibungen, Beschriftungen, Kommentare und Tabellenzellen; Treffer werden hervorgehoben und angesprungen.
  - Eine Übersicht aller Tastenkürzel öffnet sich mit `?`.
  - Geändert in 4.11.0: Das Kontextmenü fügt Fotos und Dateien (PDF, Office, Text) an der Klickstelle ein, auch im Frame und auf Elementen, und bietet Format übertragen, kopieren und einfügen.
  - Geändert in 4.11.5: Die Suche findet auch Dateinamen und Ergebnisse von Tabellenformeln. Das Kontextmenü kopiert einen Link zum Element.
  - Geändert in 4.15.0: Die Tastenkürzel-Übersicht führt „Ganz nach vorn / ganz nach hinten“ als einen Eintrag, ihre Spalten überlappen nicht mehr. In der Befehlspalette stehen nur echte Kürzel in der Kürzelspalte. Meldungen stehen über dem Abstimmungsbanner.
  - Geändert in 4.15.0: Suche und Elementliste folgen dem Board, auch bei Änderungen anderer, ohne die Ansicht zu bewegen. Ein inzwischen gelöschtes Element in der Elementliste wird gemeldet und nicht ausgewählt.
  - Geändert in 4.15.0: Das Kontextmenü ist ein vollwertiges Menü: Rollen, Pfeiltasten, Pos1, Ende, Esc, Symbole und Trenner; die Tasten wirken nicht auf die Auswahl dahinter. Menütaste und Umschalt+F10 öffnen es. Neu ist „Text bearbeiten“, die Einträge sind gruppiert: Bearbeiten, Zwischenablage, Anordnen, Sperren, Zusammenarbeit, Löschen.
  - Geändert in 4.15.0: „Frame samt Inhalt löschen“ meldet die Menge mit dem Knopf „Rückgängig“.
  - Geändert in 4.16.0: Die Leiste zeigt nur Farbe, Text, Link, Kommentar, Sperren, Mehr und Löschen, siehe [REQ-EDIT-017](#req-edit-017-kontextleiste-und-menü-mehr). Das Kontextmenü folgt denselben Gruppen.
  - Geändert in 4.16.0: Die Tastenkürzel-Übersicht führt B für die Tabelle und D für den Code-Block. Die Taste H heißt „Ansicht verschieben“.
  - Geändert in 4.16.0: Die Übersicht liegt in der Hilfe, hat ein Suchfeld und zeigt Häufiges zuerst, siehe [REQ-EDIT-021](#req-edit-021-hilfe). `?` öffnet sie weiterhin direkt.
  - Geändert in 4.16.0: Strg+Umschalt+Pfeil hoch und runter legen die Auswahl ganz nach vorn und ganz nach hinten, auch auf deutscher Tastatur.
  - Geändert in 4.16.0: Die Kontextleiste bleibt beim Tippen sichtbar, siehe [REQ-EDIT-020](#req-edit-020-formatieren-beim-tippen).
  - Geändert in 4.20.0: Die Suche hat Optionen (Groß-/Kleinschreibung, ganze Wörter, Elementart), findet Bildbeschreibungen und ersetzt Text, siehe REQ-EDIT-023. Einzeltasten-Kürzel lassen sich abschalten, siehe REQ-EDIT-025.
  - Geändert in 4.56.5: Je Druck auf Esc endet eine Stufe: erst Präsentation, Folgen oder Wiedergabe, dann Werkzeug oder Auswahl, dann das Panel; steht der Fokus im Panel, zuerst dieses.
  - Geändert in 4.56.9: Umschalt+F10 und die Menütaste öffnen in Firefox nicht mehr zusätzlich das Menü des Browsers.
  - Geändert in 4.56.10: Ein Rechtsklick in den Text, der gerade geschrieben wird, öffnet das Menü des Browsers. Alt während des Ziehens öffnet in Firefox nicht mehr dessen Menüleiste, und Werkzeugtasten öffnen nicht dessen Suche.

### REQ-EDIT-009 Automatisches Layout und Swimlanes
- **Seit:** 4.4.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Verbundene oder ausgewählte Elemente lassen sich von links nach rechts, von oben nach unten oder als Mindmap anordnen. Zyklen stören nicht, gesperrte Elemente bleiben stehen.
  - Frames lassen sich in benannte Bahnen teilen. „In den Bahnen anordnen“ ordnet Spalten nach der Abfolge, jedes Element bleibt in seiner Bahn, der Frame wächst bei Bedarf.
  - Geändert in 4.56.3: Mehr als 12 Bahnen oder Titel über 80 Zeichen lehnt der Dialog mit einer Meldung ab, statt zu kürzen.

### REQ-EDIT-010 Position fixieren
- **Seit:** 4.8.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Neben der vollen Sperre gibt es eine Fixierung: Lage und Aussehen stehen fest, der Text bleibt bearbeitbar.
- **Akzeptanzkriterien:**
  - Im Kontextmenü „Position fixieren“ und „Fixierung lösen“; Strg+L entsperrt auch Fixiertes.
  - Fixierte Elemente lassen sich nicht einzeln verschieben, skalieren oder per Entf löschen, auch nicht durch Leeren des Textes. Tab legt in ihnen kein neues Objekt an.
  - Fixierte und gesperrte Elemente wandern mit ihrem Frame mit; von der Moderation Gesperrtes bleibt stehen. Karten lassen sich fixieren, verhalten sich dann aber wie gesperrte Karten.
  - Die Sperre der Moderation geht vor: Dann ist auch der Text gesperrt.
  - „Frame samt Inhalt löschen“ entfernt auch gesperrte und fixierte Teile, nicht aber von der Moderation gesperrte Elemente und Kommentare. Es lässt sich rückgängig machen.

### REQ-EDIT-011 Nächstes Objekt per Tab
- **Seit:** 4.8.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Tab beim Tippen in einer Notiz oder Form legt das nächste Objekt gleicher Art und Gestaltung auf freiem Platz daneben an und startet die Eingabe.
  - Liegt das Objekt in einer Spalte oder einem Frame, bleibt das neue darin. Ist die Spalte voll, läuft es unten über, nie in die Nachbarspalte. Enter bleibt der Zeilenumbruch.
  - Aus einem leeren Objekt heraus entsteht kein weiteres; ein per Tab angelegtes, leer gebliebenes Objekt verschwindet beim Beenden.
  - Geändert in 4.15.0: In Frames und Spalten geht es von der eigenen Zeile nach rechts, dann zeilenweise darunter von links weiter, danach in frei gebliebene Plätze weiter oben. Erst wenn der Bereich voll ist, läuft er unten über. Ohne Rahmen bricht die Reihe nach fünf Objekten um.

### REQ-EDIT-012 Werkzeug aktiv halten
- **Seit:** 4.8.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Doppelklick aufs Werkzeug hält Notiz, Form, Text, Frame, Karte, Tabelle, Code und Mindmap aktiv, sichtbar am Rahmen der Schaltfläche. Werkzeuge mit Taste gehen auch mit Umschalt+Taste. Esc oder ein anderes Werkzeug beendet das.
  - Das Formen-Menü zeigt bis zu sechs zuletzt verwendete Formen; die Auswahl bleibt im Browser gespeichert.
  - Geändert in 4.18.0: Das Formen-Menü zeigt nur noch zuletzt verwendete Formen und Grundformen, alles Weitere liegt im Panel „Alle Formen“ (REQ-ELEM-022). „Form ändern“ gliedert die übrigen Pakete in Untermenüs.

### REQ-EDIT-013 Befehlspalette
- **Seit:** 4.9.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Strg+K (oder die Schaltfläche in der Kopfleiste) öffnet eine Suche über alles, was gerade erreichbar ist.
- **Akzeptanzkriterien:**
  - Gefunden werden die sichtbaren Werkzeuge und Schaltflächen, Aktionen für die Auswahl, Einstellungen, Frames und, ab zwei Zeichen, Vorlagen und Inhalte auf dem Board. Was jemand nicht darf oder was gerade deaktiviert ist, erscheint nicht, auch keine Aktionen für eine vollständig gesperrte Auswahl.
  - Neue Schaltflächen erscheinen ohne Zutun, da die Palette sie zur Laufzeit einsammelt.
  - Geändert in 4.10.0: Gemerkte Ansichten und „Aktuelle Ansicht merken“ erscheinen immer, Überschriften ab zwei Zeichen.
  - Zuletzt verwendete Befehle stehen oben. Die Suche ignoriert Groß- und Kleinschreibung und Akzente; alle Wörter müssen vorkommen.
  - Strg+K wirkt auch während der Eingabe auf dem Board. In Eingabefeldern von Dialogen und im Namen des Boards bleibt die Taste dem Browser überlassen.
  - Vollständig per Tastatur und mit Bildschirmleser bedienbar: Pfeiltasten wählen, Enter führt aus, Esc schließt. Der Fokus kehrt danach zurück.
  - Geändert in 4.11.5: Die Palette bietet keine Vorlagen an, die die Administration ausgeblendet hat.
  - Geändert in 4.15.0: Die Suche kennt Synonyme je Befehl und sucht in Gruppennamen. Export-Formate, Import, Retro-Einträge und „Personen einladen“ sind eigene Befehle, was die Rolle nicht darf, erscheint nicht. Filter und Retro sind auch in schmalen Fenstern zu finden.
  - Geändert in 4.16.0: Die Palette findet auch, was in Menüs oder hinter „Mehr“ liegt: Boardmenü, Moderieren, Importieren und die Einträge für die Auswahl. Untermenüs werden ab zwei Zeichen durchsucht, doppelte Einträge erscheinen einmal.
  - Geändert in 4.56.7: Passen mehr Einträge als gezeigt, sagt das eine Zeile am Ende. Durchsucht wird der ganze Text eines Elements.
  - Geändert in 4.68.0: Ab zwei Zeichen findet die Palette auch andere Boards nach Namen und Inhalt ([REQ-BOARD-020](08-boards-teilen.md)). Strg+Klick oder Mittelklick öffnet sie in einem neuen Tab. Für Gäste gibt es das nicht.

### REQ-EDIT-014 Format übertragen
- **Seit:** 4.9.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Der Pinsel in der Kontextleiste nimmt das Format des ausgewählten Elements auf, der nächste Klick überträgt es. Ein Klick ins Leere beendet ihn. Doppelklick auf den Pinsel hält ihn für mehrere Ziele, bis Esc ihn beendet.
  - Über die Tastatur: Strg+Alt+C kopiert das Format, Strg+Alt+V wendet es auf die Auswahl an. Beides steht auch im Menü „Mehr“ und im Kontextmenü, dort auch „Format übertragen“.
  - Übertragen wird nach Bedeutung, auch zwischen Elementarten: Fläche (bei Karten die Farbe), Linie, Textfarbe, Schrift und Ausrichtung, zwischen Formen auch die Form, bei Verbindern auch Linienverlauf und Enden. Haben zwei Elementarten nicht alles gemeinsam, zum Beispiel eine Notiz ohne Rahmen, weist ein Hinweis darauf hin. Text, Größe und Lage bleiben. Tabellen übertragen ihr Gesamtformat, nicht das einzelner Zellen.
  - Hat das Ausgangselement keine eigene Fläche oder Linie, behält das Ziel seine. Die automatische Schriftfarbe wird dagegen mit übertragen; nur Textelemente behalten ihre feste Farbe. Notizen haben dafür auch eine Schaltfläche für die Textfarbe. Gesperrte und fixierte Elemente bleiben unverändert. Das Übertragen lässt sich rückgängig machen.
  - Geändert in 4.16.0: Format übertragen steht im Menü „Mehr“ und im Kontextmenü, „Format mehrfach übertragen“ ersetzt den Doppelklick. Solange der Pinsel läuft, zeigt die Leiste einen Knopf zum Beenden.

### REQ-EDIT-015 Einstieg
- **Seit:** 4.10.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Neue Personen sehen auf einem leeren Board, womit sie anfangen können.
- **Akzeptanzkriterien:**
  - Ein leeres Board bietet Personen mit Bearbeitungsrecht an: Notiz schreiben, Vorlage wählen und für Besitzer Personen einladen. Das Angebot lässt sich schließen und verschwindet mit dem ersten Element, auch wenn es jemand anderes anlegt, sowie solange ein Werkzeug gewählt ist. Beim Hereinziehen einer Datei schließt es sich, damit sie auf der Zeichenfläche landet.
  - Beim ersten Bearbeiten einer Notiz, einer Tabellenzelle und eines Mindmap-Knotens erscheint je einmal ein kurzer Hinweis. Betrachter sehen nichts davon.

### REQ-EDIT-016 Kopfzeile und Boardmenü
- **Seit:** 4.16.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Die Kopfzeile des Boards ist nach Aufgaben geordnet statt einer Reihe unbeschrifteter Symbole.
- **Akzeptanzkriterien:**
  - Das Boardmenü neben dem Namen enthält Exportieren, Importieren, Als Vorlage speichern, Verlauf, Aktivität, Elementliste sowie Board duplizieren, In Ordner verschieben und Board löschen.
  - „Moderieren“ ist ein beschrifteter Knopf mit Timer, Abstimmung, Retro, Privater Modus, Moderation, Schätzrunde, Umfrage, Zufallsauswahl, Redereihenfolge und Aufzeichnung. Läuft etwas davon, ist der Knopf hervorgehoben.
  - „Teilen“ und „Präsentieren“ sind beschriftet und bei jeder Fensterbreite sichtbar. Gäste sehen „Teilen“ nicht.
  - Was nicht mehr passt, wandert ins Menü „Mehr“; keine Leiste scrollt oder lässt Funktionen ersatzlos verschwinden. Auf dem Handy liegen dort auch Moderieren und Einstellungen.
  - Der eigene Avatar öffnet überall das Kontomenü, auch für Gäste. Das Zahnrad enthält nur Ansicht und Bearbeitung.
  - Es erscheint nur, was die Rolle kann: Betrachter sehen weder Importieren noch Verlauf noch Löschen, Gäste keine Funktionen, die ein Konto brauchen. Der Server prüft die Rechte weiterhin selbst.
  - Es gibt keine leeren Menüs und keine Gruppen ohne Einträge. Untermenüs öffnen an derselben Stelle, mit „Zurück“, Pfeil rechts und Pfeil links.

### REQ-EDIT-017 Kontextleiste und Menü „Mehr“
- **Seit:** 4.16.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Die Kontextleiste zeigt das Häufige, alles Übrige steht geordnet im Menü „Mehr“.
- **Akzeptanzkriterien:**
  - Sichtbar sind je nach Elementart nur Farbe, Text, Link, Kommentar, Sperren, Mehr und Löschen. Gibt es mehrere Regler für Farbe oder Text, öffnet der Knopf eine Zusatzzeile, die nach Änderungen offen bleibt.
  - Retro-Knöpfe stehen nur bei laufender Retro in der Leiste, sonst im Menü „Mehr“. Die Symbole folgen dem Stil der übrigen Knöpfe, ohne Farb-Emojis.
  - „Mehr“ gliedert sich in Bearbeiten (Kopieren, Ausschneiden, Duplizieren), Aktionen der Elementart, Anordnen, Format, Größe (mit „Position und Größe …“), Sperren, Zusammenarbeit und Exportieren. Das Kontextmenü verwendet denselben Aufbau.

### REQ-EDIT-018 Werkzeugleiste
- **Seit:** 4.16.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Vorlagen stehen oben, darunter die Gruppen Auswählen und Ansicht verschieben; Notiz, Text, Form, Linie, Bild oder Datei einfügen; Stift, Marker, Radierer; Frame, Karte, Tabelle, Mindmap, Code, Diagramm, Sticker; Kommentar, Laser.
  - Reicht Höhe oder (auf dem Handy) Breite nicht, wandert Seltenes hinter „Mehr“. Ein Werkzeug von dort bleibt am Knopf als aktiv erkennbar.
  - Taste B wählt die Tabelle, Taste D den Code-Block.
  - Geändert in 4.38.0: Lasso-Auswahl und „Bereich vergrößern“ stehen nach „Ansicht verschieben“ und wandern bei wenig Platz zuerst hinter „Mehr“.

### REQ-EDIT-019 Tooltips und Farbnamen
- **Seit:** 4.16.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Knöpfe in Kopfzeile und Werkzeugleiste zeigen nach kurzer Verzögerung einen eigenen Tooltip mit Name und Kürzel, auch bei Tastaturfokus.
  - Geändert in 4.16.0: Der Tooltip verschwindet auch, wenn der Knopf ersetzt wird oder der Zeiger das Fenster verlässt.
  - Farbfelder nennen einen Farbnamen statt eines Hexwerts, auch für Farben aus dem Design (nächstliegender Name).

### REQ-EDIT-020 Formatieren beim Tippen
- **Seit:** 4.16.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Strg+B, Strg+I und Strg+U schalten fett, kursiv und unterstrichen. Während der Eingabe gelten sie für das ganze Element, in einer Tabellenzelle für die Zelle, außerhalb für die Auswahl. Einzelne Wörter lassen sich nicht formatieren.
  - Die Kontextleiste bleibt beim Tippen sichtbar und verdeckt den Editor nicht, solange neben dem Element Platz ist; sonst steht sie am Fensterrand gegenüber dem Text.
  - Format, Farbe, Größe, Ausrichtung und Link lassen sich dort ändern, ohne den Editor zu schließen. Der Fokus und die Einfügestelle bleiben, der Editor zeigt die Änderung sofort.
  - Knöpfe, die nicht den Text betreffen (Kommentar, Sperren, Mehr, Löschen, Retro), beenden die Eingabe zuerst.
  - Gemeinsames Tippen und fremde Cursor laufen dabei weiter.

### REQ-EDIT-021 Hilfe
- **Seit:** 4.16.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Ein Fragezeichen unten links öffnet die Hilfe mit „Erste Schritte“ (Verbinden, Teilen, Präsentieren, Bewegen auf der Fläche), „Kurzanleitung“ und „Tastenkürzel“. Was die Rolle nicht kann, steht dort nicht.
  - Die Tastenkürzel haben ein Suchfeld, „Häufig“ steht zuerst. Die Befehlssuche findet „Hilfe“.
  - Beim ersten Zoomen oder Ziehen auf leerer Fläche erklärt ein einmaliger Tipp das Bewegen auf der Fläche (nicht auf Touch-Geräten).

### REQ-EDIT-022 Mehrfachauswahl auf Touch-Geräten
- **Seit:** 4.16.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Ohne Umschalttaste braucht Touch einen eigenen Weg zur Mehrfachauswahl.
- **Akzeptanzkriterien:**
  - Auf Geräten mit Touch als Hauptzeiger steht neben den Auswahlwerkzeugen „Mehrere auswählen“. Auf Geräten mit Maus gibt es den Schalter nicht.
  - Im Modus nimmt Tippen Elemente in die Auswahl auf oder heraus, Ziehen auf leerer Fläche erweitert sie um einen Rahmen. Flächen, Frames und Gesperrtes zählen dabei als leere Fläche.
  - Zwei schnelle Tipps öffnen im Modus keinen Editor. Wer das Werkzeug wechselt, verlässt den Modus.
  - Im Retro-Schritt „Gruppieren“ bietet die Retro-Leiste den Modus an, „Themengruppe bilden“ ist danach erreichbar.

### REQ-EDIT-023 Suchen und Ersetzen
- **Seit:** 4.20.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Text auf großen Boards gezielt finden und in einem Schritt ändern, ohne Rechte, Sperren oder die Eingaben anderer zu verletzen.
- **Akzeptanzkriterien:**
  - Die Suche (Strg+F) klappt „Optionen und Ersetzen“ auf: Groß-/Kleinschreibung beachten, nur ganze Wörter (auch mit Umlauten) und ein Filter nach Elementart (Notizen, Texte, Formen, Mindmaps, Karten, Tabellen, Verbindungen, Code, Frames, Kommentare, Bilder und Dateien). Die Optionen gelten auch für das bloße Suchen.
  - Die Suche findet auch Bildbeschreibungen (REQ-ELEM-026).
  - „Ersetzen“ ersetzt alle Stellen im aktuellen Treffer und springt zum nächsten, „Alle ersetzen“ alle Stellen in allen Treffern. Enter im Ersetzen-Feld ersetzt, Strg+Enter ersetzt alle.
  - Ersetzt wird in Notizen, Texten, Formen, Mindmap-Knoten, Code-Blöcken, Frame-Titeln, Verbindungsbeschriftungen, Kartentitel und -beschreibung, Tabellenzellen und Bildbeschreibungen.
  - Ersetzt wird nur, was die Person bearbeiten darf: nicht beim Ansehen und Kommentieren, nicht in gesperrten oder von der Moderation gesperrten Elementen, nicht in fremden privaten oder verborgenen Elementen, bei Gästen mit „Beiträge“ nur in eigenen Notizen. Fixierte Elemente („Text bleibt bearbeitbar“) zählen als bearbeitbar. Der Server prüft jede Änderung wie beim Bearbeiten.
  - Treffer, die sich nicht ändern lassen (auch Kommentare, Dateinamen und Formelergebnisse), bleiben angezeigt und sind als „nicht änderbar“ gekennzeichnet; „Alle ersetzen“ nennt ihre Zahl.
  - Tabellenzellen mit einer Formel (beginnen mit „=“) werden nicht verändert, damit Bezüge und Funktionsnamen nicht zerbrechen; eine Zelle, die durch das Ersetzen mit „=“ begänne, bleibt ebenfalls unverändert.
  - „Alle ersetzen“ ist ein Schritt: Ein Strg+Z nimmt alle Ersetzungen zurück, Änderungen anderer am selben Text bleiben dabei erhalten.
  - Texte laufen als Eingabeschritte über das gemeinsame Tippen: Tippt jemand gleichzeitig im selben Text, bleiben beide Änderungen erhalten, und alle sehen denselben Text. Betrachter sehen keine Ersetzen-Felder.

### REQ-EDIT-024 Listen im Text
- **Seit:** 4.20.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Aufzählungen und nummerierte Listen in Notizen, Texten und Formen, ohne Rich Text: Listen bleiben Klartext, damit gemeinsames Tippen, Abgleich, Suche, Kopieren und Exporte unverändert funktionieren.
- **Akzeptanzkriterien:**
  - „- “ oder „* “ am Zeilenanfang wird zu „• “, „1. “ (bzw. „1) “) beginnt eine nummerierte Liste. Strg+Z im Textfeld nimmt die Umwandlung zurück.
  - Enter setzt die Liste mit demselben Zeichen bzw. der nächsten Nummer fort und nummeriert folgende Punkte derselben Ebene neu. Enter in einem leeren Punkt geht eine Ebene zurück, auf der obersten Ebene endet die Liste. Umschalt+Enter macht einen Zeilenumbruch ohne neuen Punkt.
  - Tab und Umschalt+Tab ändern die Ebene der Punkte in der Auswahl (bis 3 Ebenen, je zwei Leerzeichen Einzug, Zeichen • ◦ ▪); nummerierte Punkte zählen auf jeder Ebene eigen. Die Rücktaste direkt hinter dem Zeichen geht eine Ebene zurück bzw. entfernt das Zeichen.
  - Außerhalb von Listen behalten Tab (nächste Notiz daneben) und Enter ihr Verhalten. In Mindmap-Knoten, Tabellenzellen, Code und Formen mit Abschnitten (UML-Klasse) gibt es keine Listen.
  - Linksbündige Listenpunkte werden mit hängendem Einzug umbrochen: Folgezeilen beginnen unter dem Text, nicht unter dem Zeichen. Das gilt auch für PNG, SVG, PDF und Druck; PowerPoint erhält den hängenden Einzug als Absatzformat. Auch „- “ und „* “ aus eingefügtem Text werden so dargestellt.
  - Bekannte Grenze: Beim Tippen zeigt das Textfeld Folgezeilen ohne hängenden Einzug; fremde Cursor in umbrochenen Listenpunkten können deshalb leicht versetzt stehen.
  - Geändert in 4.56.10: Nach Strg+Z oder Strg+Y in einer Liste ist nichts markiert, die Schreibmarke steht am Ende des geänderten Teils.

### REQ-EDIT-025 Einzeltasten-Kürzel abschaltbar
- **Seit:** 4.20.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** WCAG 2.1.4 (Stufe A): Kürzel aus einer einzelnen Zeichentaste lösen bei Sprachsteuerung und versehentlichen Tastendrücken ungewollt Aktionen aus und müssen sich abschalten lassen.
- **Akzeptanzkriterien:**
  - Im Zahnrad-Menü des Boards („Tastatur“) und in der Hilfe unter „Tastenkürzel“ schaltet „Kürzel mit einzelnen Tasten …“ sie aus und ein. Die Hilfe zeigt den Zustand und was dann noch wirkt.
  - Ausgeschaltet wirken Buchstaben, Ziffern, Satz- und Sonderzeichen ohne Strg, Alt oder Cmd nicht mehr (auch mit Umschalt, etwa Werkzeugtasten, „?“, „/“, Umschalt+1/2). Leertaste, Enter, Entf, Rücktaste, Pfeile, Tab, Esc und alle Kürzel mit Strg, Alt oder Cmd bleiben.
  - Tippen in eine gewählte Tabellenzelle bleibt möglich: Das ist Eingabe in das Element mit dem Fokus, kein Kürzel.
  - Die Einstellung gilt persönlich in diesem Browser für alle Boards, auch für Gäste, und bleibt nach dem Neuladen. Standard: eingeschaltet (bisheriges Verhalten).

### REQ-EDIT-026 Elemente drehen
- **Seit:** 4.20.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Notizen, Formen, Texte, Bilder, Sticker und Stiftstriche lassen sich frei um ihre Mitte drehen. Frames
  (Folien mit Inhalt), Verbinder (folgen ihren Enden), Tabellen, Code, Karten, Dateien und Diagramme bleiben gerade, weil ihre
  Zellen, Felder und Bedienelemente achsparallel arbeiten.
- **Akzeptanzkriterien:**
  - An der Auswahl drehbarer Elemente sitzt schräg über der oberen rechten Ecke ein Dreh-Griff. Ziehen dreht um die Mitte des
    Elements bzw. der Auswahl; mit Umschalt rastet der Winkel in 15°-Schritten ein. Während des Drehens zeigt ein Schild den Winkel.
  - Mehrfachauswahl: Die Elemente drehen sich als Gruppe um die Mitte der Auswahl (Lage und Winkel), freie Linienenden und
    Knickpunkte drehen mit. Enthält die Auswahl nicht drehbare Elemente (außer Linien und Kommentaren), gibt es keinen Dreh-Griff.
  - Kontextmenü „Um 90° drehen“ und „Drehung zurücksetzen“; im Fenster „Position und Größe“ lässt sich der Winkel in Grad eingeben.
  - Gespeichert wird `rotation` in Grad, auf −180 … 180 gebracht (0,01° genau). Server (`lib/sanitize.js`) und Darstellung
    (`safeEl`) verwerfen ungültige Werte. Drehen ist ein normales Feld-Update: Rückgängig, gleichzeitiges Bearbeiten,
    Long-Polling, Kopieren, Duplizieren und Vorlagen übernehmen es. Gäste mit „Beiträge“ dürfen eigene Notizen drehen.
  - Ein einzelnes gedrehtes Element zeigt Auswahlrahmen und Griffe in seiner gedrehten Lage; Größe ändern wirkt in der eigenen
    Lage, die gegenüberliegende Seite bleibt stehen (Alt: von der Mitte, Umschalt: Seitenverhältnis). Einrasten an Kanten anderer
    Elemente gibt es dabei nicht. Bei Mehrfachauswahl gilt die achsparallele Hülle; gleichmäßiges Skalieren bleibt exakt.
  - Treffer, Rahmenauswahl, Hilfslinien, Ausrichten und Verteilen, Frame-Zugehörigkeit, Minimap und automatisches Anordnen
    arbeiten mit der gedrehten Fläche bzw. ihrer achsparallelen Hülle.
  - Verbinder docken am gedrehten Umriss an: Seitenmitten und feste Andockpunkte drehen mit, ebenso die Austrittsrichtung.
  - Kommentare an einem Element drehen mit ihm. Der Texteditor beim Tippen ist mitgedreht.
  - PNG, SVG, PDF und Vorschaubilder zeigen die Drehung. Der PowerPoint-Export setzt bei bearbeitbaren Notizen, Texten, Formen
    und Bildern das Attribut `rot` (60000stel Grad), was als Bild kommt, ist schon gedreht gezeichnet.
  - Text eines gedrehten Textelements wächst in seiner eigenen Richtung; die obere Kante bleibt stehen.

### REQ-EDIT-027 Ebenen schrittweise ändern
- **Seit:** 4.21.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Die Auswahl lässt sich Schritt für Schritt vor oder hinter die Elemente legen, die sie berührt.
- **Akzeptanzkriterien:**
  - Kontextmenü „Eine Ebene nach vorn“ und „Eine Ebene nach hinten“, dazu Bild↑ und Bild↓ bei gewählten Elementen. Strg+] / [,
    Strg+Bild↑ / Bild↓ und Strg+Umschalt+↑ / ↓ legen weiterhin ganz nach vorn und hinten.
  - Steht der Fokus in einem Eingabefeld oder in einem Bereich mit eigenem Bildlauf (Chatverlauf, Listen in Panels und Menüs),
    bleiben Bild↑ und Bild↓ dort und blättern. In der Präsentation wechseln sie die Folie.
  - Ein Schritt überspringt alles, was die Auswahl nicht berührt; Linien zählen mit ihrem Verlauf, nicht mit ihrer Hülle.
    Berührt sie in dieser Richtung nichts, sagt das eine Meldung.
  - Mehrere gewählte Elemente behalten ihre Reihenfolge untereinander. Gesperrte Elemente bleiben, wo sie sind.
  - Geändert wird nur `z` der gewählten Elemente, als ein Schritt, der sich rückgängig machen lässt. Frames, Themengruppen und
    Inhalte bleiben in ihren Schichten; eine Vorlagenfläche, die vor einen Inhalt gelegt wird, zählt danach als Inhalt.
  - Geändert in 4.56.9: Die Übersicht der Tastenkürzel nennt Strg+Bild↑ / Bild↓ nicht mehr, weil Browser damit den Tab wechseln.

### REQ-EDIT-028 Eigene Farben und Pipette
- **Seit:** 4.21.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Häufig gebrauchte Farben lassen sich merken, Farben vom Bildschirm aufnehmen.
- **Akzeptanzkriterien:**
  - Jede Farbauswahl eines Elements zeigt unter der Palette „Eigene Farben“, sobald es welche gibt. „Merken“ legt die gewählte
    Farbe dort ab, jede nur einmal und höchstens 30. „Entfernen …“ schaltet um: Ein Klick auf eine eigene Farbe entfernt sie dann.
  - Notiz, Stift und Marker bieten die eigenen Farben auch für neue Elemente an.
  - Gespeichert wird in diesem Browser für alle Boards, wie die übrigen persönlichen Einstellungen der Bedienung, auch für Gäste.
    Der Server erfährt nichts davon.
  - Der Knopf „Farbe vom Bildschirm aufnehmen“ erscheint nur, wenn der Browser die Schnittstelle EyeDropper anbietet (derzeit
    Chromium über eine sichere Verbindung). Abbrechen mit Esc ändert nichts.

### REQ-EDIT-029 Einzelne Wörter formatieren
- **Seit:** 4.23.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** In Notizen, Texten und Formen lassen sich einzelne Wörter anders formatieren als der übrige Text.
- **Akzeptanzkriterien:**
  - Sind beim Schreiben Wörter markiert, wirken Fett, Kursiv, Unterstrichen, Durchgestrichen, Textfarbe und Textmarker nur auf sie,
    in der Leiste und mit Strg+B, Strg+I und Strg+U. Ist nichts oder der ganze Text markiert, gelten sie für das ganze Element.
  - Ein Wort lässt sich auch in fettem Text normal setzen. Wird danach das ganze Element formatiert, gilt das auch für dieses Wort.
  - Beim Schreiben in einem formatierten Wort und direkt dahinter läuft die Formatierung weiter, direkt davor nicht. Wird ein Wort
    ersetzt, auch über Suchen und Ersetzen, behält der neue Text das Aussehen des ersten ersetzten Zeichens.
  - Schreiben und formatieren mehrere gleichzeitig denselben Text, bleibt die Formatierung an ihren Wörtern, und alle sehen dasselbe.
    Rückgängig nimmt nur die eigene Änderung zurück.
  - Der gespeicherte Text bleibt reiner Text; Suche, Text- und CSV-Export sind unverändert. Die Formatierung steht im Feld `runs`.
    Der Server nimmt nur bekannte Angaben an und führt die Bereiche mit, wenn neuer Text ohne sie eintrifft.
  - PowerPoint-Export und -Import übernehmen die Formatierung samt Links (ab 4.24.0), Bild- und PDF-Export zeigen sie. Die
    öffentliche API liest und schreibt sie als `textRuns` (ab 4.24.0).
  - Texte ohne einzeln formatierte Wörter behalten Umbruch, Größe und Eingabefeld.
  - Geräte, die nur per Finger bedient werden, zeigen die Formatierung und behalten sie beim Schreiben; einzelne Wörter
    formatieren sie nicht.
  - Ausgenommen sind Titel, Beschriftungen von Linien, Tabellenzellen, Codeblöcke und Klassenformen.

### REQ-EDIT-030 Links an einzelnen Wörtern
- **Seit:** 4.24.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Markierte Wörter in Notizen, Texten und Formen verweisen auf eine Adresse.
- **Akzeptanzkriterien:**
  - Sind beim Schreiben einzelne Wörter markiert, gilt der Link-Knopf der Leiste für sie, sonst für das ganze Element.
  - Verlinkte Wörter sind unterstrichen und zeigen ihre Adresse beim Darüberfahren. Beim Betrachten und Präsentieren öffnet sie ein
    Klick, beim Bearbeiten Strg+Klick oder das Kontextmenü. So wählt ein gewöhnlicher Klick weiterhin aus.
  - Ziehen ab einem verlinkten Wort verschiebt die Ansicht und öffnet nichts.
  - Erlaubt sind nur Adressen mit http, https und mailto bis 2000 Zeichen; der Server verwirft andere. Sie öffnen in einem neuen Tab.
    Die Adresse eines Elements desselben Boards springt dorthin.
  - Gäste mit der Stufe „Beiträge“ setzen keine Links, wie am ganzen Element.
  - Hinter einem verlinkten Wort weitergeschriebener Text gehört nicht zum Link.
  - Geändert in 4.56.11: Kopien von Elementen und Boards, der JSON-Import und Vorlagen schreiben Links auf mitgekommene Elemente um, auch in Dokumenten. Sie führen zur Kopie, alle anderen bleiben, wie sie sind.

### REQ-EDIT-031 Formatiert einfügen
- **Seit:** 4.24.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Beim Schreiben in Notizen, Texten und Formen behält eingefügter Text die Formatierung einzelner Wörter.
- **Akzeptanzkriterien:**
  - Aus anderen Programmen kommen fett, kursiv, unterstrichen, durchgestrichen und Links mit; Farben und Schriftgrößen nicht.
  - Zwischen Texten in vibeboard bleiben auch Farbe und Textmarker erhalten.
  - Eingefügt wird immer der reine Text der Zwischenablage. Fremdes HTML gelangt nicht in die Seite; passt es nicht zum Text, wird
    ohne Formatierung eingefügt.

### REQ-EDIT-032 Schriftarten
- **Seit:** 4.34.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Überschriften, Zitate oder Befehle lassen sich durch die Schrift abheben.
- **Akzeptanzkriterien:**
  - Notizen, Formen, Texte und Karten gibt es in der Standardschrift, mit Serifen oder in Schreibmaschinenschrift. Die Schrift gilt für das ganze Element, auch bei einzeln formatierten Wörtern. Bei Karten gilt sie für Titel, Beschreibung und eigene Felder.
  - Es sind Schriften des Geräts. Umbruch und automatische Größe richten sich nach der gewählten Schrift; Anzeige, Eingabe, PNG, SVG und PDF verwenden dieselbe. PowerPoint und Visio erhalten Georgia bzw. Courier New.
  - Auf Geräten mit anderen Schriften kann der Umbruch leicht abweichen, wie bei der Standardschrift.
  - „Format übertragen“ nimmt die Schrift mit. Gäste mit der Stufe „Beiträge“ wählen sie für eigene Notizen.
  - Der Server lässt nur diese Auswahl zu. Eigene Schriftdateien gibt es nicht.

### REQ-EDIT-033 Elementart umwandeln
- **Seit:** 4.38.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Notizen, Formen und Texte lassen sich ineinander und in Frames umwandeln.
- **Akzeptanzkriterien:**
  - Notiz, Form und Text werden ineinander umgewandelt, auch mehrere zugleich, in einem Schritt für Rückgängig. Text samt Formatierung, Verbinder, Kommentare, Autor, Link, Gruppe und Ebene bleiben, Schlagwörter und Farben, soweit die Zielart sie kennt.
  - Was verloren ginge (zum Beispiel Schlagwörter, Rahmen oder die besondere Form), nennt eine Rückfrage. Geht nichts verloren, entfällt sie.
  - „Zu Frame machen“ setzt den Text als Namen ein, gekürzt auf 200 Zeichen. Ohne Text bekommt der Frame den nächsten freien Namen.
  - Frames haben keine Reaktionen: Der Server entfernt sie, die Rückfrage nennt sie. Rückgängig bringt sie zurück, solange der Server nicht neu gestartet wurde. Abgegebene Stimmen bleiben am Element und lassen sich zurücknehmen.
  - Schreibt gerade jemand anderes in dem Element, bleibt der Editor beim Wechsel zwischen Notiz, Form und Text offen. Wird es ein Frame, schließt er sich, und die Eingabe steht im Namen, nach Rückgängig wieder im Text. Eingaben auf einem alten Stand landen nie an falscher Stelle.
  - Ist eines der Elemente gesperrt oder inzwischen gelöscht, ändert sich nichts, und eine Meldung sagt das. Mindmap-Knoten lassen sich nicht umwandeln.
  - Der Server prüft die Rechte wie bei jeder Änderung. Private Beiträge bleiben beim Umwandeln privat und werden nie zu Frames. Gäste mit Beiträgen wandeln nichts um. Wandelt jemand ihre Notiz um, zählt sie nicht mehr für ihre Höchstzahl.
  - Geändert in 4.66.0: Benennt jemand den neuen Frame um, während noch eine Eingabe in die frühere Notiz offen ist, bleibt der neue Name stehen, und nur bisher Ungesendetes kommt dazu. Einen von selbst vergebenen Namen ersetzt die Eingabe. Wird der Name zu lang, erscheint die Eingabe zum Kopieren. Umgekehrt fehlt im Namen nichts, was beim Umwandeln noch unterwegs war.
  - Geändert in 4.65.0: Notizen, Formen und Texte lassen sich auch in Karten umwandeln und Karten zurück.
    - Die erste Zeile wird der Titel, der Rest die Beschreibung. Ist die erste Zeile länger als 100 Zeichen, steht ihr Ende in der Beschreibung. Kein Text entfällt. Zurück entsteht aus beidem wieder ein Text.
    - Die Rückfrage nennt, was die Karte nicht zeigt (Schriftformat, Links im Text, Überschrift, Drehung, Deckkraft, besondere Form, Rahmen, Rolle als Statusspalte), und umgekehrt, was nur Karten haben: Status, Zuständige, Termine, Priorität, Story Points, Ticket, „Blockiert durch“, Maßnahme und eigene Felder.
    - Entsteht die Karte in einer Statusspalte, bekommt sie deren Status.
    - Schreibt gerade jemand anderes in der Notiz, steht die Eingabe danach in der Karte. Auch wenn mehrere gleichzeitig schreiben oder jemand die Karte schon ergänzt hat, führt der Server alles zusammen. Nichts entfällt. Ist der Dialog einer Karte offen, die jemand umwandelt, sagt er das und speichert nichts mehr.
    - Eine Karte, die umgewandelt wird, verlässt eine laufende Schätzrunde wie eine gelöschte. Karten werden nicht zu Frames.
  - Geändert in 4.67.0: Ein Frame-Name über 200 Zeichen wird nur noch gekürzt, wenn wirklich eine Eingabe dazukommt. Steht die Eingabe schon im Namen, kommt sie nicht ein zweites Mal hinein.

### REQ-EDIT-034 Form in eine Linie einfügen
- **Seit:** 4.38.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Eine Verbindung lässt sich an einer Stelle durch eine Form unterbrechen.
- **Akzeptanzkriterien:**
  - Ein Klick mit dem Werkzeug „Form“ auf eine Linie setzt die Form dort ein und teilt die Linie. Ohne Maus geht es über „Form einfügen“ im Menü der gewählten Linie; dann liegt die Form in der Mitte.
  - Beide Teile behalten Farbe, Stärke, Linienart, Linienenden und Ebene. Knickpunkte bleiben bei ihrem Teil. Die Beschriftung steht nur an dem Teil, auf dem sie lag.
  - Auf kurzen Linien wird die Form kleiner, damit beide Teile zu sehen sind.
  - Alles zusammen ist ein Schritt für Rückgängig. Gesperrte Linien lassen sich nicht teilen.

### REQ-EDIT-035 Inhalt leeren
- **Seit:** 4.38.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Inhalte mehrerer Elemente lassen sich gezielt zurücksetzen.
- **Akzeptanzkriterien:**
  - Ein Dialog bietet Text, Schlagwörter, Zuständige, Termine und Reaktionen an, soweit vorhanden, mit Anzahl. Nichts ist vorausgewählt.
  - Kartentitel, Frametitel und freie Texte bleiben: Ein leerer Text wäre nicht mehr zu finden. Bei Karten leert „Text“ die Beschreibung.
  - Ist eines der Elemente gesperrt, ändert sich nichts.
  - Reaktionen entfernt der Server, für alle genannten Elemente oder für keines. Das dürfen Besitzer und Bearbeitende, nicht bei einer Sperre durch Moderation oder Ebene. Rückgängig holt sie nicht zurück; das sagt der Dialog vorher. Alles andere ist ein Schritt für Rückgängig.

### REQ-EDIT-036 Lasso-Auswahl
- **Seit:** 4.38.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Elemente lassen sich auswählen, indem man sie frei umfährt.
- **Akzeptanzkriterien:**
  - Das Werkzeug (Taste Q) wählt jedes Element, von dem mindestens 90 % in der Schlinge liegen: bei Flächen nach Fläche, auch gedreht, bei Linien und Skizzen nach Länge, unabhängig davon, wie dicht eine Skizze aufgezeichnet ist. Gruppen werden ganz gewählt.
  - Umschalt ergänzt die Auswahl. Danach ist wieder das Auswahlwerkzeug aktiv. Trifft die Schlinge nichts, erklärt eine Meldung die Regel.
  - Eingeklappte Mindmap-Äste zählen nicht mit.
  - Auch bei Tausenden Skizzen, Linien oder gedrehten Elementen bleibt die Auswahl flüssig (`npm run test:convert` begrenzt die Rechenschritte).

### REQ-EDIT-037 Gerade Striche
- **Seit:** 4.38.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Mit Umschalt zeichnen Stift und Marker gerade.
- **Akzeptanzkriterien:**
  - Solange Umschalt gedrückt ist, entsteht ab dieser Stelle eine Gerade. Nahe an waagerecht, senkrecht und 45° rastet sie ein. Nach dem Loslassen geht es frei weiter, im selben Strich.

### REQ-EDIT-038 Nur mit Stift zeichnen
- **Seit:** 4.39.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Auf Tablets zeichnet der Stift, der Finger bedient das Board.
- **Akzeptanzkriterien:**
  - Einstellung „Nur mit Stift zeichnen“, je Browser, von Haus aus aus.
  - Bei Stift, Marker und Radierer verschiebt ein Finger die Ansicht, kurzes Antippen wählt aus, zwei Finger zoomen. Der Stift zeichnet, die Maus auch.
  - Solange der Stift aufliegt, zählt keine Berührung (Handballen).

### REQ-EDIT-039 Schrift einpassen und mitskalieren
- **Seit:** 4.42.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Die Schrift folgt auf Wunsch der Größe des Elements.
- **Akzeptanzkriterien:**
  - Textfelder kennen wie Notizen und Formen die Schriftgröße „Auto“: Die Schrift füllt dann den Rahmen, der sich frei in Breite und Höhe ziehen lässt.
  - Umschalt beim Ziehen an einer Ecke skaliert die Schrift von Formen, Notizen und Texten im selben Verhältnis mit, höchstens bis 128. Tabellen behalten ihre Schriftgröße.

### REQ-EDIT-040 Voreinstellungen der Werkzeuge
- **Seit:** 4.42.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Häufig gebrauchte Einstellungen von Stift, Marker, Notiz, Form und Text lassen sich benennen und wieder abrufen.
- **Akzeptanzkriterien:**
  - Das Fenster des Werkzeugs bietet „Aktuelle Einstellungen merken …“ und die gemerkten Voreinstellungen zum Anwenden und Löschen. Über „Mehr“ lassen sich auch die Einstellungen eines vorhandenen Elements merken.
  - Für Notizen, Formen und Texte lässt sich eine Schriftgröße für neue Elemente wählen. „Aussehen auf Standard zurücksetzen“ entfernt eigene Vorgaben.
  - Voreinstellungen liegen am Konto und gelten auf allen Boards und Geräten, höchstens 40 je Person. Niemand sonst sieht sie. Gäste haben keine; die Schriftgröße merkt sich der Browser auch bei ihnen.
  - Der Server speichert nur bekannte Angaben mit gültigen Werten.
  - Das Textwerkzeug öffnet sein Fenster erst beim zweiten Klick, damit es beim Schreiben nicht stört.

### REQ-EDIT-041 Verbindungen als Liste
- **Seit:** 4.42.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Die Verbindungen eines Elements lassen sich ohne Maus lesen und verfolgen.
- **Akzeptanzkriterien:**
  - Strg+. öffnet am gewählten Element eine Liste seiner Verbindungen mit Richtung, Gegenstück und Beschriftung. Bei Mindmap-Knoten mit Unterknoten klappt Strg+. weiter den Ast; dort öffnet Strg+Umschalt+. die Liste. Der Eintrag „Verbindungen anzeigen …“ steht auch unter „Mehr“.
  - Eingabe springt zum Gegenstück und wählt es aus, „Linie“ wählt die Linie. Pfeil auf und ab wechseln die Zeile.
  - Die Liste folgt Änderungen anderer Personen. Gegenstücke, die jemand nicht sehen darf, heißen nur „ein für dich nicht sichtbares Element“.
  - Das geht auch beim bloßen Ansehen. Es entstehen keine Anfragen an den Server.

### REQ-EDIT-042 Farbschemata für Frames
- **Seit:** 4.44.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Ein Frame bekommt mit seinem Inhalt auf einmal aufeinander abgestimmte Farben.
- **Akzeptanzkriterien:**
  - „Farbschema …“ im Menü eines oder mehrerer gewählter Frames bietet acht Schemata. Eine Vorschau zeigt den eigenen Inhalt; bei mehr als 400 Elementen steht dort ein Beispiel mit Hinweis.
  - Gefärbt werden der Frame, Notizen, Formen, Texte, Linien und schlecht lesbare Zeichnungen. Karten, Tabellen, Bilder, Code, Dateien, Linkkarten, Diagramme und Marker behalten ihre Farben. Text und Linien darauf richten sich nach deren Fläche; über Bildern behalten sie ihre Farbe.
  - Gleiche Farben bleiben untereinander gleich, solange das Schema genug Farben hat (sechs), neutrale Flächen bleiben neutral. Texte erreichen einen Kontrast von mindestens 4,5 : 1, Linien und ihre Beschriftungen 3 : 1.
  - Das Anwenden ist ein Schritt für „Rückgängig“. „Standard“ setzt auf die üblichen Farben zurück, nicht auf die Farben von vorher.
  - Gesperrte Elemente, Elemente in einer laufenden Prüfung und solche, die die Person nicht sehen darf oder gerade ausgeblendet hat (Ebenen, eingeklappte Mindmap-Äste), bleiben unverändert. Die Meldung nennt ihre Zahl, sobald etwas ausgelassen wurde. Ist der Frame selbst gesperrt, fehlt der Eintrag.
  - Höchstens 3000 Elemente je Frame. Wer nur ansehen oder kommentieren darf, hat den Eintrag nicht.

### REQ-EDIT-043 KI-Funktionen auf dem Board
- **Seit:** 4.54.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Bearbeitende lassen sich Routinearbeit abnehmen: zusammenfassen, Notizen ordnen, übersetzen, ein Diagramm entwerfen. Ob es die Funktionen gibt, entscheidet die Administration ([REQ-ADMIN-032](10-administration.md)), was dabei hinausgeht, regelt [REQ-SEC-026](11-sicherheit.md).
- **Akzeptanzkriterien:**
  - Nichts geschieht von selbst. Jeder Aufruf beginnt mit einem Klick, das Ergebnis erscheint als Vorschau, und das Board ändert sich erst mit einem weiteren Klick. Jedes Einfügen ist ein Schritt für „Rückgängig“.
  - Vor dem Senden zeigt der Dialog Host, Modell, Zahl der Texte und Zeichen und genau die Texte, die hinausgehen. Hat sich davon oder am eingetragenen Dienst (Schnittstelle, ganze Adresse, Modell) bis zum Senden etwas geändert, wird nichts gesendet, und der Dialog zeigt den neuen Stand.
  - **Zusammenfassen:** Themen mit Stichpunkten und nächste Schritte, vor dem Einfügen als Textelement bearbeitbar oder zum Kopieren.
  - **Notizen gruppieren** nach Thema oder Stimmung: Je Gruppe entsteht ein Frame mit änderbarem Titel. Jede Notiz bleibt erhalten und unverändert. Was der Dienst auslässt, liegt in „Ohne Gruppe“; gesperrte Notizen bleiben, wo sie sind, und die Meldung nennt ihre Zahl.
  - **Übersetzen** in eine von 29 Sprachen, als Kopie daneben oder an Ort und Stelle. Texte, die inzwischen geändert oder gesperrt sind, bleiben unverändert und werden gezählt. Formeln und Tabellenspalten mit festem Feldtyp werden nicht übersetzt. Die Formatierung einzelner Wörter entfällt.
  - **Diagramm oder Mindmap** aus einer Beschreibung: Fluss-, Sequenz-, Zustands-, Klassen-, ER-Diagramm oder Mindmap. Der Diagrammtext lässt sich bearbeiten und mit weiteren Beschreibungen anpassen. Eingefügt werden gewöhnliche Formen und Verbindungen.
  - Eine laufende Anfrage lässt sich abbrechen. Auch das Schließen des Dialogs beendet sie.
  - Höchstens 500 Texte mit zusammen 60.000 Zeichen je Anfrage. Es wird nichts gekürzt, sondern abgelehnt.
  - Jede Vorschau weist darauf hin, dass das Ergebnis von einer KI stammt und Fehler enthalten kann.

### REQ-EDIT-044 Frame um die Auswahl
- **Seit:** 4.65.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Um ausgewählte Elemente lässt sich nachträglich ein Frame legen.
- **Akzeptanzkriterien:**
  - „Frame um die Auswahl legen“ steht im Menü der Auswahl unter „Anordnen“. Der Frame umschließt alles Ausgewählte mit 40 px Rand, der Name lässt sich gleich eintippen.
  - Die Elemente selbst bleiben unverändert, auch gesperrte. Ausgewählte Frames liegen danach im neuen Frame und werden nicht verdeckt, auch wenn gerade eine höhere Ebene aktiv ist.
  - Kommentare zählen nicht mit. Das Anlegen ist ein Schritt für „Rückgängig“. Wer nur ansehen oder kommentieren darf, hat den Eintrag nicht.

### REQ-EDIT-045 Auswahl nach Elementart eingrenzen
- **Seit:** 4.65.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Eine gemischte Auswahl lässt sich auf eine Elementart eingrenzen.
- **Akzeptanzkriterien:**
  - Enthält die Auswahl mehrere Arten, nennt „Auswahl eingrenzen“ im Menü der Auswahl jede Art mit ihrer Anzahl, die häufigste zuerst. Ein Klick lässt nur diese ausgewählt.
  - Das gilt auch für Elemente einer Gruppe: Die übrigen der Gruppe kommen nicht wieder hinzu.
