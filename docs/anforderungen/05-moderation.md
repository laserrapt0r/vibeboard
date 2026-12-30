# 05 – Moderation und Präsentation

### REQ-MOD-001 Gemeinsamer Timer
- **Seit:** 1.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Voreinstellungen 1, 2, 3, 5, 10, 15, 30 Minuten oder frei 1–180 Minuten.
  - Pause, Fortsetzen, +1 Minute und Beenden wirken bei allen Teilnehmenden.
  - Die Anzeige ist unabhängig von abweichenden Gerätezeiten synchron (Abgleich mit der Serverzeit).
  - Bei Ablauf ertönt ein Signal und die Anzeige pulsiert; die letzten 10 Sekunden sind hervorgehoben.
  - Betrachter sehen den Timer, können ihn aber nicht steuern.
  - Geändert in 4.39.0: Der Server übernimmt nur Dauer, Restzeit, Ende, Lauf und Musik, keinen Namen. Musik siehe [REQ-MOD-024](#req-mod-024-musik-zum-timer).
  - Geändert in 4.55.5: Die Knöpfe am Timer folgen der Moderation ohne Neuladen; sind Werkzeuge vorbehalten, sehen sie nur Moderierende. Signal und Hinweis beim Ablauf bekommen auch Betrachter.
  - Geändert in 4.56.5: Nach Ablauf heißt der Knopf „Neu starten“. Ton und Meldung zum Ende gibt es nur, wo der Timer vorher lief, nicht beim späteren Öffnen des Boards.

### REQ-MOD-002 Abstimmungen
- **Seit:** 1.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Start mit optionaler Frage und 1–50 Stimmen pro Person.
  - Klick auf Notiz, Form, Karte, Bild, Text oder Sticker vergibt eine Stimme, Alt-/Umschalt-Klick nimmt sie zurück.
  - Während der Abstimmung sieht jede Person nur die eigenen Stimmen; das Stimmenlimit prüft der Server.
  - Nach dem Beenden: Ergebnisliste sortiert nach Stimmen, Zahlen an den Elementen; Ergebnisse ausblendbar oder löschbar.
  - Auch Betrachter dürfen abstimmen; Stimmen sind nur für vorhandene Elemente möglich.
  - Geändert in 4.15.0: Beenden und Abbrechen einer laufenden Abstimmung sehen und dürfen nur die startende Person, Besitzer, Moderierende und die Retro-Leitung; sind sie alle weg, Bearbeitende. Der Server prüft das und setzt Name und Kennung der startenden Person selbst. „Für mich pausieren“ bleibt für alle: Es wirkt nur im eigenen Browser.
  - Geändert in 4.15.0: Eine eigene Stimme nimmt das Minus neben ihr zurück, ohne Alt oder Umschalt, also auch auf Touch. Mit dem Finger zählt eine Stimme erst beim kurzen Antippen: Langes Drücken und Wischen sind keine Stimme.
  - Geändert in 4.39.0: Fremde Stimmen verlassen den Server während der Abstimmung nicht mehr, auch nicht an Besitzer und Moderation. Nach dem Ende stehen sie im Ergebnis ohne Kennung und je Element nach Größe sortiert. Bereich, Arten, Fertigmeldung und Zustimmung siehe [REQ-MOD-018](#req-mod-018-abstimmung-eingrenzen-und-beenden) und [REQ-MOD-019](#req-mod-019-zustimmen-oder-ablehnen).
  - Geändert in 4.39.0: Mit der Tastatur vergeben + und − am ausgewählten Element eine Stimme oder nehmen sie zurück, auch beim bloßen Ansehen.
  - Geändert in 4.55.5: „Für mich pausieren“ gilt nur für die laufende Abstimmung. Die Zeilen der Ergebnisliste sind mit der Tastatur erreichbar.
  - Geändert in 4.56.5: „Abstimmung abbrechen“ und „Ergebnisse löschen“ fragen vorher nach.
  - Geändert in 4.56.11: Kommt ein gelöschtes Element zurück, gehören seine Stimmen wieder dazu, solange dieselbe Abstimmung besteht und das Board durchgehend im Speicher des Servers liegt, also in der Regel, solange jemand darauf arbeitet. Wer seine Punkte inzwischen anders vergeben hat, bekommt nur so viele zurück, wie noch frei sind.

### REQ-MOD-003 Präsentationsmodus
- **Seit:** 1.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Frames werden in der im Frames-Panel festgelegten Reihenfolge als Folien gezeigt (Vollbild).
  - Weiter mit Pfeiltasten, Bild↓, Leertaste oder Enter; zurück mit Pfeiltasten, Bild↑ oder Rücktaste; Ende mit Esc.
  - Inhalte außerhalb der aktuellen Folie werden ausgeblendet; Bedienelemente sind verborgen.
  - Geändert in 4.11.5: Während der Präsentation wählen Buchstabentasten kein Werkzeug und legen nichts an. Ein Doppelklick beim Abstimmen öffnet keinen Editor (REQ-MOD-002).
  - Geändert in 4.15.0: Die Leiste ist beim Start und nach jeder Aktivität voll sichtbar und tritt erst nach 3 Sekunden Ruhe zurück, nicht bei Fokus und nicht auf Touch-Geräten. Auf der ersten Folie ist Zurück, auf der letzten Weiter deaktiviert.
  - Geändert in 4.15.0: Ohne Frames fragt ein Dialog nach „Frame anlegen“ (Werkzeug) oder „Ganzes Board zeigen“ (eine Ansicht). Wer nur ansehen darf, sieht nur die Ansicht.
  - Geändert in 4.16.0: Beim Start fragt ein Dialog „Für alle präsentieren?“, siehe [REQ-MOD-012](#req-mod-012-präsentieren-für-alle). Wer die Rolle dafür nicht hat, präsentiert ohne Frage nur für sich.
  - Geändert in 4.56.7: Verschiebt oder vergrößert jemand den gezeigten Frame, zieht der Ausschnitt mit. Wird er gelöscht, folgt die nächste Folie; war es die einzige, endet die Präsentation mit einem Hinweis.
  - Geändert in 4.56.12: Die Leiste der präsentierenden Person bleibt dabei bedienbar.

### REQ-MOD-004 Schätzrunde
- **Seit:** 3.2.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Aufwand einer Karte gemeinsam schätzen, ohne dass frühe Werte die anderen beeinflussen.
- **Akzeptanzkriterien:**
  - Start über das Menü „Mehr“ einer Karte oder Moderieren → Schätzrunde („Schätzrunde starten“) mit Kartendeck Fibonacci (0–100, ?, ☕), T-Shirt-Größen (XS–XXL) oder Stunden.
  - Alle Teilnehmenden – auch Betrachter – wählen verdeckt eine Karte und können sie ändern oder zurücknehmen. Angezeigt wird nur, wer schon geschätzt hat; die Werte der anderen gibt der Server vor dem Aufdecken nicht heraus. Nur Werte des gewählten Decks werden angenommen.
  - Nach dem Aufdecken: Werte aller Personen, Durchschnitt, Median, Spanne und ein Hinweis bei Einigkeit.
  - Bearbeitende können aufdecken, neu schätzen lassen, einen der häufigsten Werte als Story Points auf die Karte übernehmen und die Runde beenden.
  - Eine laufende Runde übersteht Neuladen und Verbindungsabbrüche. Wird die Karte gelöscht, endet die Runde.
  - „Einigkeit“ wird nur angezeigt, wenn alle denselben Zahlen- bzw. Größenwert gewählt haben (nicht bei „?“ oder „☕“).
  - Geändert in 4.16.0: Eine Runde kann mehrere Karten nacheinander behandeln: ausgewählte Karten, „Alle ohne Schätzung“ oder „Mehrere Karten wählen …“. Alle sehen den Fortschritt („Karte 2 von 5“). Nach dem Übernehmen geht es von selbst weiter, „Nächste Karte“ überspringt ohne Wert. Der Server prüft die Warteschlange beim Start: nur sichtbare Karten, keine doppelten. Gelöschte Karten verlassen sie. Ist die laufende Karte gelöscht, folgt die nächste.
  - Geändert in 4.16.0: Karten stehen im Menü und in der Warteschlange in Leserichtung (von oben nach unten, dann von links nach rechts).
  - Geändert in 4.16.0: Die Meldung „… hat eine Schätzrunde gestartet“ erscheint nur beim Start, nicht beim Weitergehen zur nächsten Karte, auch wenn die erste Karte gelöscht wurde.
  - Geändert in 4.55.5: Schätzen andere, bleibt der Tastaturfokus, wo er ist.
  - Geändert in 4.56.5: Sind die Werkzeuge der Moderation vorbehalten, sehen andere keine Knöpfe zum Aufdecken, Übernehmen und Schließen.
  - Geändert in 4.56.6: Ein Doppelklick oder zwei fast gleichzeitige Klicks auf „Nächste Karte“ oder „übernehmen“ überspringen keine Karte. Auch eine Auswahl wird in Leserichtung geschätzt, nicht in der Reihenfolge des Anklickens.
  - Geändert in 4.56.7: Sind mehr als 201 Karten gewählt, nennt der Startdialog die Grenze. Das Panel lässt sich in niedrigen Fenstern und mit vielen Personen rollen.

### REQ-MOD-005 Moderationsrechte im Workshop
- **Seit:** 3.7.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Moderierende steuern, wer während eines Workshops was darf.
- **Akzeptanzkriterien:**
  - Moderation starten kann, wer bearbeiten darf; die startende Person moderiert, der Besitzer (und Admins) gelten immer als moderierend. Weitere Personen lassen sich über ihr Avatar-Menü zur Moderation hinzufügen oder daraus entfernen.
  - „Bearbeiten für Teilnehmende sperren“: Alle anderen sehen das Board wie Betrachter (Kommentieren, Abstimmen, Schätzen und Reaktionen bleiben möglich); Werkzeuge und Kontextleiste passen sich sofort an. Der Server lehnt Änderungen ab und schickt den gültigen Stand zurück.
  - „Timer, Abstimmung & Co. nur für Moderierende“ (beim Start aktiv): Timer, Abstimmung, Schätzrunde, privater Modus sowie „Alle zu mir holen“ / „Alle folgen mir“ sind Moderierenden vorbehalten; andere erhalten einen Hinweis, der Server lehnt ab.
  - „Für Teilnehmende sperren“ an ausgewählten Elementen (z. B. Hintergründe einer Vorlage): nur Moderierende können diese Elemente ändern, verschieben oder löschen, auch nach Ende der Moderation; danach nur noch der Besitzer. Nur Moderierende können die Sperre setzen oder aufheben.
  - Die Sperren gelten auch für Umbenennen über die Übersicht und für das Wiederherstellen einer Version: Während der Bearbeitungssperre lehnt der Server beides für Nicht-Moderierende ab; enthält das Board für Teilnehmende gesperrte Elemente, dürfen nur Moderierende bzw. der Besitzer eine Version wiederherstellen. Gesperrte Kommentare können nur Moderierende ändern oder löschen.
  - Ein Banner zeigt die laufende Moderation, die Moderierenden und gesperrte Bereiche; abgelehnte Aktionen werden erklärt.
  - Geändert in 4.11.5: Unter der Bearbeitungssperre lässt sich der Boardname nicht ändern; Rückgängig, Wiederholen und Vorlagen nennen die Sperre, Gruppieren täuscht nichts vor. Moderationsknöpfe der Retro setzen Bearbeitungsrechte voraus.
  - Geändert in 4.55.1: Moderieren kann nur, wer das Board bearbeiten darf; mit einer niedrigeren Rolle endet die Moderation. Die Bearbeitungssperre gilt auf dem Server auch für Sitzungswerkzeuge, „Alle zu mir“, den Ticketabgleich und das Vorschaubild. Stimmen, Schätzwerte und Reaktionen bleiben möglich.

### REQ-MOD-006 Retro-Ablauf
- **Seit:** 4.1.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Eine Leiste führt alle durch die Schritte einer Retrospektive und stellt je Schritt die passenden Werkzeuge ein.
- **Akzeptanzkriterien:**
  - Schritte (wählbar): Check-in, Rückblick, Sammeln, Aufdecken, Gruppieren, Abstimmen, Besprechen, Maßnahmen, Abschluss. Optionen: anonym sammeln, Minuten fürs Sammeln und Gruppieren, Stimmen pro Person, Minuten je Thema.
  - Beim Wechsel richtet der Browser der steuernden Person ein: Check-in → Stimmungsumfrage; Sammeln → privater Modus (anonym) und Timer; Aufdecken → privater Modus aus; Gruppieren → Timer; Abstimmen → Abstimmung über Themengruppen (ohne Themen über Beiträge); Besprechen → Abstimmung beenden, Besprechung in der Reihenfolge der Stimmen; Maßnahmen/Rückblick → Maßnahmen-Panel bei allen; Abschluss → ROTI-Umfrage und Zusammenfassung.
  - Steuern darf, wer moderiert – ohne laufende Moderation, wer bearbeiten darf. Der Server prüft das; Teilnehmende sehen die Leiste ohne Steuerknöpfe.
  - Die Leiste zeigt Schritt, Fortschritt und einen Hinweis, was zu tun ist.
  - Geändert in 4.15.0: Eine laufende Retro leitet, wer sie gestartet hat. Andere sehen keine Steuerknöpfe, nur wer leitet; der Server lehnt Schritte, Besprechung, Umfragen und Zufallsauswahl von ihnen ab, außer von Besitzer und Moderierenden. Sind diese alle weg, dürfen Bearbeitende übernehmen.
  - Geändert in 4.15.0: Die Zusammenfassung bietet „Per E-Mail an Beteiligte“ nur mit Mailserver und „An Team-Kanal“ nur auf Team-Boards.
  - Geändert in 4.55.5: Beginnt eine Retro mit „Sammeln“, startet der Server den privaten Modus (anonym, falls gewählt) zusammen mit dem Ablauf. Beim Besprechen bestimmt er die Themen, ihre Reihenfolge nach allen Stimmen und startet den Timer. Beides hängt nicht mehr an der Geschwindigkeit der Leitung. Läuft schon ein privater Modus mit Namen, den die Person nicht umstellen darf, beginnt ein anonymes „Sammeln“ nicht, und sie erfährt den Grund. Lehnt der Server einen Start oder Schritt ab, ändern sich auch Timer, Abstimmung und Umfrage nicht. Gehaltene Eingabetaste schaltet nur einen Schritt weiter.
  - Geändert in 4.56.1: Die Zusammenfassung nennt den Tag, an dem die Retro begann, auch wenn sie später geöffnet wird.
  - Geändert in 4.56.5: Ein Klick auf den laufenden Schritt ändert nichts. Wer zu einem Schritt zurückkehrt, findet dessen Abstimmung oder Umfrage mit allen Stimmen wieder vor. Die Retro-Leitung darf eine Abstimmung dafür auch dann wieder öffnen, wenn jemand anderes sie gestartet hat.
  - Geändert in 4.56.6: Eine geschlossene oder verlassene Besprechung geht beim selben Thema weiter, Erledigtes bleibt abgehakt; im Schritt „Besprechen“ gibt es dafür einen Knopf. „Retro beenden“ löst eine laufende Umfrage mit Stimmen auf. Das Maßnahmen-Panel öffnet sich auch, wenn die Retro mit dem Rückblick beginnt. Haben neue Stimmen die Reihenfolge geändert, beginnt sie beim ersten offenen Thema. Zwei fast gleichzeitige Klicks auf „Erledigt · nächstes“ haken nur ein Thema ab.
  - Geändert in 4.56.12: Eine neue Retro übernimmt den Stand einer Besprechung nicht, die noch von vorher offen war.

### REQ-MOD-007 Themengruppen und Besprechungsmodus
- **Seit:** 4.1.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Ausgewählte Beiträge lassen sich zu einer Themengruppe zusammenfassen (Kontextleiste bei laufender Retro, sonst „Mehr“: „Themengruppe bilden“): eine abgerundete Fläche mit Titel, die ihren Inhalt beim Verschieben mitnimmt. Themengruppen sind keine Folien.
  - Abstimmung über Themen: Ein Klick irgendwo in die Gruppe zählt für das Thema; der Server nimmt Stimmen nur für Themengruppen an.
  - Besprechung: Panel mit allen Themen (nach Stimmen), aktuelles Thema wird bei allen hervorgehoben und angezeigt, Timer je Thema, „Erledigt · nächstes“, zurück, beenden.
  - Abfrage „Weiter diskutieren?“ mit 👍 ✋ 👎 für alle (auch Betrachter), Ergebnis für alle sichtbar.
  - Geändert in 4.55.4: Titel und Stimmenzahl der Themen bestimmt der Server aus dem Board und der beendeten Abstimmung. Private Beiträge erscheinen als „Thema“, Stimmen einer laufenden Abstimmung nicht.

### REQ-MOD-008 Schnellumfragen
- **Seit:** 4.1.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Arten: Stimmungsbarometer (1–5), Fist of Five (0–5), ROTI (1–5), Team-Health-Check (Ampel je Thema, Themen anpassbar), eigene Frage mit 2–8 Antworten.
  - Alle stimmen ab (auch Betrachter) und können die Stimme ändern oder zurücknehmen. Bis zum Auflösen sieht jede Person nur die Zahl der Teilnehmenden und die eigene Stimme.
  - Nach dem Auflösen gibt es nur das Ergebnis (Anzahl je Wert, Mittelwert); die Einzelstimmen verwirft der Server. Das Ergebnis wird je Board gespeichert.
  - Der Verlauf zeigt die Ergebnisse dieses Boards und der vorherigen Retros einer Serie (auf die die Person Zugriff hat).
  - Geändert in 4.34.0: Weitere Arten und „Aufs Board“, siehe REQ-MOD-017.
  - Geändert in 4.55.5: Stimmen andere ab, bleibt der Tastaturfokus im Umfrage-Panel, wo er ist.
  - Geändert in 4.56.1: Der Mittelwert wird kaufmännisch gerundet (1,45 ergibt 1,5).
  - Geändert in 4.56.1: Der Verlauf enthält die neuesten 500 Umfragen einer Serie.
  - Geändert in 4.56.3: Zu viele Antworten (mehr als 8), zu viele Themen (mehr als 12) und Zeilen über 80 Zeichen nennt eine Meldung, der Dialog bleibt offen. Bisher fehlte der Rest still.
  - Geändert in 4.56.5: Wer eine Umfrage für sich ausgeblendet hat, holt sie über „Moderieren“ zurück und sieht das Ergebnis in jedem Fall. Eine Umfrage mit Stimmen zu schließen, bevor sie aufgelöst ist, fragt vorher nach.

### REQ-MOD-009 Zufallsauswahl und Redereihenfolge
- **Seit:** 4.1.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Glücksrad (eine Person) und Redereihenfolge (alle gemischt) aus einer Namensliste (vorbelegt mit den Anwesenden). Der Zufall entsteht auf dem Server, alle sehen dasselbe Ergebnis.
  - Bei „Bewegung reduzieren“ entfällt die Animation.
  - Geändert in 4.56.7: Bis zu 500 Namen, längere Listen lehnt der Dialog mit einer Meldung ab. Das Rad läuft unabhängig von der Zahl der Namen gleich lang.

### REQ-MOD-010 Verborgene Bereiche
- **Seit:** 4.1.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Vorbereitete Inhalte (z. B. Aufgaben im Workshop) bleiben verdeckt, bis die Moderation sie aufdeckt.
- **Akzeptanzkriterien:**
  - Moderierende (Besitzer, bei aktiver Moderation die Moderierenden) schalten einen Frame über „Mehr“ in der Kontextleiste auf „verborgen“.
  - Teilnehmende sehen nur eine Abdeckung mit Hinweis. Inhalte, deren Mittelpunkt im Bereich liegt (und Verbindungen dorthin), liefert der Server nicht aus – weder im Echtzeitkanal noch über Kopien, Versionskopien, Aufgabenlisten oder Vorschaubilder; im Aktivitätsverlauf erscheinen sie ohne Text.
  - Teilnehmende können den Bereich nicht verändern und nichts hineinlegen. Beim Aufdecken, Verschieben oder Löschen des Bereichs erhalten sie die passenden Änderungen sofort.
  - Ändert sich, wer moderiert, laden Teilnehmende den Stand neu.
  - Solange ein Board verborgene Bereiche hat, startet nur der Besitzer die Moderation (sonst sähe, wer sie startet, die Inhalte), und Versionen stellen nur Moderierende wieder her.
  - Kommentare in verborgenen Bereichen erreichen nur Moderierende, lösen keine Benachrichtigungen aus und erscheinen im Aktivitätsverlauf ohne Text. Schätzrunden und Besprechungen geben keine verborgenen Titel preis.
  - Geändert in 4.15.0: Überquert ein Element die Bereichsgrenze, ohne dass sich ein Frame ändert, folgen Verbinder und Kommentare daran sofort. Board- und Versionskopien lassen Verbinder zu nicht mitkopierten Elementen weg.
  - Geändert in 4.45.0: Kommentare, Klebepunkte und Linien, die an Verborgenem hängen, sind mit verborgen, auch über beliebig viele Glieder (etwa ein Kommentar an einem Klebepunkt oder eine Linie an einer Linie) und unabhängig von der Reihenfolge auf dem Board.
  - Geändert in 4.55.1: Verweist eine Änderung auf ein verborgenes Element, antwortet der Server wie bei einem, das es nicht gibt. Ein ganzes Element unter einer verborgenen Kennung lehnt er mit Hinweis ab, damit keine Arbeit verloren geht. Das gilt auch, wenn das verborgene Element inzwischen gelöscht ist: Zurückholen kann es nur, wer moderiert.
  - Geändert in 4.71.1: Kommen Verbergen oder Aufdecken und Löschen zusammen beim Server an, gilt als verborgen gelöscht, was währenddessen irgendwann verborgen war, für alle Elementarten und auch für Linien und Kommentare daran. Ein eigener privater Beitrag, aufgedeckt und gleich gelöscht, bleibt privat.
  - Geändert in 4.71.2: Startet eine Schätzrunde oder geht sie zur nächsten Karte weiter, bleibt der Titel leer, wenn die Karte am Ende des Pakets verborgen ist. Themen, die beim Start der Besprechung verborgen sind, kommen nicht hinein; werden sie im selben Paket danach verborgen, bleibt ihr Titel leer.
  - Geändert in 4.71.3: War ein Element vor einem Paket von Änderungen oder währenddessen verborgen oder privat, erhält davon nur den Endstand, wer es nicht durchgehend sehen durfte, ohne Zwischentext und einzelne Eingaben. Wer es durchgehend sieht, erhält weiter jeden Schritt. War eine Tabelle schon vorher zu sehen, kommen eingefügte, gelöschte und umgeordnete Zeilen und Spalten ohne Text dazu, damit offene Eingaben an ihrer Stelle bleiben.

### REQ-MOD-011 Moderation und Privatmodus ohne Moderierende
- **Seit:** 4.11.3 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Eine Sperre darf ein Team nicht aussperren, nur weil die startende Person gegangen ist.
- **Akzeptanzkriterien:**
  - Ist keine moderierende Person und nicht der Besitzer im Board, nennt das Banner, wer gestartet hat, und Personen mit Bearbeitungsrecht können die Moderation beenden. Übernehmen oder ändern können sie sie nicht.
  - Ebenso dürfen sie den Privatmodus aufdecken, wenn weder die startende Person noch jemand Moderierendes da ist.

### REQ-MOD-012 Präsentieren für alle
- **Seit:** 4.16.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Eine Präsentation nimmt das Publikum mit, ohne dass jemand vorher folgen muss.
- **Akzeptanzkriterien:**
  - Beim Start fragt ein Dialog „Für alle präsentieren?“ mit „Für alle“ und „Nur für mich“. „Für alle“ darf, wer auch „Alle folgen mir“ darf: Bearbeitende, bei vorbehaltenen Werkzeugen nur Moderierende. Der Server prüft das. Läuft schon eine Präsentation für alle, wird sie nicht abgelöst.
  - Der Zustand liegt in der Sitzung des Boards. Alle Teilnehmenden folgen dem Folienwechsel automatisch, auch im Long-Polling, und wer später dazukommt, wird mitgenommen.
  - Das Publikum sieht eine reduzierte Ansicht ohne Werkzeugleisten, mit dem Namen der präsentierenden Person und der Folie. Die Fläche nimmt dort keine Eingaben an. „Selbst umsehen“ (auch Esc) gibt die Oberfläche frei, „Wieder folgen“ springt zur aktuellen Folie.
  - Offene Eingaben, offene Dialoge und laufendes Ziehen werden nicht unterbrochen: Das Folgen beginnt, sobald die Person damit fertig ist, ein Hinweis erklärt das.
  - Die Präsentation endet für alle, wenn sie beendet wird oder die präsentierende Person geht. Kurze Aussetzer bis 6 Sekunden und ein Neustart des Servers beenden sie nicht; bleibt das Lebenszeichen 90 Sekunden aus, endet sie. Besitzer, Moderierende und, wenn niemand davon da ist, Bearbeitende können sie über „Für alle beenden“ beenden; die präsentierende Person behält dann ihre Folien für sich.
  - Bricht die eigene Verbindung ab, verlässt das Publikum die reduzierte Ansicht nach 8 Sekunden. Beim Wiederverbinden nimmt die Sitzung es wieder mit, falls die Präsentation noch läuft.
  - Geändert in 4.16.0: Die Leiste des Publikums wird nur bei einer Änderung neu aufgebaut, ein Klick auf „Selbst umsehen“ geht beim Warten nicht verloren.
  - Geändert in 4.21.0: Das Publikum kann in seiner Leiste die Hand heben, die präsentierende Person sieht die Reihenfolge ([REQ-COLLAB-022](04-zusammenarbeit.md)).
  - Geändert in 4.39.0: Sie lässt sich übergeben ([REQ-MOD-020](#req-mod-020-präsentation-übergeben)).

### REQ-MOD-013 Folie ausblenden
- **Seit:** 4.21.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Ein Frame bleibt auf dem Board, die Präsentation überspringt ihn.
- **Akzeptanzkriterien:**
  - „Folie ausblenden“ und „Folie einblenden“ stehen im Kontextmenü von Frames (auch für mehrere) und als Auge im Panel „Frames“.
    Nötig ist das Bearbeitungsrecht; die Moderationssperre eines Frames gilt auch hier, eine einfache Sperre nicht (wie beim Umordnen).
  - Die Präsentation, allein oder für alle, zeigt und zählt nur die übrigen Folien. „Ab hier präsentieren“ auf einer
    ausgeblendeten beginnt mit der nächsten sichtbaren. Sind alle ausgeblendet, sagt das eine Meldung.
  - Bearbeitende sehen neben dem Frame-Titel ein durchgestrichenes Auge, im Panel „ausgeblendet“. In Exporten fehlt die Marke.
  - PDF-Datei und Druck lassen ausgeblendete Folien aus und nennen ihre Zahl. PowerPoint erhält sie als ausgeblendete Folien.
    PNG, SVG und JSON zeigen das Board und enthalten sie unverändert.
  - Gespeichert wird `slideOff: true` nur an Frames, die keine Themengruppen sind; Server und Darstellung verwerfen alles andere.
  - Das ist kein Schutz des Inhalts: Wer das Board öffnen darf, sieht den Frame dort. Zum Verbergen dienen verborgene Bereiche (REQ-MOD-010).

### REQ-MOD-014 Abstimmungsergebnis weiterverwenden
- **Seit:** 4.25.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Das Ergebnis einer beendeten Abstimmung ([REQ-MOD-002](#req-mod-002-abstimmungen)) lässt sich festhalten und weitergeben.
- **Akzeptanzkriterien:**
  - Das Panel „Abstimmungsergebnis“ bietet „Als CSV exportieren“ und, mit Bearbeitungsrecht, „Als Tabelle aufs Board“ (höchstens 200 Zeilen).
  - Spalten: Platz, Stimmen, Abstimmende (Anzahl, keine Namen), Art, Text. Gleich viele Stimmen ergeben denselben Platz.
  - Private Elemente, verborgene Bereiche und eingeklappte Äste fehlen wie in jedem Export. Wer nicht kopieren darf, sieht beides nicht.
  - Die CSV-Datei folgt den Regeln aus [REQ-IO-011](07-export-import.md).
  - Geändert in 4.39.0: „Als Bild speichern“ erzeugt im Browser ein PNG mit Balken (höchstens 100 Zeilen, der Rest als Zahl), mit denselben Ausnahmen. Bei Zustimmen/Ablehnen stehen beide Zahlen einzeln da.

### REQ-MOD-015 Sprechernotizen und Vortragsfenster
- **Seit:** 4.29.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Wer präsentiert, hat Stichworte zur Folie im Blick, ohne dass das Publikum sie sieht.
- **Akzeptanzkriterien:**
  - „Sprechernotizen …“ im Kontextmenü eines Frames öffnet ein Textfeld (höchstens 5000 Zeichen).
  - Lesen und schreiben dürfen nur Personen mit der Rolle Bearbeiten oder höher. Die Notizen stehen nicht am Element und in keiner anderen Antwort des Servers, auch nicht in Suche, Verlauf, Versionen, Exporten oder der öffentlichen API. Notizen zu verborgenen Frames und zu Frames in verborgenen Bereichen sehen nur Moderierende, auch nachdem ein solcher Frame gelöscht wurde. Sperrt die Moderation das Bearbeiten oder den Frame, gilt das auch für die Notizen.
  - Hat inzwischen jemand anderes gespeichert, zeigt der Dialog dessen Stand; erst ein weiteres Speichern ersetzt ihn.
  - In der Präsentation öffnet ein Knopf der Leiste das Vortragsfenster: Notizen, Titel der Folie und der nächsten, Foliennummer und Zeit. Tasten und Knöpfe darin steuern die Präsentation. Es schließt sich mit deren Ende.
  - Solange es offen ist, beendet das Verlassen des Vollbilds die Präsentation nicht. Ohne Vollbild bietet die Leiste es wieder an, auch nachdem das Fenster von Hand geschlossen wurde.
  - Duplizieren, „Version als neues Board“ und „Nächste Retro“ übernehmen die Notizen der mitkopierten Frames, soweit die Person sie auf dem bisherigen Board heute lesen darf. Innerhalb eines Boards kopierte Frames beginnen ohne Notizen.
  - Auf archivierten Boards sind sie lesbar, aber nicht änderbar. Notizen gelöschter Frames bleiben so lange wie der Papierkorb und sind nach dem Zurückholen des Frames wieder da.

### REQ-MOD-016 Gruppenarbeit in Frames
- **Seit:** 4.33.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Wer einen Workshop leitet, teilt die Anwesenden in Gruppen auf, ohne jede Person einzeln an ihren Platz zu führen.
- **Akzeptanzkriterien:**
  - „Gruppenarbeit in Frames …“ im Menü „Moderieren“ verteilt alle Anwesenden auf höchstens 50 gewählte Frames, zufällig und gleichmäßig oder von Hand. Wer sie startet, und die Moderierenden werden nicht verteilt.
  - Starten darf, wer bearbeiten darf; sind die Werkzeuge der Moderation vorbehalten, nur Moderierende. Ändern und beenden darf, wer gestartet hat oder moderiert.
  - Jede Person springt zu ihrem Frame; eine laufende Geste wird erst beendet. Eine Leiste nennt den eigenen Frame und führt dorthin zurück.
  - Wahlweise bleibt die Ansicht im Frame: Bildmitte und Zoom lassen sich nur so weit ändern, dass er im Blick bleibt. Das ist **kein Zugriffsschutz**, der Dialog sagt das. „Alle zu mir“ und „Alle folgen mir“ wirken dann nicht; eine Präsentation für alle geht vor. Bricht die Verbindung länger als acht Sekunden ab, ist die Ansicht frei.
  - Wer später kommt, wird dem Frame mit den wenigsten Anwesenden zugeteilt. Beim Wiederkommen bleibt die Zuteilung. Wer leitet, kann einzelne Personen umsetzen, neu mischen und das Festhalten umschalten.
  - Beim Beenden kehren alle zu ihrer vorigen Ansicht zurück. Sind 60 Sekunden lang weder die startende Person noch Moderierende da, endet die Gruppenarbeit von selbst; bis dahin darf sie jede Person beenden, die bearbeiten darf. Wer das Bearbeitungsrecht verliert, leitet nicht mehr und sieht nur noch die eigene Zuteilung, auch wenn die Person verbunden bleibt. Auch Archivieren und das Wiederherstellen einer Version beenden sie.
  - Teilnehmende erfahren vom Server nur die eigene Zuteilung, die ganze sehen nur, wer gestartet hat, und die Moderierenden.
  - Private und verborgene Frames kommen nicht in Frage. Wird ein Frame gelöscht oder verborgen, verteilen sich seine Personen auf die übrigen; ohne Frame endet die Gruppenarbeit.

### REQ-MOD-017 Interaktive Aktivitäten
- **Seit:** 4.34.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Gruppen sammeln Begriffe, bewerten, ordnen und raten gemeinsam, ohne das Board zu verlassen.
- **Akzeptanzkriterien:**
  - Neue Arten der Schnellumfrage (REQ-MOD-008): Wortwolke (1–5 Begriffe je Person, je höchstens 30 Zeichen), Skala (ab 0 oder 1 bis 3–10, Enden beschriftbar), gemeinsame Rangfolge (2–8 Einträge), Quiz (2–8 Antworten, eine richtig) und 2×2-Matrix (1–8 Einträge, Achsen beschriftbar).
  - Wer startet, auflöst und beendet, regelt REQ-MOD-008. Antworten dürfen alle mit Zugriff, auch Gäste und Betrachter; archivierte Boards nehmen nichts an.
  - Vor dem Auflösen erhält jede Person nur die eigene Antwort und die Zahl der Teilnehmenden, auch wer moderiert. Die Lösung eines Quiz verlässt den Server vorher gar nicht, auch nicht an die Person, die es gestartet hat.
  - Mit dem Auflösen verwirft der Server die einzelnen Antworten. Übrig bleiben Anzahl je Wert, Häufigkeit der Begriffe (höchstens 60, Groß- und Kleinschreibung zählt zusammen), mittlerer Platz und mittlere Lage. Die Reihenfolge verrät nicht, von wem ein Begriff stammt.
  - Der Server prüft Art, Anzahl und Länge jeder Antwort; Unvollständiges in Rangfolgen und Werte außerhalb der Skala lehnt er ab.
  - Fremde Stimmen unterbrechen die eigene Eingabe nicht. Die Matrix ist mit Maus, Finger und Tastatur bedienbar.
  - „Aufs Board“ fügt das Ergebnis jeder aufgelösten Umfrage als Frame mit bearbeitbaren Elementen ein; das setzt Bearbeiten voraus. Verlauf und Retro-Zusammenfassung zeigen die neuen Arten.

### REQ-MOD-018 Abstimmung eingrenzen und beenden
- **Seit:** 4.39.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Abgestimmt wird nur über das, worum es geht, und die Abstimmung endet, wenn alle so weit sind.
- **Akzeptanzkriterien:**
  - Beim Start lassen sich ein Frame und die Elementarten wählen, über die abgestimmt wird. Es zählt, ob die Mitte des Elements im Frame liegt. Der Bereich ist auf dem Board umrandet, der Hinweis nennt beides. Der Server lehnt andere Stimmen ab.
  - Verlässt ein Element den Bereich oder wird es umgewandelt, nimmt es keine neuen Stimmen an; vergebene lassen sich zurücknehmen und werden wieder frei. Wird der Frame gelöscht, sind keine Stimmen mehr möglich, statt dass das ganze Board gilt.
  - „Ich bin fertig“ meldet und widerruft jede Person selbst. Alle sehen nur die Zahl, nicht wer. Gezählt werden Personen, nicht Fenster.
  - Wahlweise endet die Abstimmung von selbst, sobald alle Anwesenden fertig sind, nach 1–180 Minuten oder bei dem, was zuerst eintritt. Geht jemand, prüft der Server nach 6 Sekunden neu, damit ein kurzer Aussetzer sie nicht beendet; auch eine Fertigmeldung anderer beendet sie in dieser Frist nicht. Ein Neustart des Servers verliert das Ende nicht.
  - „Wieder öffnen“ im Ergebnis setzt eine beendete Abstimmung mit allen Stimmen fort; Fertigmeldungen und Frist beginnen neu. Das darf, wer sie beenden dürfte. Regeln einer begonnenen Abstimmung lassen sich nicht ändern.
  - Archivieren beendet sie.

### REQ-MOD-019 Zustimmen oder ablehnen
- **Seit:** 4.39.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Statt Punkte zu verteilen, bewertet jede Person jedes Element mit Zustimmung oder Ablehnung.
- **Akzeptanzkriterien:**
  - Klick wechselt zwischen Zustimmung, Ablehnung und keiner Stimme, Alt-/Umschalt-Klick lehnt direkt ab, das Minus nimmt zurück. Je Person und Element zählt genau ein Wert, ein Kontingent gibt es nicht.
  - Das Ergebnis nennt beide Zahlen und sortiert nach der Differenz, auch als CSV, Tabelle und Bild.

### REQ-MOD-020 Präsentation übergeben
- **Seit:** 4.39.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Mehrere Personen tragen nacheinander vor, ohne neu zu starten.
- **Akzeptanzkriterien:**
  - Bei einer Präsentation für alle bietet die Leiste „Präsentation übergeben“ an anwesende Personen, die das Board bearbeiten und selbst präsentieren dürften. Der Server prüft Anwesenheit und Recht.
  - Folie und Publikum bleiben. Das Publikum erfährt den neuen Namen, die bisher vortragende Person folgt als Publikum und darf gehen.
  - Bricht die Verbindung der neuen Person ab, gilt REQ-MOD-012: Nach 6 Sekunden ohne Verbindung oder 90 Sekunden ohne Lebenszeichen endet die Präsentation. Sie fällt nicht zurück.
  - Sprechernotizen hängen weiter allein am Bearbeitungsrecht ([REQ-MOD-015](#req-mod-015-sprechernotizen-und-vortragsfenster)), eine Übergabe gibt keine Rechte.

### REQ-MOD-021 Bereich hervorheben
- **Seit:** 4.39.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Alles außerhalb eines Frames oder Bereichs wird abgedunkelt, damit alle auf dasselbe schauen.
- **Akzeptanzkriterien:**
  - „Für alle hervorheben“ im Menü eines Frames, „Bereich hervorheben“ im Menü „Moderieren“ (Auswahl oder aufgezogener Bereich) und ein Knopf in der Präsentationsleiste.
  - Starten und beenden darf, wer bearbeiten darf; sind die Werkzeuge der Moderation vorbehalten, nur Moderierende. Wer später kommt, sieht es auch.
  - Jede Person kann es für sich aufheben und wieder einschalten. Das Board bleibt bedienbar, die Ansicht springt nicht.
  - Ein hervorgehobener Frame wandert mit. Ist er gelöscht, ist nichts abgedunkelt. Was die präsentierende Person auf der Folie hervorhebt, endet mit Übergabe oder Ende der Präsentation. Archivieren und das Wiederherstellen einer Version beenden es.
  - Es ist kein Zugriffsschutz und erscheint in keinem Export.

### REQ-MOD-022 Interaktive Sticker
- **Seit:** 4.39.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Ein Sticker wechselt beim Anklicken zwischen festen Zuständen, etwa offen, Zustimmung, Ablehnung.
- **Akzeptanzkriterien:**
  - „Zustände zum Anklicken …“ legt zwei bis sechs Zeichen fest oder übernimmt einen Vorschlag. Punkte unter dem Sticker zeigen, dass er sich schalten lässt und wo er steht.
  - Klick, Antippen oder Enter am ausgewählten Sticker schaltet weiter; Ziehen verschiebt ihn. Schalten steht nicht in „Rückgängig“, und „Rückgängig“ setzt keine Schaltung anderer zurück.
  - Bearbeitende schalten immer. Bei gesperrter Ebene niemand, bei Sperren der Moderation (Bearbeiten oder Element) nur Moderierende, auch wenn der Sticker für alle freigegeben ist. Kommentierende und Gäste mit Kommentarrecht nur, wenn es am Sticker erlaubt ist. Während einer Moderation ändert diese Erlaubnis nur sie. Ansehende nie.
  - Der Server nimmt nur die festgelegten Zustände an. Exporte, Einbettung und API zeigen den aktuellen.

### REQ-MOD-023 Notizstapel
- **Seit:** 4.39.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Von einem Stapel ziehen Teilnehmende einzelne Notizen ab, Farbe und Größe sind vorgegeben.
- **Akzeptanzkriterien:**
  - „Zu Notizstapel machen“ wandelt eine Notiz um, „Stapel in eine Notiz umwandeln“ zurück. Der Stapel zeigt mehrere Blätter.
  - Ziehen vom Stapel oder „Notiz abziehen“ legt eine leere Notiz in seiner Farbe, Größe und Schrift an; der Knopf öffnet sie gleich zum Schreiben. Der Stapel bleibt. Erst ausgewählt lässt er sich selbst verschieben.
  - Gäste mit Beitragsrecht dürfen das mit ihren bestehenden Grenzen (Zahl, Größe, nur eigene Notizen). Den Stapel selbst ändern sie nicht. Die Vorgaben sind eine Hilfe, keine Sperre: Eine abgezogene Notiz ist eine gewöhnliche Notiz.
  - Über Stapel lässt sich nicht abstimmen.

### REQ-MOD-024 Musik zum Timer
- **Seit:** 4.39.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Leise Musik begleitet stille Arbeitsphasen.
- **Akzeptanzkriterien:**
  - Beim Start des Timers wählbar, von Haus aus aus. Sie spielt nur, solange er läuft.
  - Der Browser erzeugt sie selbst (Web Audio); es werden keine Dateien und keine fremden Dienste geladen.
  - Jede Person schaltet sie am Timer für sich stumm; der Browser merkt sich das. Erlaubt der Browser Ton erst nach einer Eingabe, beginnt sie danach.

### REQ-MOD-025 Inkognito-Modus
- **Seit:** 4.39.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Alle arbeiten offen am selben Board, aber niemand sieht, wer da ist und von wem etwas stammt.
- **Akzeptanzkriterien:**
  - Einschalten darf, wer bearbeiten darf (bei vorbehaltenen Werkzeugen nur Moderierende), beenden nur, wer eingeschaltet hat, der Besitzer oder die Moderation. Wahlweise gilt er genau für die Dauer einer Abstimmung; ohne eigene Frist endet diese dann nach 60 Minuten. Der Dialog und die Leiste sagen allen, was verborgen ist und was nicht.
  - Beim Einschalten wird eine Höchstdauer gewählt (30 Minuten bis 8 Stunden, sonst 60 Minuten), damit er nicht bestehen bleibt, wenn alle Berechtigten gegangen sind. Der Server hält beide Grenzen ein. Verlängern um 30 Minuten darf jede Person, die bearbeiten darf; wer es war, erfährt niemand. Mehr als 8 Stunden im Voraus geht nicht, die Person erfährt es. Eine Minute vor dem Ende erscheint ein Hinweis.
  - Durchgesetzt wird er auf dem Server: Mauszeiger, Auswahl, Textcursor, „schreibt gerade“, Kommen und Gehen, Hände und die Liste der Anwesenden verlassen ihn nicht, auch nicht an Besitzer, in SSE, Long-Polling und für später Kommende. Kennungen von Verbindungen und Eingabeschritten gehen nicht an andere. Alle Elemente verlassen den Server und den JSON-Export in einheitlicher Form und Feldreihenfolge, gleich ob sie von Bearbeitenden, Gästen, der API, aus einem Import oder einer älteren Browserfassung stammen. Ein Test vergleicht, was andere während des Modus und kurz danach erfahren, wenn eine Person, eine andere oder beide abwechselnd dasselbe tun, dazu Gäste, API und zweite Tabs: Es muss gleich sein. Vergeben wird die Kennung einer Verbindung vom Server je Person; eine fremde lässt sich nicht erfragen oder besetzen.
  - Lesewege sind ebenso gesperrt, bis sie erlaubt sind. Personenliste, Zahl der Gäste je Gastlink und Zahl der Anwesenden in der Übersicht fehlen so lange, auch für Besitzer und auch, wenn das Board gerade nicht geladen ist.
  - Ob eine Aktion gelingt, hängt nicht davon ab, ob eine bestimmte Person da ist. Eine laufende Moderation beenden darum nur Berechtigte, auch wenn keine moderierende Person da ist.
  - Neue Elemente sind dauerhaft anonym, auch nach dem Ende, in Exporten, Versionen, API und nach Löschen und Zurückholen. Änderungen und Löschungen stehen in Aktivität, Benachrichtigungen, E-Mails und Webhooks als „Anonym“ ohne Kennung. Das gilt auch für Änderungen über die API.
  - Alles, was ohne Namen nicht geht, ist gesperrt: Kommentare, Chat, Reaktionen, Schätzrunde, Umfragen, Besprechung, Retro, Präsentation, Gruppenarbeit, privater Modus, Dateien, eigene Versionen, Prüfungen, Hand heben. Umgekehrt lässt er sich nicht einschalten, solange davon etwas läuft. Neue Routen sind gesperrt, bis sie ausdrücklich erlaubt sind.
  - Entstand eine Änderung im Modus und kommt erst nach seinem Ende an, bleibt sie anonym. Das gilt nur für Verbindungen, die beim Ende bestanden oder höchstens 60 Sekunden vorher abrissen, höchstens 60 Sekunden lang und nur bis zu ihrer ersten gewöhnlichen Änderung. An Elementen mit Namen gehen so nur Verschieben, Weiterschreiben, mäßiges Ändern der Größe, Drehen und Umhängen von Verbindern, gemessen am Stand vor dem ersten Nachzug. Löschen, Leeren, Umwandeln, stärkeres Verändern und Einstellungen gehen nicht. Was der Server an Elementen nicht übernimmt, und alles Spätere, hält der Browser zurück und fragt, ob es mit Namen gespeichert oder verworfen werden soll. Beim Verlassen der Seite warnt er davor; Kommentare bleiben auch beim Verwerfen erhalten.
  - Nach dem Ende zeigt der Browser Mauszeiger, Auswahl und Textcursor erst wieder, wenn die Person den Hinweis sehen konnte (3 Sekunden, bei Ende durch Zeitablauf 8) und danach klickt, tippt oder zeichnet. Unabhängig davon verteilt der Server 3 Sekunden lang keine solchen Signale.
  - Mit dem Ende bekommen alle Verbindungen neue Kennungen, und die Anwesenden stehen nach Namen sortiert: Weder ein Wechsel noch die Reihenfolge zeigt, wer inzwischen neu geladen hat.
  - Endet der Modus, während jemand schreibt, wird der Text fertiggestellt, und ein Hinweis erscheint. Weiter Getipptes löst keine Kürzel aus und löscht nichts, auch nicht mit Rücktaste, Entf oder Enter.
  - Fenster von vor dem Update kennzeichnen im Modus Entstandenes nicht. In den ersten 15 Sekunden nach dem Ende bleiben ihre Änderungen darum namenlos, und ihre Signale werden so lange zurückgehalten. Im Modus weist der Server sie auf das Neuladen hin; ihre Kommentare lehnt er ab. Präsentieren können sie weiter, aber keine Präsentation übernehmen.
  - Vor dem Modus Begonnenes geht nicht verloren: Ein halber Kommentar bleibt stehen, ein schon abgeschickter und eine laufende Rundgang-Aufnahme werden nach dem Ende gespeichert.
  - **Nicht verborgen** und so benannt: Namen an allem von vorher; wer den Modus, eine Abstimmung oder die Moderation gestartet hat; wer das Board freigibt oder um Zugriff bittet; bei Abstimmungen die Zahl der Anwesenden; Teilnehmende einer schon laufenden Konferenz; nach dem Ende, wer dann noch da ist oder das Board inzwischen erstmals geöffnet hat; Rückschlüsse aus Inhalt, Schreibweise und Zeitpunkt, auch aus der Sprache voreingestellter Texte und Angaben in Bildern; manchmal der Weg, auf dem etwas entstand (Notizen von Gästen liegen auf keiner Ebene, über die API oder aus einer Datei Eingefügtes kann an Größe, Farbe oder Lage zu erkennen sein). Die Administration des Servers kann aus Protokollen, Datenbank und Netzwerkdaten unter Umständen zuordnen; der Modus ist keine Anonymität gegenüber dem Betrieb. Das Sicherheitsprotokoll hält Verwaltung wie Einladungen weiter mit Namen fest.
  - Kommentare sind bewusst gesperrt statt anonym: Antworten, Erwähnungen, Zuständige und Benachrichtigungen brauchen die Person.
  - Geändert in 4.56.5: Cursor-Chat und Reaktionen nennen den Grund, statt eine Eingabe anzunehmen, die niemand sieht.

### REQ-MOD-026 Zustimmungsskala
- **Seit:** 4.45.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Eine Aussage auf dem Board, zu der alle auf einer Skala Stellung nehmen.
- **Akzeptanzkriterien:**
  - Eine Skala beginnt bei 0 oder 1 und endet bei 3 bis 10. Frage und Beschriftungen der Enden sind frei. Einfügen lässt sie sich im Menü der Moderation und beim Sticker-Werkzeug.
  - Abstimmen dürfen wie bei Schnellumfragen alle, die das Element sehen, auch wer nur ansehen darf: eine Stimme je Person, bis zum Ergebnis änderbar. Ohne Maus geht es mit Enter und einem Dialog. Im Inkognito-Modus ist die Skala gesperrt.
  - Bis zum Ergebnis sendet der Server allen nur die Zahl der Stimmen und jeder Person die eigene. „Ergebnis zeigen“ verwirft die Einzelstimmen. Gesendet und gespeichert wird danach nur die Verteilung.
  - Die Zahl geht gesammelt und um 4 bis 8 Sekunden verzögert hinaus, auch beim Neuladen. Ändert sie sich nicht, erfahren andere nichts. Speicherstand und Zeitpunkt der letzten Änderung verraten Stimmen nicht.
  - Über einer offenen Skala und kurz danach zeigt der Browser anderen weder den eigenen Mauszeiger noch, dass die Skala ausgewählt ist. Der Laserpointer bleibt sichtbar, denn mit ihm zeigt man absichtlich.
  - Ein Ergebnis gibt es erst ab 3 Stimmen, der Server lehnt es vorher mit einer Meldung ab, ohne Stimmen mit derselben. Es zählt die Zahl, die schon alle sehen.
  - Kamen seither Stimmen dazu oder änderten sich welche, gibt es das Ergebnis erst nach der nächsten Freigabe der Zahl. Ein Hinweis nennt die Wartezeit. Gehen dauernd Stimmen ein, zählt beim erneuten Versuch ab 10 Sekunden später der zuletzt freigegebene Stand. Noch jüngere Stimmen und Rücknahmen fehlen dann im Ergebnis.
  - **Nicht verborgen:** Stimmen alle gleich, ist klar, wie jede Person gestimmt hat. Wer andere Stimmen kennt, kann bei wenigen Teilnehmenden die übrigen errechnen. Der Dialog sagt beides.
  - **Nicht verborgen:** Bis zum Ergebnis stehen die Einzelstimmen mit der Kennung der Person in der Datenbank. Wer den Server betreibt, kann sie lesen. Eine Verschleierung brächte wenig, solange der Server kein Geheimnis außerhalb der Datenbank hat.
  - „Deine Stimme“ meldet der Browser erst, wenn der Server sie angenommen hat. Sonst nennt eine Meldung den Grund.
  - „Ergebnis zeigen“ und „Skala neu beginnen“ dürfen nur Moderierende bzw. ohne laufende Moderation Bearbeitende. Der Server prüft das und, ob die Person das Element sehen darf.
  - Eine andere Frage, andere Beschriftungen oder Stufen verwerfen Stimmen und Ergebnis, der Dialog sagt das vorher. „Suchen und Ersetzen“ lässt Skalen mit Stimmen darum aus. Rückgängig bringt die Stimmen zurück, auch nach dem Löschen, solange der Server läuft. Bei einer Skala in einem verborgenen Bereich entfallen sie dabei endgültig.
  - Stimmen gelangen in keine Kopie, Vorlage, Version, Einbettung und API. Exporte dieser Ansicht zeigen Skala und geschlossenes Ergebnis.
  - Höchstens 50 Skalen mit Stimmen je Board und 2000 Stimmen je Skala.
