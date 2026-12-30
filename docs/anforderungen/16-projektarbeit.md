# 16 – Projektarbeit: Aufgaben und Versionen

### REQ-PROJ-001 Aufgaben-Panel im Board
- **Seit:** 3.2.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Alle Karten eines Boards als Aufgabenliste – unabhängig davon, wo sie auf der Leinwand liegen.
- **Akzeptanzkriterien:**
  - Filter „Offen“, „Mir zugewiesen“, „Überfällig“, „Alle“; Gruppierung nach Status mit Anzahl und Summe der Story Points; sortiert nach Fälligkeit.
  - Als erledigt gelten die Status Fertig, Erledigt, Done, Geschlossen, Closed, Abgeschlossen, Resolved und Gelöst (Groß-/Kleinschreibung egal).
  - Je Aufgabe: Farbe, Schlüssel, Titel, Priorität, Fälligkeit (überfällig rot), Story Points, Labels, Zuständigkeit. Ein Klick wählt die Karte aus und zeigt sie.
  - Die Liste aktualisiert sich bei Änderungen anderer; verdeckte private Karten anderer erscheinen nicht.
  - Geändert in 4.56.1: Story Points mit Komma („0,5“) zählen in der Summe mit. Als Aufgabe markierte Kommentare aktualisieren die Liste ebenfalls sofort. Die Fälligkeit erledigter Karten ist auch auf dem Board nicht rot.

### REQ-PROJ-002 Meine Aufgaben über alle Boards
- **Seit:** 3.2.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Die Board-Übersicht zeigt alle Karten aus zugänglichen Boards, deren Zuständigkeit dem eigenen Anzeigenamen oder Benutzernamen entspricht (Groß-/Kleinschreibung egal) – offene zuerst nach Fälligkeit, erledigte optional.
  - Zugänglich sind eigene Boards, Boards mit Mitgliedschaft und besuchte Boards mit Link-Freigabe – dieselbe Regel wie in der Board-Übersicht ([REQ-BOARD-001](08-boards-teilen.md)). Private Elemente anderer Personen erscheinen nie.
  - Geändert in 3.8.0: „Meine Aufgaben“ ist eine eigene Ansicht der Startseite mit Filtern „Offen“, „Überfällig“, „Erledigt“, „Alle“; die Navigation zeigt die Zahl offener (bzw. rot die überfälligen) Aufgaben, die Startansicht einen Hinweis auf überfällige und in den nächsten sieben Tagen fällige Aufgaben.
  - Geändert in 3.7.0: Auch Boards eigener Teams zählen als zugänglich; zugewiesene Kommentare erscheinen ebenfalls ([REQ-PROJ-004](#req-proj-004-kommentar-als-aufgabe)).
  - Ein Klick öffnet das Board und springt zur Karte (Direktlink `/board/<id>#el=<elementId>`; gilt für jedes Element). Gibt es das Element nicht mehr, erscheint ein Hinweis.
  - Geändert in 4.16.0: Der Bereich „Zu prüfen“ zeigt offene Prüfungen, die auf die Person warten, mit Direktsprung ins Panel ([REQ-COLLAB-018](04-zusammenarbeit.md)). Es erscheint nur, was sie sehen und entscheiden darf: keine privaten Elemente, keine verborgenen Bereiche, keine Boards im Papierkorb, keine Boards, auf denen sie nur ansehen darf. Nach einer Ablehnung wartet die Runde nicht mehr auf die übrigen Prüfenden.
  - Geändert in 4.22.0: Aufgaben und Prüfungen archivierter Boards erscheinen nicht, auch nicht im Hinweis auf fällige Aufgaben ([REQ-BOARD-016](08-boards-teilen.md)).
  - Geändert in 4.46.0: Was die Person auf dem Board nicht sieht, fehlt auch in der Liste, unabhängig davon, ob das Board gerade geöffnet ist. Das gilt auch für Elemente, die nur über andere an einem verborgenen Bereich hängen.
  - Geändert in 4.56.1: Gezeigt werden höchstens 500 offene Aufgaben, die mit der nächsten Fälligkeit zuerst, und getrennt davon höchstens 500 erledigte. Ist eine Liste gekürzt, steht das dabei, auch unter „Überfällig“ und an den Zahlen der Startseite. Verborgenes verdrängt nichts Sichtbares: Der Server liest weiter, bis genug da ist, höchstens rund 10.000 Aufgaben je Liste.

### REQ-PROJ-003 Versionsverlauf
- **Seit:** 3.2.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Frühere Stände eines Boards sichern, ansehen und wiederherstellen.
- **Akzeptanzkriterien:**
  - Bearbeitende (nicht Betrachter) sehen im Versions-Panel alle Versionen mit Name, Art, Zeitpunkt, Person und Elementanzahl.
  - „Aktuellen Stand sichern“ legt eine benannte Version an. Während das Board bearbeitet wird, entsteht höchstens alle 30 Minuten automatisch eine Version.
  - Je Board bleiben die letzten 20 automatischen, 30 gesicherten und 5 Wiederherstellungs-Versionen erhalten; Boards über 20 MB werden nicht versioniert.
  - „Wiederherstellen“ (mit Rückfrage) sichert zuerst den aktuellen Stand als Version, setzt dann das Board für alle zurück; alle Verbundenen laden neu. Gelingt die Sicherung nicht (z. B. Board zu groß), wird nicht wiederhergestellt. Während des Wiederherstellens werden keine Änderungen angenommen; laufende Abstimmungen und Schätzrunden werden beendet. Der Vorgang steht im Sicherheitsprotokoll.
  - Enthält die Version noch nicht aufgedeckte private Elemente, bleiben diese privat und der private Modus wird wieder aktiviert, damit sie nur gemeinsam aufgedeckt werden.
  - „Als Kopie öffnen“ legt aus einer Version ein neues Board der aufrufenden Person an, ohne private Elemente anderer.
  - Versionen gehören zum Board und werden mit ihm gelöscht. Die Rechte prüft der Server; eine Version lässt sich nur über ihr eigenes Board abrufen.
  - Geändert in 4.22.0: „Als Kopie öffnen“ richtet sich nach der Einschränkung aus [REQ-BOARD-019](08-boards-teilen.md).
  - Geändert in 4.28.1: Eine Version mit privaten Beiträgen anderer stellt nur der Besitzer wieder her.
  - Geändert in 4.55.2: Lässt sich der aktuelle Stand nicht speichern, lehnt der Server Sichern und Wiederherstellen mit 503 ab. Während des Wiederherstellens weist er Änderungen auf jedem Weg mit 409 ab, der Browser sendet sie danach erneut.
  - Geändert in 4.55.2: „Als Kopie öffnen“ legt das Board vollständig an oder gar nicht.
  - Geändert in 4.55.3: Für „Als Kopie öffnen“ und das Sichern großer Boards gelten dieselben Wartezeiten wie beim Duplizieren ([REQ-BOARD-001](08-boards-teilen.md)).

### REQ-PROJ-004 Kommentar als Aufgabe
- **Seit:** 3.7.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Einen Kommentar einer Person zuweisen, optional mit Fälligkeit – für Feedback, das jemand erledigen soll.
- **Akzeptanzkriterien:**
  - Im Kommentar: „Als Aufgabe zuweisen“ mit Auswahl einer Person mit Bezug zum Board und optionalem Fälligkeitsdatum; ändern und entfernen möglich. Zuweisen dürfen alle ab der Rolle „Kommentieren“.
  - Zuständig sein kann nur, wer mindestens kommentieren darf (sonst Fehlermeldung); der Server prüft das.
  - Die zuständige Person wird benachrichtigt ([REQ-COLLAB-010](04-zusammenarbeit.md)).
  - Erledigt ist die Aufgabe, wenn der Kommentar erledigt ist.
  - Zugewiesene Kommentare tragen am Kommentar-Symbol einen orangefarbenen Punkt, erscheinen im Aufgaben-Panel des Boards und unter „Meine Aufgaben“ auf der Startseite (mit Board, Fälligkeit und Person, die zugewiesen hat). Ein Klick öffnet den Kommentar.
  - Geändert in 4.55.5: Eine Fälligkeit an einem Tag, den es nicht gibt, gilt als keine Fälligkeit.

### REQ-PROJ-005 Maßnahmen und Retro-Serien
- **Seit:** 4.1.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Aus einer Notiz, einem Text oder einer Themengruppe wird per „Als Maßnahme festhalten“ eine Karte (grün, Schlagwort „Maßnahme“) mit Titel, verantwortlicher Person (Auswahl aus dem Board oder freier Name) und Fälligkeit.
  - Karten speichern die verantwortliche Person auch als ID; „Meine Aufgaben“ zeigt sie dann genau dieser Person (sonst wie bisher per Name). Der Karten-Dialog bietet dieselbe Auswahl.
  - Panel „Maßnahmen“: alle Maßnahmen des Boards mit Abhaken, Bearbeiten und Sprung zur Karte.
  - „Nächste Retro anlegen“ erzeugt ein neues Board mit der Struktur dieses Boards (ohne Beiträge, Karten, Kommentare, Dateien, Themengruppen) und verknüpft es als Serie. Besitzer übernehmen dabei Team, Freigabe und Mitglieder.
  - Im Rückblick zeigt das Panel die Maßnahmen der vorherigen Retro: abhaken (mit Bearbeitungsrecht dort) oder als offene Maßnahme übernehmen.
  - Geändert in 4.22.0: „Nächste Retro anlegen“ richtet sich nach der Einschränkung aus [REQ-BOARD-019](08-boards-teilen.md).
  - Geändert in 4.55.1: Den Verweis auf die vorherige Retro erfährt nur, wer Zugriff auf sie hat.
  - Geändert in 4.55.5: Beim Bearbeiten einer Maßnahme bleibt die Zuständigkeit, solange niemand sie ändert, auch wenn die Person das Board verlassen hat oder die Personenliste fehlt. Lassen sich frühere Maßnahmen nicht laden, steht das im Panel, mit „Erneut versuchen“.
  - Geändert in 4.56.6: Die nächste Retro übernimmt auch keine Umfrage- und Abstimmungsergebnisse, Sticker, Code-Blöcke und verdeckt gesammelten Formen und Tabellen. Selbst gezeichnete Formen und eigene Tabellen bleiben als Struktur. Ergebnisse, die vor 4.56.6 aufs Board gelegt wurden, erkennt vibeboard nicht. Fehlt die Karte einer übernommenen Maßnahme wieder, lässt sie sich erneut übernehmen.
  - Geändert in 4.56.7: Beim Bearbeiten einer Maßnahme geht nur hinaus, was im Dialog geändert wurde.

### REQ-PROJ-006 Retro-Zusammenfassung
- **Seit:** 4.1.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Zusammenfassung aus Stimmung (Umfragen), Themen mit Stimmen und Beiträgen, Maßnahmen und den Maßnahmen der letzten Retro – als Markdown zum Kopieren, Herunterladen oder Drucken (PDF).
  - Moderierende verschicken sie per E-Mail an die Beteiligten des Boards (höchstens 5-mal je Stunde und Board) oder an den Team-Webhook (REQ-COLLAB-017).
  - Geändert in 4.22.0: Kopieren, Herunterladen, Drucken und Verschicken richtet sich nach der Einschränkung aus [REQ-BOARD-019](08-boards-teilen.md).
  - Geändert in 4.28.1: Verschicken dürfen nur der Besitzer und moderierende Mitglieder des Boards mit Bearbeiten-Recht, nicht wer nur über einen Link bearbeitet.
  - Geändert in 4.55.1: Wie viele Personen die E-Mail erhalten, erfährt nur der Besitzer. In den Kanal des Teams schicken sie nur der Besitzer und interne Teammitglieder.
  - Geändert in 4.55.4: Die E-Mail beachtet die Einstellungen der Person und der Administration zu E-Mail-Benachrichtigungen und geht nicht an Personen, die das Board nur über seinen Link besucht haben. Sie nennt, wer sie verschickt, und kennzeichnet den Text als von dieser Person. Der Knopf heißt darum „Per E-Mail an Mitglieder“. Texte sind bereinigt und werden nicht übersetzt. Über 500 Zeilen oder 100 000 Zeichen lehnt der Server mit einer Meldung ab, gekürzt wird nichts. Je Person höchstens zehnmal je Stunde. Der Besitzer erfährt, wie viele Personen höchstens angeschrieben wurden, nicht aber, dass jemand E-Mails abgeschaltet hat.
  - Geändert in 4.56.3: Die E-Mail erreicht alle Beteiligten, bisher höchstens 200.
  - Geändert in 4.56.6: Übernommene Maßnahmen stehen als „übernommen“ da, nicht als erledigt. Umfragen aus der Zeit vor dieser Retro fehlen. Ist eine Umfrage mit Stimmen noch nicht aufgelöst, sagt es der Dialog und bietet das Auflösen an. Liegt eine übernommene Karte in einem verborgenen Bereich, wird sie nicht erneut angeboten.

### REQ-PROJ-007 Kanban, Zeitleiste und Matrix
- **Seit:** 4.4.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Kanban und Zeitleiste zeigen dieselben Karten wie das Board. Änderungen wirken sofort am Element und erscheinen bei allen.
  - Kanban: Spalten nach Status, Verschieben per Ziehen oder Auswahlfeld, neue Spalten. Zeitleiste: Balken von Beginn bis Fälligkeit, Verschieben per Ziehen oder Datumsfeld.
  - Beide Ansichten sind ohne Maus bedienbar.
  - Geändert in 4.15.0: Die Spalten stehen in der Reihenfolge des Boards, Status ohne Spalte dahinter. „Neue Spalte“ legt auf Boards mit Spalten eine echte Spalte rechts neben der letzten an (rückgängig machbar, der Frame wächst mit). Boards ohne Spalten kennen nur Status: Dort ist die neue Spalte als vorläufig gekennzeichnet und bleibt nur mit einer Karte erhalten.
  - Geändert in 4.16.0: Jede Kanban-Spalte hat ein „+“ mit Titelfeld. Enter legt die Karte in der Spalte an und das Feld bleibt für die nächste. Der Spaltenkopf zeigt die Summe der Story Points, soweit sie Zahlen sind. Gäste der Stufe „Beiträge“ sehen das „+“ nicht.
  - Geändert in 4.16.0: Esc im Titelfeld schließt nur das Feld, nicht die Ansicht.
  - Geändert in 4.33.0: Die Spalten lassen sich wahlweise nach einem Auswahlfeld des Boards bilden (REQ-PROJ-011).
  - Geändert in 4.43.0: Alle Ansichten ordnen und filtern nach Status, Zuständigen, Priorität und Kartenfeldern (REQ-PROJ-012), dazu kommt die Matrix (REQ-PROJ-013). Die Linie für heute folgt der Ortszeit statt UTC. Während jemand zieht, wartet die Ansicht mit Änderungen anderer.
  - Geändert in 4.56.8: Ein ungültiges Datum in der Zeitleiste wird mit einer Meldung abgelehnt, das bisherige bleibt stehen.

### REQ-PROJ-008 Abgleich mit Jira und Azure DevOps
- **Seit:** 4.4.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Ein Board wird mit einer Abfrage (JQL oder WIQL) verbunden; der Abgleich läuft alle fünf Minuten und auf Knopfdruck.
  - Treffer werden zu Karten. Titel, Beschreibung, Status, Fälligkeit, Priorität und Schlagwörter gehen in beide Richtungen, zuständige Personen nur vom Ticket zur Karte.
  - Ändern sich Karte und Ticket gleichzeitig, gewinnt das Ticket; der Abgleich meldet die Anzahl. Statuswechsel laufen in Jira über erlaubte Übergänge, nicht erreichbare Status werden gemeldet.
  - Karten lassen sich als Ticket anlegen. Kopien sind nicht verbunden. Solange ein Ticket zur Abfrage passt, kehrt eine gelöschte Karte zurück.
  - Geändert in 4.28.1: Verbinden sowie Abfrage und Projekt ändern darf nur die Administration, mit Bearbeiten-Recht auf dem Board. Alle anderen mit Bearbeiten-Recht gleichen ab, legen Tickets im hinterlegten Projekt an und lösen die Verbindung. Abfrage, Projekt und weitere Verbindungen erfahren sie nicht. Verknüpfungen, die nicht von der Administration stammen, ruhen nach dem Update bis zur Freigabe.
  - Geändert in 4.55.1: Mit welchem Ticket eine Karte verbunden ist, bestimmt nur der Server. Gibt es zu einem Ticket mehrere Karten, wird es nicht abgeglichen, und die Tracker-Ansicht nennt das Ticket. Wird eine Karte in eine andere Art umgewandelt und zurück, bleibt sie verbunden, auch nach einem Neustart. Eine Karte, die in einem verborgenen Bereich gelöscht wurde, legt der Abgleich nicht neu an.
  - Geändert in 4.55.2:
    - Verglichen wird je Feld und zu dritt: Karte, Ticket und der zuletzt gemeinsame Stand. Hat sich nur eine Seite geändert, folgt die andere; nur wenn beide dasselbe Feld geändert haben, gewinnt das Ticket. Die Änderungszeit und der eigene Abgleich gelten nicht als Änderung, auch nicht, wenn der Dienst einen Text beim Speichern umformt.
    - Gesendet werden nur geänderte Felder. Lehnt der Dienst eines davon ab, kommen die übrigen trotzdem an, und der Abgleich nennt das abgelehnte. Es bleibt auf der Karte und wird beim nächsten Abgleich erneut gesendet. Beim Status, in Azure DevOps auch bei der Fälligkeit, übernimmt die Karte stattdessen den Wert des Tickets.
    - Titel, Status und Priorität, in Azure DevOps auch die Fälligkeit, lassen sich von der Karte aus nicht leeren: Der Wert des Tickets kehrt zurück, und der Abgleich sagt es.
    - Bei einem aus einer Karte angelegten Ticket gehen Status, Fälligkeit, Priorität und Schlagwörter mit dem nächsten Abgleich hinaus.
    - Bei Verbindungen von vor 4.55.2 gilt, was sich keiner Seite zuordnen lässt, als beidseitig geändert: Das Ticket gewinnt, und der Abgleich zählt es.
    - Ist die Karte gesperrt, etwa während einer Prüfung, bleibt sie unverändert. Der erste Abgleich danach übernimmt das Ticket oder meldet einen Konflikt.
    - Zeigt die Suche des Dienstes einen älteren Stand als den schon bekannten, liest der Abgleich das Ticket einzeln.
    - Konflikte des automatischen Abgleichs zählt die Verbindung. Ihr Fenster zeigt die Zahl ohne Inhalte, bis jemand von Hand abgleicht.
    - Formt der Dienst einen Text um, lässt sich das Ticket danach nicht lesen und schreibt jemand auf der Karte weiter, gilt das als Konflikt.
    - Der gemeinsame Stand liegt an der Karte nur als Marken, aus denen sich kein Inhalt ablesen lässt.
    - Grenze: Ändert jemand in Jira dasselbe Feld genau zwischen dem Lesen und dem Schreiben des Abgleichs, überschreibt die Karte es ohne Meldung. Azure DevOps lehnt das Schreiben in diesem Fall ab.
  - Geändert in 4.55.3: Antworten des Dienstes über 16 MB werden abgelehnt, die Meldung nennt den Grund. Die regelmäßigen Abgleiche überschneiden sich nicht.
  - Geändert in 4.55.5: Hinweise des Abgleichs erscheinen in der Sprache der Person, die sie liest, und sind nur zwischen zwei Hinweisen gekürzt. Nennt der Dienst zu einem neuen Ticket keine Kennung, bleibt die Karte unverbunden, und eine Meldung rät, dort nachzusehen.
  - Geändert in 4.56.8: „Jetzt abgleichen“ nennt sofort, was nicht übernommen wurde.

### REQ-PROJ-009 Abhängigkeiten zwischen Karten
- **Seit:** 4.16.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Eine Karte nennt, welche Karten ihr im Weg stehen.
- **Akzeptanzkriterien:**
  - „Blockiert durch“ im Kartendialog bietet die sichtbaren Karten des Boards an, weder die Karte selbst noch Karten, die einen Kreis schlössen, auch über mehrere Stufen.
  - Geändert in 4.16.0: Beim Rückgängigmachen bleibt der Bezug einer gelöschten Karte erhalten, auch wenn sie vor ihrem Blockierer ankommt. Der Server merkt sich das bis zum Neustart.
  - Kanban nennt die blockierenden Karten, offene hervorgehoben. Die Zeitleiste zeichnet Pfeile vom Ende der blockierenden zum Beginn der blockierten Karte, rot bei zu frühem Beginn, und nennt die Abhängigkeit auch ohne Pfeil in der Zeile.
  - Der Server prüft das Feld: nur Kennungen sichtbarer Karten, kein Bezug auf sich selbst, keine Kreise, höchstens 50 Einträge. Wer gleichzeitig die Gegenrichtung einträgt, bekommt den geprüften Stand zurück.
  - Gelöschte Karten verschwinden aus Liste und Anzeige. Kommen sie per Rückgängig zurück, gilt der Bezug wieder.
  - Kopien mit Blockierer hängen an dessen Kopie. Im JSON-Backup bleibt das Feld erhalten, beim Import werden die Kennungen umgesetzt.

### REQ-PROJ-010 Mehrere Zuständige je Karte
- **Seit:** 4.28.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Aufgaben, die mehrere Personen gemeinsam erledigen, gehören allen Beteiligten.
- **Akzeptanzkriterien:**
  - Der Kartendialog nimmt bis zu drei Zuständige auf, aus der Liste der Personen des Boards oder als frei eingetragenen Namen. Jede lässt sich einzeln entfernen; dieselbe Person steht nur einmal da.
  - Die Karte erscheint bei allen unter „Meine Aufgaben“ (REQ-PROJ-002) und „Mir zugewiesen“ (REQ-PROJ-001). Es gilt je Person dieselbe Regel: gewählte Personen nach Konto, eingetragene nach Namen.
  - Karte, Aufgaben-Panel und Kartenansichten zeigen je Person einen Kreis mit Initialen. Suche und CSV-Export kennen alle Namen; mehrere trennt dort ein Semikolon, das der Karten-Import versteht.
  - Speichert jemand den Dialog, während eine andere Person ihn noch offen hat, bleibt beim späteren Speichern erhalten, wen die erste hinzugefügt hat, bis zur Grenze von drei. Speichern beide im selben Augenblick, gilt die Angabe, die zuletzt ankommt.
  - Vorhandene Karten, Ticket-Abgleich und das API-Feld `assignee` betreffen weiter die erste Person. Weitere Namen stehen im API-Feld `coAssignees`.
  - Geändert in 4.56.8: Die Reihenfolge der Zuständigen lässt sich ändern, die erste Person zählt als Hauptzuständige. Ein getippter Name, den genau ein Konto des Boards trägt, meint dieses Konto; steht er schon ohne Konto auf der Karte, wird er damit verknüpft.

### REQ-PROJ-011 Eigene Kartenfelder
- **Seit:** 4.33.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Teams halten an Karten fest, was für ihre Arbeit zählt, ohne es in die Beschreibung zu schreiben.
- **Akzeptanzkriterien:**
  - „Kartenfelder …“ im Boardmenü legt Felder an (Text, Zahl, Datum, Auswahl), benennt, ordnet und löscht sie und blendet sie auf der Karte ein und aus. Das darf, wer das Board bearbeiten darf, nicht aber während einer Bearbeitungssperre der Moderation.
  - Höchstens 20 Felder je Board, 50 Auswahlwerte je Feld, 60 Zeichen je Name und Auswahlwert, 500 Zeichen je Wert. Die Art eines Feldes steht nach dem Anlegen fest.
  - Werte stehen im Kartendialog. Der Server nimmt nur Werte an, die zum Feld passen. Gleichzeitige Änderungen verschiedener Felder einer Karte bleiben beide erhalten.
  - Auf der Karte stehen die eingeblendeten, ausgefüllten Felder, so viele wie hineinpassen; sie gehen der Beschreibung vor. Exporte als Bild zeigen dasselbe.
  - Kanban ordnet die Spalten wahlweise nach einem Auswahlfeld statt nach dem Status. Die Wahl gilt für die eigene Ansicht. Verschieben setzt den Wert, die Karte bleibt auf dem Board an ihrem Platz.
  - Beide Suchen finden die Werte. Der CSV-Export hat je Feld eine Spalte, der CSV-Import füllt Felder gleichen Namens. Datumsangaben und Zahlen stehen in der CSV-Datei als `JJJJ-MM-TT` und mit Dezimalpunkt.
  - Werte folgen dem Schutz der Karte: Auf privaten und in verborgenen Karten erfährt sie niemand Unbefugtes. Die Namen der Felder und ihre Auswahlwerte sieht, wer das Board öffnen darf.
  - Zwei Personen können gleichzeitig verschiedene Eigenschaften desselben Feldes ändern, beide Änderungen bleiben.
  - Ein Wert von falschem Typ ändert nichts, der bisherige bleibt.
  - Ein Feld zu löschen nimmt seine Werte von allen Karten, auch von gesperrten, verborgenen und privaten. Ausgenommen sind Karten in einer gesperrten Prüfung: Trägt eine davon den Wert, bleibt das Feld bis zur Entscheidung (REQ-COLLAB-018). Gibt es auf dem Board gesperrte Karten, verborgene Bereiche oder private Beiträge oder läuft eine Moderation, dürfen das darum nur der Besitzer und die Moderierenden. Das hängt nicht davon ab, ob dort Werte stehen, denn die Ablehnung verriete sie sonst. Der Verlauf nennt Person und Feld, keine Werte.
  - Eine wiederhergestellte Version bringt keine Werte inzwischen gelöschter Felder zurück.
  - Wird ein Auswahlwert umbenannt oder entfernt, behalten Karten den bisherigen Wert, bis jemand sie ändert. Wird ein Feld gelöscht, verschwinden seine Werte von allen Karten; das lässt sich nicht rückgängig machen, der Dialog sagt das vorher.
  - Kopien des Boards, „Version als neues Board“, „Nächste Retro“ und JSON-Dateien nehmen die Felder mit. In andere Boards eingefügte Karten und eigene Vorlagen verlieren Werte, deren Feld es dort nicht gibt.
  - Geändert in 4.56.1: Zahlen werden wie in Tabellen gelesen: „1.000“ ist tausend, „1.234,50“ bleibt erhalten.
  - Geändert in 4.56.1: Der CSV-Import erkennt den eigenen Export und übernimmt Titel, Beschreibung und Beginn. Bei Daten wie „03/04/2026“ entscheidet die ganze Spalte über die Reihenfolge. Was mehrdeutig oder unpassend bleibt (auch Story Points über fünf Zeichen und unbekannte Prioritäten), fehlt, und Dialog und Meldung nennen Spalte und Anzahl.
  - Geändert in 4.56.8: Beim CSV-Import gehen die Namen eigener Felder den üblichen Spaltennamen vor. Mehrzeiliger Text in einem Feld bleibt unverändert, solange ihn niemand bearbeitet. Datumsfelder nehmen 1900 bis 2199.

### REQ-PROJ-012 Karten gruppieren und filtern
- **Seit:** 4.43.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Wer viele Karten hat, sieht sie nach dem geordnet, was gerade zählt: Person, Status, Priorität oder ein eigenes Feld.
- **Akzeptanzkriterien:**
  - Die Zeitleiste zeigt auf Wunsch Gruppen mit Überschrift, Anzahl und Summe der Story Points. Kanban bildet die Spalten nach jedem Merkmal und auf Wunsch Zeilen nach einem zweiten. Gruppen und Zeilen lassen sich einklappen.
  - Der Filter kennt Suchtext, „Nur offene“ und Werte jedes Merkmals. Mehrere Werte eines Merkmals gelten wahlweise, verschiedene Merkmale zusammen. Die Ansicht nennt, wie viele Karten sie zeigt.
  - Eine Karte mit mehreren Zuständigen steht bei der ersten Person; der Filter findet sie bei jeder. Ein eingetragener Name zählt zu einem Konto, wenn auf den Karten genau ein Konto so heißt.
  - Verschieben setzt den Wert, per Ziehen oder Auswahlfeld, und ist ein Schritt für Rückgängig. Bei Personen wechselt die erste, weitere bleiben; „Ohne Zuständige“ entfernt alle. Zu Auswahlwerten, die es im Feld nicht mehr gibt, lässt sich nichts verschieben.
  - Gesperrte Karten lassen sich in den Ansichten nicht verschieben. Sperren durch Ebene, Moderation und Prüfung setzt auch der Server durch. Die einfache Sperre einer Karte schützt vor Versehen: Sie gilt in der Oberfläche und der API, wer das Board bearbeiten darf, kann sie aufheben.
  - Gilt ein Wert beim Verschieben nicht mehr, etwa weil jemand den Auswahlwert eben entfernt hat, sagt das eine Meldung; der andere Wert ist gespeichert.
  - Gezählt, gruppiert und zum Filtern angeboten wird nur, was die Person ohnehin sieht. Verborgene und fremde private Karten hinterlassen weder Gruppen noch Zahlen.
  - Die Gruppierung merkt sich der Browser je Board. Filter gelten, bis die Ansicht geschlossen wird, und werden nicht gespeichert.
  - Entsteht eine Karte, die der Filter ausblendet, sagt das eine Meldung.
  - Tausende Karten: Der Aufwand fürs Einordnen wächst nur im selben Maß wie ihre Zahl (`npm run test:cards`). Gezeichnet wird zunächst ein Teil, „Weitere anzeigen“ holt den Rest. Zusammen sind es zunächst höchstens 500 Karten, auch im Raster. Ab 60 Gruppen (Raster: 40) sammelt „Weitere“ die übrigen; Gruppen mit Treffern eines Filters bleiben dabei sichtbar.
  - Beginn und Fälligkeit nimmt der Server nur als echten Tag von 1900 bis 2199 an, Oberfläche und API gleich. Ältere Werte bleiben, bis jemand sie ändert. Die Zeitleiste zeigt höchstens rund zehn Jahre und nennt Karten, die außerhalb liegen.

### REQ-PROJ-013 Matrix aus Karten
- **Seit:** 4.43.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Karten in Zeilen und Spalten nach zwei Merkmalen, zum Beispiel Team und Sprint.
- **Akzeptanzkriterien:**
  - Zeilen und Spalten sind frei wählbar und nie dasselbe Merkmal. Zeilen- und Spaltenköpfe nennen Anzahl und Summe der Story Points.
  - Leere Zeilen und Spalten lassen sich ausblenden.
  - Ziehen in eine andere Zelle ändert beide Werte in einem Schritt. Jede Karte hat dafür auch zwei Auswahlfelder. „+“ in einer Zelle legt eine Karte mit beiden Werten an.
  - Die Matrix ist eine Tabelle mit Zeilen- und Spaltenköpfen, die Bildschirmleser vorlesen.
  - Kanban mit Zeilen nutzt dasselbe Raster.

### REQ-PROJ-014 Wiedergabe der Versionen
- **Seit:** 4.45.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Die gespeicherten Versionen laufen als Zeitraffer ab, und einzelne Elemente lassen sich aus einem alten Stand zurückholen.
- **Akzeptanzkriterien:**
  - „Wiedergabe“ im Versionsverlauf (REQ-PROJ-003) zeigt die Versionen von der ältesten bis zum heutigen Stand, mit 1- bis 4-facher Geschwindigkeit, Regler und Einzelschritten. Dazu stehen Zeitpunkt, Name und die Zahl neuer, geänderter und entfernter Elemente.
  - Elemente eines alten Stands wählt man im Bild oder in einer Liste aus und kopiert sie als neue Elemente in das heutige Board. Frames nehmen ihren Inhalt mit.
  - Es entstehen keine zusätzlichen Aufzeichnungen. Versionen werden einzeln geladen, höchstens sechs bleiben im Speicher des Browsers. Bilder, die sich nicht geändert haben, sendet der Server nicht noch einmal.
  - Den Inhalt alter Stände liefert der Server nur Bearbeitenden und nur, wenn die Person das Board kopieren darf (REQ-BOARD-019). Im Inkognito-Modus ist er gesperrt.
  - Es fehlt alles, was die Person heute nicht sehen darf: Verborgenes und Privates anderer nach heutigem und nach damaligem Stand. Kommentare, Reaktionen, Stimmen und Namen von Verfassenden sind nie enthalten.
  - Linien fehlen, sobald ein Ende, ein Knick oder ein Stück davon in einem heute verborgenen Bereich liegt.
  - Welche Felder hinausgehen, steht in einer Positivliste. Unbekannte Felder alter Stände bleiben auf dem Server.

### REQ-PROJ-015 Hinweis bei Zuständigkeit
- **Seit:** 4.68.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Wer eine Aufgabe bekommt, erfährt davon, ohne das Board zu öffnen.
- **Akzeptanzkriterien:**
  - Auslöser: Jemand trägt eine Person auf einer Karte (auch einer neuen) oder in einer Personenspalte einer Tabelle ein. Austragen, Umbenennen, Umsortieren, Rückgängig nach dem Löschen, das Umstellen einer Spalte und Einträge für sich selbst melden nichts.
  - Gemeldet wird gesammelt, sobald die eintragende Person auf dem Board 15 Sekunden ruht, spätestens nach zwei Minuten: je empfangender Person eine Meldung mit dem ersten Titel und der Zahl der weiteren. Was bis dahin wieder ausgetragen ist, zählt nicht.
  - Die Meldung erscheint in der Glocke, nach den Regeln von [REQ-COLLAB-010](04-zusammenarbeit.md) per E-Mail und über den eigenen Webhook. Kommt eine Zuständigkeit binnen 24 Stunden nach dem Austragen oder Löschen zurück, meldet der Server sie nicht noch einmal, auch wenn die Aufgabe inzwischen bei jemand anderem lag. Tabellenzeilen unterscheidet er dabei an ihrem Inhalt; Zeilen, in denen außer Personen und Daten nichts steht, meldet er nach dem Zurückholen erneut.
  - Wird eine Spalte im selben Schritt zur Personenspalte und ausgefüllt, etwa bei Arbeit ohne Verbindung, meldet das nichts.
  - Abschaltbar im Profil und je Personenspalte im Dialog „Typ“.
  - Ein Name ohne ausgewählte Person zählt nur, wenn ihn genau eine Person des Boards trägt.
  - Nur wer das Board öffnen und das Element sehen darf, wird benachrichtigt. Private und verborgene Elemente, anonyme Beiträge, der Inkognito-Modus und Einträge von Gästen melden nichts. Wird das Element gelöscht oder verborgen, entfällt die Meldung.
  - Höchstens 200 Meldungen je eintragender Person und Stunde.
  - Geändert in 4.71.6: Wird eine neue Zeile benannt und die Person dort vor dem Senden wieder ausgetragen, kommt auch dann kein Hinweis, wenn sich zugleich in einer älteren Zeile der Person etwas anderes ändert.

### REQ-PROJ-016 Erinnerung vor Fälligkeit
- **Seit:** 4.68.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Zuständige werden rechtzeitig an offene Aufgaben erinnert.
- **Akzeptanzkriterien:**
  - Berücksichtigt werden Karten, zugewiesene Kommentare und Tabellenzeilen. In Tabellen zählen Datumsspalten, an denen die Erinnerung eingeschaltet ist, und die Personen derselben Zeile. Ob das Eintragen gemeldet wird (REQ-PROJ-015), spielt dafür keine Rolle.
  - Je Board zählen höchstens 5000 Elemente und rund 10.000 fällige Aufgaben; wie viel auf anderen Boards fällig ist, spielt keine Rolle. Die E-Mail nennt die 20 frühesten und die Zahl der übrigen. Endet der Server mitten im Lauf, versucht er es am selben Tag höchstens dreimal. Die E-Mail geht erst nach allen Boards hinaus: Wer bis zu einem Abbruch schon eine Meldung in der Glocke hat, bekommt dazu keine E-Mail mehr.
  - Im Profil steht, wie lange vorher: am selben Tag, einen, drei oder sieben Tage vorher oder nie. Vorgabe ist ein Tag.
  - Der Server erinnert einmal am Tag ab 7 Uhr seiner Ortszeit: je Board eine Meldung in der Glocke, über alle Boards höchstens eine E-Mail und ein Aufruf des eigenen Webhooks.
  - An dieselbe Aufgabe mit demselben Datum wird jede Person nur einmal erinnert, auch nach einem Neustart. Ein neues Datum zählt neu, bei Tabellen auch eine umbenannte Zeile, denn Zeilen haben keine eigene Kennung.
  - Erledigtes (Status der Karte, erledigter Kommentar, erledigter Wert in einer Auswahlspalte der Zeile), schon Überfälliges, archivierte und gelöschte Boards bleiben außen vor.
  - Es gelten Zugriff und Sichtbarkeit zum Zeitpunkt der Erinnerung wie bei REQ-PROJ-015.
  - Gespeichert wird je Erinnerung nur Person, Board, Element, Datum und bei Tabellen eine Prüfsumme der Zeile, höchstens bis 30 Tage nach der Fälligkeit.

### REQ-PROJ-017 Dateien an Karten
- **Seit:** 4.71.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Unterlagen zu einer Aufgabe hängen direkt an ihrer Karte und lassen sich dort öffnen.
- **Akzeptanzkriterien:**
  - Bearbeitende hängen Dateien im Kartendialog, im Fenster „Anhänge“ oder durch Ablegen auf der Karte an. Das wirkt sofort, unabhängig von „Speichern“. Neben eine Karte Gelegtes kommt wie bisher auf das Board, ebenso, was auf einer gesperrten Karte landet.
  - Erlaubt sind die Dateitypen aus [REQ-ELEM-017](02-elemente.md) und REQ-ELEM-049, dazu PNG, JPEG, GIF und WebP. SVG und animierte PNG lehnt der Server ab. Je Karte sind es höchstens 20 Dateien; Größe, Höchstzahl je Board, Kontingent und Virenscan gelten wie für andere Dateien.
  - Aus Bildern entfernt der Server Begleitdaten wie Aufnahmeort und Gerät, danach prüft er sie auf Schadsoftware. Bilder aus mehr als 100 000 Abschnitten lehnt er ab. JPEG-Fotos dreht der Browser vorher aufrecht und verkleinert sie auf höchstens 4096 Bildpunkte je Seite.
  - Eine Büroklammer auf der Karte nennt die Anzahl. Auf schmalen Karten weicht ihr zuerst das Datum, dann weichen die Personen. Ein Klick darauf oder das Kontextmenü (Rechtsklick, Umschalt+F10) öffnet die Liste mit Name, Größe und Zeitpunkt, auch für Betrachter und Gäste. Text, Bilder, PDF, Ton und Video zeigt der Browser direkt. Herunterladen lässt sich, was die Kopierregel des Boards erlaubt. Mit dem Finger öffnet ein Tipp die Liste, Ziehen verschiebt die Karte, langes Drücken zeigt das Menü. Alles geht auch mit der Tastatur.
  - Hängen mehrere Personen gleichzeitig Dateien an dieselbe Karte, bleibt jede erhalten. Rückgängig holt einen entfernten Anhang zurück.
  - Geändert in 4.71.6: Rückgängig holt ihn auch zurück, wenn die Karte zwischendurch in einem verborgenen Bereich lag und wieder zu sehen ist. War die Datei dort an etwas Verborgenem, bleibt es der Moderation vorbehalten.
  - Name, Typ, Größe und Zeitpunkt setzt der Server aus der gespeicherten Datei. Die Dateiliste nennt niemanden, wenn die Datei an einem anonymen Beitrag hängt oder nirgends mehr liegt, außer der eigenen Person. Anhängen lässt sich nur, was die Person sehen darf; Unerlaubtes entfällt einzeln, der Rest der Änderung gilt.
  - Eine Datei öffnet, wer eine Karte oder Kachel mit ihr sieht. Private Karten und verborgene Bereiche geben weder die Datei noch ihren Namen preis. Wird eine Datei verborgen oder verborgen gelöscht, endet auch der Zugriff, den jemand noch vom Entfernen oder aus einem alten Stand hatte. Im privaten Modus wird eine leere Karte durch einen Anhang privat. Einbettungen und Displays zeigen keine Anhänge, die öffentliche Schnittstelle nennt Name, Typ und Größe ohne Abrufadresse.
  - Duplikate, Versionskopien und Kopien über einen Vorlagenlink bekommen eigene Dateien. Vorlagen, JSON-Dateien und in andere Boards eingefügte Karten enthalten keine; beim Einfügen, beim Export und beim Umwandeln der Karte sagt vibeboard das.
  - Solange eine Karte, eine Version oder ein aufbewahrtes gelöschtes Element die Datei braucht, bleibt sie. Sonst entfernt der Server sie nach sieben Tagen. Löscht jemand die Datei selbst, bleibt die Karte ohne den Anhang stehen.
  - Anhängen und Entfernen gelten als Änderung der Karte: Sperren von Ebenen, Moderation und Prüfungen gelten, und eine Genehmigung verfällt.
