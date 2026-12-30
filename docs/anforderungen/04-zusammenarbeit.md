# 04 – Zusammenarbeit in Echtzeit

### REQ-COLLAB-001 Gleichzeitiges Bearbeiten
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Mehrere Personen bearbeiten ein Board gleichzeitig; Änderungen erscheinen bei allen ohne Neuladen.
- **Akzeptanzkriterien:**
  - Änderungen sind bei anderen Teilnehmenden im lokalen Netz in der Regel innerhalb einer Sekunde sichtbar.
  - Konflikte am selben Element werden nach „die letzte Änderung gewinnt“ aufgelöst.
  - Geändert in 4.6.0: Das gilt je Feld, die Reihenfolge legt der Server fest. Siehe [REQ-COLLAB-019](#req-collab-019-gleichzeitige-änderungen-am-selben-element).
  - Geändert in 3.7.0: Kommentare werden nicht mehr als ganzes Element überschrieben, sondern über eigene Operationen geändert ([REQ-ELEM-014](02-elemente.md)).
  - Geändert in 3.5.0: Bei Tabellen gilt das je Zelle. Änderungen an verschiedenen Zellen gehen nicht verloren, und eingefügte oder gelöschte Zeilen und Spalten verschieben die Zellen anderer Personen korrekt (REQ-ELEM-009).
  - Nur angemeldete Personen mit mindestens Leserecht erhalten den Echtzeitkanal; Änderungen erfordern Schreibrecht (Prüfung auf dem Server).
  - Geändert in 4.12.0: Lehnt der Server eine Kommentaränderung ab, kehrt der angezeigte Stand zum Server zurück.
  - Geändert in 4.55.3: Bei Kommentaren verteilt der Server nur neue und geänderte Beiträge, nicht mehr den ganzen Verlauf. Ein Verlauf umfasst höchstens 500 Beiträge und 300.000 Zeichen.

### REQ-COLLAB-002 Echtzeit ohne WebSockets, mit Rückfalloption
- **Seit:** 1.0.0 (Server-Sent Events), 3.0.0 (Long-Polling-Rückfall) · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Die Echtzeit-Übertragung darf keine WebSockets voraussetzen und muss auch in Netzen funktionieren, in denen Streams blockiert oder gepuffert werden.
- **Akzeptanzkriterien:**
  - Standard: Server-Sent Events für Server→Client, gebündelte HTTP-POSTs für Client→Server.
  - Erhält der Client innerhalb von 8 Sekunden keine Begrüßung oder scheitert der Stream zweimal ohne Verbindung, wechselt er automatisch auf Long-Polling (`/api/boards/:id/poll`, Antwort spätestens nach 25 s).
  - `?transport=poll` erzwingt Long-Polling (Test).
  - Geändert in 4.0.0:
    - Der Server schickt am Anfang des Streams 2 KB Füllzeichen und sofort eine kurze Startnachricht. Kommt diese nicht innerhalb von 4 Sekunden an, wechselt der Client auf Long-Polling; kommt sie an, wartet er ohne Zeitlimit auf die (bei großen Boards evtl. lange) Begrüßung.
    - Ein Wechsel wegen Zeitüberschreitung wird im Browser 7 Tage lang gemerkt (nicht bei kurzen Verbindungsfehlern); danach wird es erneut mit Server-Sent Events versucht. Kopf, Polster und Startnachricht schickt der Server noch vor dem Laden des Boards. `?transport=sse` erzwingt Server-Sent Events.
  - Polling-Teilnehmende, die eine Minute lang nicht abholen, werden entfernt.
  - Geändert in 4.15.0: Im Long-Polling gehen „reload“ und „deleted“ nicht mehr verloren, wenn der Kanal endet, während die Person gerade nicht abfragt: Die nächste Abfrage bekommt sie noch.
  - Geändert in 4.55.2: Jede Verbindung im Long-Polling hat eine eigene Kennung, die nur ihr Fenster erfährt. Verbindet es sich neu, endet eine noch laufende Abfrage der vorigen Verbindung, statt Nachrichten der neuen abzuholen. Fenster ohne Kennung (vor 4.55.2) funktionieren weiter.

### REQ-COLLAB-003 Wiederverbinden ohne Datenverlust
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Nach einem Verbindungsabbruch verbindet sich der Client automatisch neu und lädt den aktuellen Stand.
  - Noch nicht bestätigte eigene Änderungen (auch Timer, Abstimmung, Umbenennen) werden erneut gesendet und lokal beibehalten.
  - Beim Schließen des Tabs werden ausstehende Änderungen sofort gesendet.
  - Geändert in 4.0.0: Hängen beim Schließen noch Änderungen fest, weil keine Verbindung besteht oder der Server nicht speichern kann, fragt der Browser vor dem Verlassen der Seite nach.
  - Geändert in 4.10.1: Auch nach einer HTTP-Fehlerantwort, etwa 502 eines Proxys während eines Neustarts oder 401, verbindet sich der Browser selbst neu: mit wachsendem Abstand bis 30 Sekunden, sofort wenn das Netz zurückkehrt oder der Tab wieder in den Vordergrund kommt. Ausstehende Änderungen gehen dabei nicht verloren.
  - Geändert in 4.55.2: Bleibt die Antwort auf Änderungen aus, sendet der Browser sie unverändert und mit derselben Kennung noch einmal; Neueres wartet. Der Server führt ein schon übernommenes Paket nicht erneut aus und nennt nur das Ergebnis, nach heutigen Rechten. Er merkt sich die Kennungen je Board und Person, begrenzt nach Zahl, Größe und Zeit (12 Stunden), und gibt sie an niemanden weiter. Eine einzelne Person kann die Einträge anderer nicht verdrängen, auch nicht mit vielen eigenen Boards. Nach dem Ende des Prozesses sind sie weg; Kommentare entstehen auch dann nur einmal. Fenster von vor 4.55.2 funktionieren weiter.
  - Geändert in 4.55.2: Eine Begrüßung, die älter ist als die letzte Bestätigung, verwirft der Browser und fordert den Stand neu an. Hört er im Stream 50 Sekunden nichts, verbindet er sich neu. Beim Schließen gehen auch Änderungen hinaus, die auf ein früheres Paket warten; antwortet der Server seit mehr als 3 Sekunden nicht, fragt der Browser vorher nach. Nach dem Ende eines Streams nimmt der Server 5 Sekunden lang noch Änderungen derselben Person an und prüft dabei die Rechte wie sonst.
  - Geändert in 4.55.5: Lädt die Seite nach einer geänderten Rolle, dem Archivieren oder einer Wiederherstellung neu, bleiben auch ein angefangener Kommentar, eine angefangene Chatnachricht und ungespeicherte Board-Notizen kopierbar. Im Inkognito-Modus und für andere Personen im selben Browser bleibt davon nichts liegen.
  - Geändert in 4.56.7: Endet die Sitzung (Abmeldung in einem anderen Tab, geändertes Kennwort, Höchstdauer), während etwas ungespeichert oder angefangen ist, wird das Board verdeckt statt verlassen. Meldet sich dieselbe Person wieder an, geht es weiter. Angefangener Text in offenen Dialogen zählt mit: Er bleibt beim Neuladen von selbst kopierbar, auch auf der Seite „Kein Zugriff“, und vor dem Verlassen fragt der Browser nach.
  - Geändert in 4.56.8: Nach einem erzwungenen Neuladen steht der angefangene Text in einem Dialog, bis der Dialog geschlossen ist; ohne Kopieren fragt das Schließen nach. Auch ungespeicherter Text in Dokumenten gehört dazu.
  - Geändert in 4.56.9: Dazu gehört auch Text, der beim Neuladen schon zum Kopieren angeboten und noch nicht kopiert war.
  - Geändert in 4.56.12: Auch die Administration bleibt verdeckt stehen, wenn das Ende der Sitzung erst beim Speichern auffällt. Schon Gespeichertes gilt dort nicht mehr als ungespeichert.

### REQ-COLLAB-004 Präsenz
- **Seit:** 1.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Avatare aller Teilnehmenden; Mauszeiger anderer mit Namen in deren Farbe (inaktive verblassen nach 8 s).
  - Die Auswahl anderer wird in deren Farbe umrandet.
  - Hinweis beim Betreten und Verlassen eines Boards.
  - Geändert in 3.2.0:
    - An der Auswahl anderer steht deren Name; bearbeitet jemand gerade einen Text, steht dort „✎ Name schreibt …“.
    - Liegt der Mauszeiger einer Person außerhalb der eigenen Ansicht, zeigt ein Pfeil mit Namen am Bildschirmrand die Richtung; ein Klick springt dorthin.
    - Wechselt jemand in einen anderen Tab, gilt die Person als abwesend: Avatar verblasst, Zeiger und Auswahl werden ausgeblendet.
    - Die Ansichten der anderen erscheinen als farbige Rahmen in der Minimap.
    - „Mauszeiger anderer ausblenden“ (Einstellungen) blendet fremde Zeiger für die eigene Ansicht aus; die Einstellung bleibt gespeichert.
  - Geändert in 4.7.0:
    - Auch Verschieben, Größe ändern und der offene Kartendialog erscheinen als „✎ Name …“ am Element; wer dieselbe Karte öffnet, sieht im Dialog, bei wem sie noch offen ist.
    - Die Hinweise sperren nichts, gelten nicht für anonyme Beiträge und verschwinden nach spätestens 12 Sekunden von selbst, wenn die Verbindung abreißt.
  - Geändert in 4.14.0: Im Long-Polling erkennt der Server selbst, dass eine Abfrage abgerissen ist: Weggegangene verschwinden nach rund 4 Sekunden, auch nach einem Absturz des Tabs. Nur wenn die Verbindung gerade zwischen zwei Abfragen lag, dauert es wie zuvor bis zu 75 Sekunden.
  - Geändert in 4.21.0: Avatare von Personen mit gehobener Hand stehen vorn (REQ-COLLAB-022).
  - Geändert in 4.55.1: Rolle und Bearbeitungsstand anderer Anwesender erfahren nur Personen, die das Board bearbeiten dürfen.
  - Geändert in 4.55.2: Auch wenn die Verbindung im Long-Polling zwischen zwei Abfragen endet, verschwindet die Person nach etwa 10 Sekunden, bei sehr großen Antworten etwas später.
  - Geändert in 4.55.4: Hinweise auf eine laufende Bearbeitung („schreibt …“, „bearbeitet …“, Textcursor) gibt der Server nur von Personen weiter, die das Element bearbeiten dürfen, bei Gästen mit Beiträgen also von eigenen Notizen, und nicht zu gesperrten Elementen. Mauszeiger und Auswahl sind weiter von allen zu sehen.

### REQ-COLLAB-005 Folgen und Zusammenholen
- **Seit:** 1.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - „Folgen“ übernimmt fortlaufend die Ansicht einer anderen Person; eigenes Verschieben oder Zoomen beendet das Folgen.
  - „Alle zu mir holen“ setzt die Ansicht aller Teilnehmenden einmalig auf die eigene.
  - Geändert in 3.2.0: „Alle folgen mir“ lässt alle Teilnehmenden fortlaufend der eigenen Ansicht folgen (z. B. für Moderation), bis sie selbst verschieben oder zoomen.
  - Geändert in 4.16.0: Eine Präsentation für alle ([REQ-MOD-012](05-moderation.md#req-mod-012-präsentieren-für-alle)) hat Vorrang: Wer ihr zusieht, wird von „Alle zu mir holen“ und „Alle folgen mir“ nicht weggeholt.
  - Geändert in 4.41.0: „Zu mir holen“ im Menü einer Person holt nur sie. Bearbeiten-Recht nötig, während reservierter Werkzeuge nur für Moderierende.
  - Geändert in 4.41.0: Verlässt die Person, der man folgt, das Board und öffnet ein anderes, geht das Folgen dort weiter. Der Server nennt das andere Board nur, wenn die folgende Person es öffnen darf und schon kennt (Besitz, Mitgliedschaft, Team oder früherer Besuch). Sonst erfährt sie nichts, auch nicht, dass es ein anderes Board gibt; auch die Antwortzeit verrät es nicht. Gäste folgen nur auf ihrem Board, im Inkognito-Modus geht es nicht. Wer gerade etwas eingibt, wird gefragt statt weggeholt.
  - Geändert in 4.56.5: Wer gerade präsentiert, bleibt bei der eigenen Folie, wenn jemand alle zu sich holt.

### REQ-COLLAB-006 Reaktionen und Laserpointer
- **Seit:** 1.0.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - 8 Emoji-Reaktionen, die bei allen kurz aufsteigend angezeigt werden.
  - Laserpointer mit verblassender Spur, für alle sichtbar; auch für Betrachter verfügbar.

### REQ-COLLAB-007 Hinweis auf neue Version
- **Seit:** 3.1.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Wird der Server während einer offenen Sitzung aktualisiert, erhält die Sitzung einen Hinweis.
- **Akzeptanzkriterien:**
  - Nach dem Wiederverbinden mit einer anderen Serverversion erscheint „vibeboard wurde auf Version x aktualisiert – Neu laden“.

### REQ-COLLAB-008 Cursor-Chat
- **Seit:** 3.2.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Kurze, flüchtige Nachrichten direkt am eigenen Mauszeiger – ohne Kommentar anzulegen.
- **Akzeptanzkriterien:**
  - Die Taste `/` öffnet ein Eingabefeld am Mauszeiger; der Text (höchstens 120 Zeichen) erscheint während des Tippens bei allen anderen in einer Sprechblase an diesem Zeiger.
  - Enter sendet und schließt das Feld; die Nachricht verschwindet nach etwa 6 Sekunden. Esc schließt das Feld und entfernt die Nachricht sofort.
  - Nachrichten werden nicht gespeichert und immer als reiner Text dargestellt.
  - Auch Betrachter können den Cursor-Chat verwenden. Signale anderer Teilnehmender (Zeiger, Auswahl, Chat usw.) werden vor der Anzeige auf gültige Werte geprüft; „Alle zu mir holen“ und „Alle folgen mir“ dürfen nur Bearbeitende auslösen.

### REQ-COLLAB-009 Privater Modus
- **Seit:** 3.2.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Ideen zunächst unabhängig voneinander sammeln, ohne sich gegenseitig zu beeinflussen – und dann gemeinsam aufdecken.
- **Akzeptanzkriterien:**
  - Bearbeitende starten und beenden den Modus für alle (Augen-Symbol oben rechts); ein Hinweisbalken zeigt, wer ihn gestartet hat und wie viele eigene bzw. verdeckte Elemente es gibt.
  - Während der Modus aktiv ist, sind neu angelegte Notizen, Texte, Karten, Formen, Code-Blöcke, Tabellen und Bilder nur für die erstellende Person lesbar. Alle anderen sehen an derselben Stelle einen verdeckten Platzhalter mit „🔒 Privat · Name“.
  - Der Server gibt Inhalte privater Elemente an niemanden sonst heraus – weder im Echtzeitkanal noch über Aufgabenlisten, Duplikate, Versionskopien oder Vorschaubilder.
  - Fremde private Elemente lassen sich weder auswählen noch verschieben, bearbeiten, kopieren oder löschen – auch nicht beim Verschieben eines Frames oder über Rückgängig (Prüfung auf dem Server; abgelehnte Änderungen werden beim Absender zurückgenommen).
  - Per Rückgängig wiederhergestellte, zuvor öffentliche Elemente werden nicht privat.
  - Solange der Modus aktiv ist, werden keine Vorschaubilder hochgeladen. Startet jemand eine Schätzrunde für eine private Karte, bleibt deren Titel für andere verborgen.
  - „Aufdecken & beenden“ macht alle privaten Elemente sofort für alle sichtbar.
  - Geändert in 4.5.0: Beenden und Aufdecken darf nur, wer den Modus gestartet hat, der Besitzer oder die Moderation.
  - Geändert in 4.1.0 – anonymes Sammeln: Beim Start lässt sich „anonym“ wählen (Retro-Ablauf: Standard).
    - Der Platzhalter zeigt dann nur „🔒 Privat“ ohne Namen; der Server speichert zu den Beiträgen keinen Autornamen – auch nach dem Aufdecken und bei späteren Änderungen nicht (Kennzeichen „anonym“).
    - Im Aktivitätsverlauf erscheinen Änderungen an anonymen Beiträgen als „Anonym“.
    - Der eigene Browser meldet bei anonymen Beiträgen weder „… schreibt“ noch die Auswahl an andere.
    - Verdeckte Platzhalter enthalten keine Benutzer-ID, Änderungen im Echtzeitkanal keinen Absender.
  - Geändert in 4.15.0: Verschiebt jemand einen Frame, nimmt der Server fremde private Beiträge darin mit. Es wird nichts bekannt, was nicht schon sichtbar ist (Lage und Größe des Platzhalters). Was der Frame beim Ziehen nur überstreicht, bleibt liegen.
  - Geändert in 4.15.0: Wer im privaten Modus eine bisher leere Notiz, einen leeren Text, eine leere Form, einen leeren Code-Block oder eine leere Karte beschreibt, schreibt privat: Schon der erste Buchstabe erreicht niemanden, auch nicht über das gemeinsame Tippen. Elemente mit Inhalt und Tabellen bleiben, wie sie sind. Schreiben zwei gleichzeitig, gewinnt die erste Eingabe, bei der anderen Person schließt sich der Editor mit einem Hinweis.
  - Geändert in 4.15.0: Im anonymen Modus stehen an Mauszeigern keine Namen, die Zeiger sind neutral grau.
  - Geändert in 4.15.0: Aufdecken erscheint nur für die startende Person, Besitzer und Moderierende; sind sie alle weg, für Bearbeitende.
  - Geändert in 4.28.1: Mit dem Aufdecken vergisst der Server den Tippverlauf der Beiträge. Zwischendurch Gelöschtes bleibt verborgen, ebenso beim Freigeben verborgener Bereiche.
  - Geändert in 4.56.4: Wiederherstellen einer Version und „Version als neues Board“ geben nachträglich anonym gewordenen Beiträgen ihre Namen nicht zurück, auch wenn die Version davor entstand und die Beiträge inzwischen gelöscht sind. Gab es auf dem Board einmal anonyme Beiträge, kommen private Beiträge aus Versionen immer ohne Namen zurück.
  - Geändert in 4.68.0: Eigene Beiträge lassen sich über das Menü der Auswahl einzeln für alle aufdecken, während der Modus weiterläuft. Der Server deckt nur Beiträge der handelnden Person auf; im anonymen Modus bleiben sie ohne Namen.
  - Geändert in 4.71.3: Kommen Änderungen an privaten Beiträgen und ihr Aufdecken zusammen beim Server an, erhalten andere nur den Endstand ([REQ-MOD-010](05-moderation.md)).
  - Geändert in 4.71.4: Kommen Start, Umstellen oder Beenden des Modus und neue Beiträge zusammen beim Server an, gilt für jeden Beitrag der Modus an seiner Stelle der Reihenfolge. Ein abgelehnter Start oder Wechsel ändert daran nichts.
  - Geändert in 4.71.5: Wird ein vorhandenes Element anonym (im anonymen Modus erstmals beschrieben, Umstellen auf anonym, Wiederherstellen einer Version), nennen auch seine bisherigen Einträge im Aktivitätsverlauf und gespeicherte Benachrichtigungen über Zuständige und Erwähnungen niemanden mehr, gleich von wem sie stammen. Das ist nicht umkehrbar und wird zusammen mit dem Element gespeichert. Früher anonym Gewordenes bleibt unverändert.
  - Geändert in 4.71.6: Misslingt das Entfernen der Namen, wird das Element trotzdem gespeichert. Der Server merkt sich seine Kennung und versucht es jede Minute erneut, auch nach einem Neustart. Bis dahin und während des Wiederherstellens einer Version nennen Verlauf und Benachrichtigungen niemanden. Die Vormerkung verlässt den Server nicht.

### REQ-COLLAB-010 Benachrichtigungen
- **Seit:** 3.7.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Wer in einem Kommentar erwähnt wird, eine Antwort erhält oder einen Kommentar zugewiesen bekommt, erfährt davon – auch wenn er das Board gerade nicht geöffnet hat.
- **Akzeptanzkriterien:**
  - Auslöser: @Erwähnung, neue Antwort in einem Thread, in dem man geschrieben hat oder zuständig ist, Zuweisung eines Kommentars. Die handelnde Person selbst wird nie benachrichtigt; benachrichtigt werden nur Personen mit Zugriff auf das Board.
  - Eine Glocke mit Zähler ungelesener Hinweise steht auf der Startseite und im Board. Die Liste zeigt Person, Art, Ausschnitt, Board und Zeitpunkt; ein Klick springt zum Kommentar (im selben Board ohne Neuladen) und markiert den Hinweis als gelesen; „Alle als gelesen markieren“.
  - Ist die Person gerade verbunden, erscheint der Hinweis sofort (auch über den Long-Polling-Rückfall) mit „Öffnen“.
  - Öffnen eines Kommentars markiert alle Hinweise zu ihm als gelesen.
  - E-Mail: nur wenn in der Administration erlaubt, im eigenen Profil nicht abgeschaltet, ein Mailserver eingerichtet ist und die Person gerade nicht im Board ist; höchstens eine E-Mail je Person und Board in zehn Minuten.
  - Gäste erhalten keine Benachrichtigungen. Hinweise werden nach 90 Tagen gelöscht.
  - Geändert in 4.15.0: Wird ein Board mit einer Person geteilt, steht das immer in ihrer Glocke, auch ohne Mailserver und auch beim Einlösen einer Einladung nach der Registrierung.
  - Geändert in 4.21.0: Auch Erwähnungen und Antworten im Board-Chat benachrichtigen (REQ-COLLAB-021). Wer die Nachricht im Chat liest, hat den Hinweis damit gelesen; Löschen der Nachricht entfernt ihn.
  - Geändert in 4.26.0: Wer von neuen Beiträgen erfährt, lässt sich je Thread und je Board wählen (REQ-COLLAB-024).
  - Geändert in 4.41.0: Auch „@Alle“ (REQ-COLLAB-030), Erwähnungen in Elementen (REQ-COLLAB-033) und abgelaufene Fristen von Prüfungen (REQ-COLLAB-018) benachrichtigen.
  - Geändert in 4.46.0: Meldungen zu einem Board erscheinen nur, solange die Person es öffnen könnte. Nach dem Entzug des Zugriffs und im Papierkorb fehlen sie samt Auszug und zählen nicht als ungelesen; mit dem Zugriff kommen sie wieder.
  - Geändert in 4.52.0: Wer Boards in einem Arbeitsbereich besitzt, erfährt in der Glocke, wenn dort jemand dazukommt oder mehr Rechte erhält ([REQ-BOARD-036](08-boards-teilen.md)).
  - Geändert in 4.55.1: Meldungen zu Kommentaren nennen keinen Auszug mehr, sobald der Kommentar verborgen oder gelöscht ist. Meldungen zu schon früher gelöschten Kommentaren entfallen mit dem Upgrade.
  - Geändert in 4.55.3: Aus einem Beitrag werden höchstens 50 namentlich Erwähnte benachrichtigt, je schreibender Person höchstens 600 in der Stunde. Kommentare bleiben darüber hinaus gespeichert, und die Person erfährt, dass niemand benachrichtigt wurde. Im Board-Chat lehnt der Server solche Nachrichten ab.
  - Geändert in 4.55.3: E-Mails und Webhook-Aufrufe laufen über eine begrenzte Warteschlange. E-Mails zum eigenen Konto, etwa zum Zurücksetzen des Kennworts, gehen vor. Löst eine Person in einer Stunde Meldungen an mehr als 2000 Empfänger aus, stehen weitere nur in der Glocke. Die Warteschlange liegt im Arbeitsspeicher und übersteht keinen Neustart ([REQ-OPS-009](14-betrieb-versionierung.md)).
  - Geändert in 4.55.7: Für E-Mails zum eigenen Konto bleibt auch dann Platz, wenn die Warteschlange mit Meldungen voll ist.
  - Geändert in 4.56.2: Die Frist von 90 Tagen gilt auch auf einem Server, der täglich neu startet.
  - Geändert in 4.55.3: Für die Meldungen in der Glocke lädt der Server keine Boards mehr. Was jemand sehen darf, entscheidet dieselbe Regel wie bei geöffneten Boards.
  - Geändert in 4.56.1: Je „@“ zählt der längste passende Name: „@Anna Müller“ benachrichtigt nicht auch Anna. Bei gleichen Namen gilt die Auswahl; Ausgewählte zählen zuerst, wenn die Grenze der Empfänger greift. Die Zahl an der Glocke lässt auch ältere ungelesene Hinweise weg, deren Element die Person nicht sehen darf.
  - Geändert in 4.68.0: Auch das Eintragen als zuständig ([REQ-PROJ-015](16-projektarbeit.md)) und bald Fälliges ([REQ-PROJ-016](16-projektarbeit.md)) benachrichtigen.
  - Geändert in 4.69.0: Auch das Aufräumen unbenutzter Boards ([REQ-BOARD-037](08-boards-teilen.md)) benachrichtigt, vorher und danach mit je einer Meldung für alle Boards der Person.

### REQ-COLLAB-011 Aktivitätsverlauf
- **Seit:** 3.7.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Nachvollziehen, wer was geändert hat – besonders bei asynchroner Zusammenarbeit.
- **Akzeptanzkriterien:**
  - Erfasst werden Erstellen, Ändern und Löschen von Elementen, Kommentieren, Erledigen und Wiedereröffnen, Zuweisen, Umbenennen des Boards, Aufdecken des privaten Modus, Wiederherstellen einer Version und Aufzeichnungen – mit Person, Zeitpunkt, Art des Elements und kurzem Textausschnitt.
  - Mehrere Änderungen derselben Person am selben Element innerhalb von fünf Minuten werden zu einem Eintrag mit Zähler zusammengefasst.
  - Private Elemente erscheinen erst nach dem Aufdecken (als ein Eintrag „hat aufgedeckt“).
  - Panel „Aktivität“ (für alle mit Zugriff, auch Gäste): neueste zuerst, „Ältere laden“, ein Klick springt zum Element bzw. öffnet den Kommentar; gelöschte Elemente melden einen Hinweis.
  - Seit dem letzten Besuch (gemeint ist das Ende des Besuchs; ein erneutes Verbinden innerhalb von 30 Minuten zählt nicht als neuer Besuch): Beim Öffnen zeigt ein Hinweis, wie viele Elemente andere geändert haben; „Anzeigen“ öffnet das Panel, markiert die Elemente auf der Leinwand und springt zu ihnen. Im Panel sind neue Einträge markiert, der letzte Besuch ist als Trenner sichtbar.
  - Einträge werden nach 90 Tagen gelöscht, höchstens 2000 je Board.
  - Geändert in 4.27.0: Gelöschte Elemente lassen sich hier wiederherstellen, siehe REQ-COLLAB-025.
  - Geändert in 4.55.1: Was später verborgen wird, verliert seinen Auszug im Verlauf, auch in schon gespeicherten Einträgen. Gäste erhalten keine Kennungen anderer Personen.
  - Geändert in 4.55.2: Einträge, die sich wegen einer Störung der Datenbank nicht speichern lassen, versucht der Server weiter zu speichern.
  - Geändert in 4.55.3: Einträge werden je Board und in Stapeln gespeichert. Viele Änderungen auf einem Board verzögern andere Boards nicht.
  - Geändert in 4.56.1: Der Hinweis zählt alle Änderungen seit dem letzten Besuch, nicht nur die der neuesten 60 Einträge; reicht der Verlauf nicht so weit, auch weil er gekürzt wurde, nennt er „mindestens“. Kommen viele Einträge dazu, bleibt im Verlauf keine Lücke.
  - Geändert in 4.71.5: Wird ein Element anonym, verlieren auch seine früheren Einträge den Namen, siehe REQ-COLLAB-009.

### REQ-COLLAB-012 Geführte Aufzeichnungen (Rundgänge)
- **Seit:** 3.7.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Ein Board ohne Termin erklären: Ansicht, Mauszeiger und Laserpointer werden aufgezeichnet, auf Wunsch mit Ton.
- **Akzeptanzkriterien:**
  - Aufzeichnen dürfen alle ab der Rolle „Kommentieren“; vor dem Start Titel und Wahl „mit Ton“. Ohne Mikrofonzugriff wird ohne Ton aufgezeichnet.
  - Während der Aufnahme: Leiste mit Laufzeit, „Beenden & speichern“ und „Verwerfen“. Nach der in der Administration festgelegten Höchstdauer (Standard 10 Minuten) endet die Aufnahme automatisch.
  - Der Server nimmt nur bekannte Ereignisarten mit Zahlenwerten an, prüft Dauer und Größe, das Tonformat (WebM, Ogg, MP4 anhand der Dateikennung) und scannt die Tonspur auf Schadsoftware.
  - Abspielen (für alle mit Zugriff, auch Gäste): Ansicht folgt der Aufzeichnung, der Zeiger erscheint mit Namen, Laserspuren werden gezeichnet, Ton läuft synchron. Pause, Vorspulen per Regler, „Ansicht folgen“ (eigenes Verschieben beendet das Folgen), Esc schließt.
  - Löschen dürfen die aufzeichnende Person und der Besitzer. Andere Teilnehmende sehen neue oder gelöschte Aufzeichnungen sofort in der Liste.
  - Geändert in 4.55.0: Die Wiedergabe lässt sich beschleunigen und verlangsamen (0,75- bis 2-fach). Scheitert das Speichern, bleibt die Aufnahme für einen neuen Versuch erhalten. Endet die Sitzung wegen Untätigkeit, hält die Aufnahme an. Kamerabild und Kürzen: REQ-COLLAB-035 und REQ-COLLAB-036.
  - Geändert in 4.55.2: Beim Verlassen der Seite fragt der Browser auch während einer laufenden Aufnahme nach.
  - Geändert in 4.55.3: Höchstens vier Aufzeichnungen werden zugleich hochgeladen, je Person eine; weitere warten kurz, und der Browser versucht es von selbst noch einmal. Zeitspuren mit zu vielen Ereignissen lehnt der Server ab.
  - Geändert in 4.55.3: Einen Rundgang kann eine Person höchstens 120-mal je Minute abrufen.
  - Geändert in 4.55.5: Lässt sich die Liste nicht laden, steht der Grund im Panel, mit „Erneut versuchen“.
  - Geändert in 4.56.8: Endet die Aufnahme oder der Inkognito-Modus, während die Rückfrage „Aufnahme verwerfen“ offen ist, entscheidet deren Antwort. Solange eine Aufnahme noch nicht gespeichert ist, beginnt keine weitere. Von mehreren schnell nacheinander gewählten Rundgängen läuft der letzte.

### REQ-COLLAB-013 Speicherstatus
- **Seit:** 4.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Jederzeit erkennbar, ob alle eigenen Änderungen auf dem Server gespeichert sind.
- **Akzeptanzkriterien:**
  - Anzeige in der Kopfzeile neben dem Board-Namen: „Verbinde …“, „Wird gespeichert …“, „Gespeichert“ (Tooltip mit Uhrzeit), „Offline – n ausstehend“, „Speichern verzögert“; Betrachter sehen „Verbunden“.
  - „Gespeichert“ bedeutet: in der Datenbank angekommen, nicht nur beim Server. Der Server zählt Änderungen je Board (Folgenummer) und meldet nach jedem Schreibvorgang allen Verbundenen den gespeicherten Stand; die Antwort auf eigene Änderungen nennt die Folgenummer, die erreicht sein muss. Lädt der Server das Board neu, beginnt die Zählung erkennbar von vorn (Kennung je Ladevorgang).
  - Schlägt das Schreiben in die Datenbank oder das Senden an den Server fehl, zeigt die Anzeige „Speichern verzögert“, bis ein erneuter Versuch gelingt.
  - „Wird gespeichert …“ erscheint erst nach 400 ms (kein Flackern). Bildschirmleser bekommen nur Störungen und deren Ende angesagt; Animationen entfallen bei „Bewegung reduzieren“. Auf schmalen Bildschirmen bleibt nur der farbige Punkt, außer bei Störungen.

### REQ-COLLAB-014 Ladeanzeigen
- **Seit:** 4.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Board: Die Ladeanzeige steht bereits im HTML (sichtbar, bevor Skripte geladen sind), erscheint aber erst nach 250 ms; nach 4 s ergänzt sie einen Hinweis auf einen möglichen Proxy. Sie verschwindet, sobald der Stand des Boards da ist. Die Leinwand trägt bis dahin `aria-busy`, die Anzeige `role="status"`.
  - Startseite: Platzhalterkarten, bis die Boards geladen sind.
  - Anfragen über `api()`, die länger als 400 ms dauern, zeigen einen schmalen Fortschrittsbalken am oberen Rand; regelmäßige Hintergrundabfragen nicht.

### REQ-COLLAB-015 Reaktionen auf Elemente
- **Seit:** 4.1.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Leichtgewichtige Rückmeldung zu einzelnen Beiträgen, ohne eine formelle Abstimmung zu starten.
- **Akzeptanzkriterien:**
  - Auf Notizen, Karten, Formen, Texten, Bildern, Dateien, Code-Blöcken und Tabellen lassen sich Emojis vergeben (👍 ❤️ 😂 🎉 👏 🤔 🔥 😮 ➕ ✅): über die Kontextleiste, per Rechtsklick (auch als Betrachter) oder durch Klick auf eine vorhandene Reaktion (an/aus).
  - Unter dem Element erscheint je Emoji die Anzahl; der Tooltip nennt die Namen; eigene Reaktionen sind hervorgehoben.
  - Reaktionen ändert nur die eigene Reaktions-Operation auf dem Server (keine Änderung per Element-Update, keine fremden Namen); nur bekannte Emojis, höchstens 200 Personen je Emoji, Ratenbegrenzung.
  - Kopien, Vorlagen und die nächste Retro übernehmen keine Reaktionen.

### REQ-COLLAB-016 Schlagwörter und Filteransicht
- **Seit:** 4.1.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Notizen, Karten und Formen erhalten bis zu acht Schlagwörter (Kontextleiste → Mehr → Schlagwörter; Vorschläge aus dem Board). Auf Notizen erscheinen sie oben links.
  - Der Filter (Trichter-Symbol) blendet nicht passende Elemente ab – nur in der eigenen Ansicht: nach Schlagwort, Farbe, Person (nicht bei anonymen Beiträgen), „nur mit Reaktionen“, „nur Maßnahmen“. Innerhalb einer Gruppe genügt ein Treffer, zwischen Gruppen müssen alle passen.
  - Ein Hinweis zeigt, wie viele Elemente passen, und hebt den Filter mit einem Klick auf.
  - Geändert in 4.10.0: Der Filter kennt auch den Status von Karten.
  - Geändert in 4.56.3: Mehr als acht Schlagwörter lehnt der Dialog mit einer Meldung ab, statt die überzähligen wegzulassen. Bei mehreren gewählten Elementen zählt jedes für sich.

### REQ-COLLAB-017 Chat-Anbindung per Webhook
- **Seit:** 4.1.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Standardmäßig aus; die Administration schaltet Webhooks ein (und optional interne Ziele).
  - Personen richten im Kontomenü eigene Webhooks für Erwähnungen, Antworten, Zuweisungen und Team-Einladungen ein; Team-Verwaltende für „Board für das Team freigegeben“ und Retro-Zusammenfassungen. Höchstens zehn je Person bzw. Team.
  - Formate: Microsoft Teams (Text und Adaptive Card), Slack/Mattermost/Rocket.Chat, Matrix (Hookshot), allgemeines JSON.
  - Die Adresse wird nach dem Speichern nur gekürzt (Host) angezeigt und nie protokolliert. „Testen“ schickt eine Testnachricht. Nach 20 Fehlern in Folge pausiert ein Webhook, bis ein Test gelingt.
  - Sicherheit: [REQ-SEC-012](11-sicherheit.md).
  - Geändert in 4.3.1: Sind Webhooks abgeschaltet, sind die Menüpunkte für Person und Team deaktiviert.
  - Geändert in 4.17.0: Eigene Webhooks lassen sich auch für Prüfungen abonnieren.
  - Geändert in 4.21.0: Erwähnungen und Antworten im Board-Chat gehen an dieselben Webhooks wie die in Kommentaren.
  - Geändert in 4.55.1: Der Webhook eines Teams ruht, sobald die Person, die ihn eingerichtet hat, das Team nicht mehr verwaltet oder ihr Konto endet. Die Liste zeigt, wer ihn eingerichtet hat und ob er ruht; „Testen“ übernimmt ihn. Das Ruhen steht im Sicherheitsprotokoll.
  - Geändert in 4.55.3: Je Empfänger läuft ein Aufruf nach dem anderen, insgesamt höchstens acht zugleich. Warten mehr als 200 Aufrufe für einen Empfänger, entfallen weitere; die Meldung in der Glocke bleibt.
  - Geändert in 4.55.4: Texte von Personen wirken in Slack, Mattermost, Rocket.Chat, Teams und Matrix nicht als Auszeichnung: keine Links hinter anderem Text, keine Rundrufe an den Kanal. Lesbar bleiben sie unverändert. Das allgemeine JSON enthält sie wie eingegeben.
  - Geändert in 4.55.5: Aufrufe kommen in der Sprache der empfangenden Person an, bei einem Team in der Sprache der Person, die für den Webhook einsteht. Texte von Personen bleiben, wie sie sind. Testnachricht und Fehlergrund folgen der Sprache der testenden Person.
  - Geändert in 4.69.0: Eigene Webhooks lassen sich auch für das Aufräumen unbenutzter Boards ([REQ-BOARD-037](08-boards-teilen.md)) abonnieren.

### REQ-COLLAB-018 Prüfungen
- **Seit:** 4.4.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Frames und Dateien lassen sich ausgewählten Personen mit Zugriff auf das Board vorlegen, mit Hinweis und Termin. Gäste, private Inhalte und verborgene Bereiche sind ausgeschlossen.
  - Prüfende brauchen mindestens das Recht zu kommentieren, die Rolle Ansehen reicht nicht; eine Ablehnung braucht eine Begründung. Der Server prüft, wer entscheiden darf.
  - Status: in Prüfung, genehmigt, abgelehnt, geändert nach Prüfung. Eine Genehmigung gilt für den geprüften Stand: Ändert sich der Inhalt, auch an Verbindungen, verfällt sie. Kommentare und das Verschieben des Frames ändern den Stand nicht.
  - Prüfende und Anfordernde werden benachrichtigt; Status erscheint live am Element und im Panel „Prüfungen“; das Protokoll hält die Entscheidungen fest.
  - Wer angefordert hat und der Besitzer können erneut vorlegen oder entfernen.
  - Geändert in 4.11.2: Prüfungen lassen sich auch im Kontextmenü anfordern und anzeigen.
  - Geändert in 4.15.0: Der Dialog zeigt die Rolle jeder Person. Wer nur ansehen darf, ist nicht wählbar; die Fehlermeldung des Servers nennt den Namen.
  - Geändert in 4.16.0: Die Genehmigung von Inhalten heißt überall „Prüfung“: Panel, Kontextmenü, Benachrichtigungen, E-Mails, Protokoll und Doku. Die Entscheidung heißt „Genehmigen“. Die Freigabe von Konten durch die Administration bleibt davon unberührt.
  - Geändert in 4.16.0: Offene Prüfungen stehen in „Meine Aufgaben“ ([REQ-PROJ-002](16-projektarbeit.md)). Benachrichtigungen öffnen das Panel beim richtigen Element (Direktlink `/board/<id>#review=<elementId>`), die Meldung über eine Entscheidung nennt Ergebnis und Name. Meldungen zu Prüfungen erscheinen nur, solange die Person Board und Element sehen darf.
  - Geändert in 4.16.0: „Erneut vorlegen“ löscht keine Entscheidungen mehr. Jede Runde bleibt mit Begründungen erhalten, das Panel zeigt die früheren Runden, beim Vorlegen lässt sich ein Hinweis mitgeben. Das Protokoll nennt die Runde.
  - Geändert in 4.16.0: Wird ein Frame nach dem Vorlegen verborgen, gibt es die Prüfung für Teilnehmende nicht mehr: Liste, Entscheiden und „Erneut vorlegen“ antworten wie bei einer unbekannten Prüfung. Moderierende sehen sie weiter.
  - Geändert in 4.16.0: Die Glocke lädt für Meldungen zu Prüfungen nur Boards mit verborgenem Bereich.
  - Geändert in 4.41.0: Dritte Entscheidung „Mit Änderungen angenommen“, die Notiz dazu ist Pflicht. Eine Änderung am Inhalt entwertet sie nicht, denn sie ist erwartet.
  - Geändert in 4.41.0: Beim Anfordern lässt sich der Inhalt bis zur Entscheidung sperren. Der Server weist dann jede Änderung an der Datei oder am Frame und seinem Inhalt ab, auch vom Besitzer, über die API und beim Wiederherstellen einer Version; dazulegen und herausnehmen zählen ebenso, auch das Löschen eines Kartenfeldes mit Werten darin und das Ersetzen des Vorschaubilds einer Datei. Kommentieren geht weiter. Die Sperre endet, wenn alle entschieden haben oder jemand ablehnt. Vorher aufheben können sie, wer angefordert hat, der Besitzer und Moderierende. Setzen lässt sie sich nur, wo die Person das Element selbst ändern dürfte (keine Bearbeitungssperre, keine reservierten Werkzeuge, Element nicht gesperrt), und nur, wenn mindestens eine andere Person prüft. Das Protokoll hält Setzen und Aufheben fest.
  - Geändert in 4.41.0: Zur Prüfung eines Frames gehört, was mit dem Mittelpunkt darin liegt, dazu Verbinder mit beiden Enden darin. Nur das ist gesperrt, und nur seine Änderung hebt eine Genehmigung auf. Was bloß in den Frame ragt, gehört nicht dazu.
  - Geändert in 4.41.0: Nach Ablauf der Frist werden alle, die noch nicht entschieden haben und das Element sehen dürfen, einmal erinnert. Beim erneuten Vorlegen beginnt das neu; eine laufende Frist ist dort vorbelegt und bleibt, wenn niemand sie ändert.
  - Geändert in 4.41.0: Ein genehmigter Frame lässt sich als PDF speichern, solange sein Inhalt der genehmigte ist. Das PDF enthält nur, was zur Prüfung gehört: Hineinragendes fehlt, ebenso die Zahlen eines Diagramms, dessen Tabelle außerhalb liegt. Hintergrundfarbe sowie Namen und Anzeige der Kartenfelder kommen vom heutigen Board. Es gelten die Regeln für Exporte.
  - Geändert in 4.55.1: Prüfungen zu gelöschten Elementen sehen nur noch Anfordernde, Prüfende, Besitzer und Moderierende; lag das Element in einem verborgenen oder privaten Bereich, nur Besitzer und Moderierende. Holt die Moderation oder der Besitzer das Element zurück, auch mit einer Version, gelten wieder die üblichen Regeln. Dasselbe gilt für Sprechernotizen.
  - Geändert in 4.55.3: Je Board sind höchstens 200 Prüfungen möglich. Die Liste rechnet den Vergleich mit dem geprüften Stand nur neu, wenn sich am Inhalt etwas geändert hat. Gespeicherte Entscheidungen bleiben gültig.
  - Geändert in 4.55.5: Scheitert eine Entscheidung oder das erneute Vorlegen, bleibt der Dialog mit der Begründung offen und nennt den Grund. Mehr als 30 Prüfende lehnt der Server ab. Eine Frist an einem Tag, den es nicht gibt, gilt als keine Frist.
  - Geändert in 4.56.1: Eine Frist läuft bis zum Ende ihres Tages, in jeder Zeitzone: Der Server erinnert erst, wenn der Tag überall vorbei ist, also ab 12 Uhr UTC am Tag danach. Beim erneuten Vorlegen im Browser zählt der Tag der Person.
  - Geändert in 4.56.2: Wird das Konto einer prüfenden Person gelöscht, bleiben ihre Entscheidung, die Begründung und die früheren Runden mit ihrem Namen stehen und zählen weiter: Eine Ablehnung wird dadurch nicht zur Genehmigung. Nur ein noch offener Eintrag entfällt, auf ihn wartet niemand mehr. Beim erneuten Vorlegen entscheiden die übrigen Prüfenden. Gibt es keine mehr, sagt das eine Meldung.
  - Geändert in 4.56.7: Einen Hinweis oder eine Begründung über 2000 Zeichen lehnt der Server ab, statt sie zu kürzen; der Dialog nennt die Grenze.

### REQ-COLLAB-019 Gleichzeitige Änderungen am selben Element
- **Seit:** 4.6.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Ändern mehrere Personen dasselbe Element fast gleichzeitig, haben danach alle denselben Stand, ohne Neuladen und ohne Sperren.
- **Akzeptanzkriterien:**
  - Der Server legt die Reihenfolge fest und nummeriert jedes Paket. Eigene Änderungen erscheinen sofort; bis zur Bestätigung liegen sie auf dem letzten Stand des Servers auf.
  - Änderungen gehen als einzelne Felder: Ändert eine Person die Farbe und eine andere den Text, bleibt beides erhalten. Am selben Feld gewinnt, was zuletzt beim Server ankommt. Texte sind davon seit 4.13.0 ausgenommen, wenn sie im Editor bearbeitet werden (REQ-COLLAB-020).
  - Die Reihenfolge, in der Bestätigung und Live-Stream eintreffen, hat keinen Einfluss auf das Ergebnis. Das gilt auch für den Rückfall-Transport.
  - Löschen geht vor gleichzeitiges Bearbeiten. Wer während einer Verbindungsstörung ein Element bearbeitet hat und von der Löschung nichts mitbekommen hat, verliert die Arbeit nicht: Das Element kommt mit diesem Stand zurück. War die Löschung sichtbar, bleibt das Element gelöscht.
  - Scheitern mehrere Pakete nacheinander, setzt sich beim erneuten Senden die jeweils neuere Änderung durch. Eine wiederholte Tabellenänderung wird nur einmal ausgeführt.
  - Bei abgelaufener Sitzung oder Drosselung bleiben eigene Änderungen erhalten und werden erneut gesendet. Lehnt der Server eine Änderung ab, kehrt die Anzeige zum Stand des Servers zurück.
  - Vom Server abgelehnte Änderungen (Sperre, fremde private Elemente, Virenscan) kehren beim Absender zum Stand des Servers zurück.
  - Rechte und Prüfungen gelten für Feldänderungen wie für vollständige Elemente.
  - `npm run test:sync` prüft das mit zufälligen Abläufen und läuft bei jedem Push auf `main` und jedem Pull Request.
  - Geändert in 4.55.5: Lehnt der Server mehrere Änderungen aus verschiedenen Gründen ab, nennt die Meldung jeden Grund.
  - Geändert in 4.55.7: Das gilt auch für unzulässige Kartenfelder und Datumswerte. Bei privaten Elementen anderer nennt der Server auch beim Löschen und bei Tabellen keinen Grund.

### REQ-COLLAB-020 Gemeinsam tippen
- **Seit:** 4.13.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Mehrere Personen können gleichzeitig im selben Text schreiben. Texte gehen als einzelne Schritte zum Server, der sie in eine feste Reihenfolge bringt und gegeneinander umrechnet.
- **Akzeptanzkriterien:**
  - Gilt für alles, was im Texteditor auf dem Board bearbeitet wird: Notizen, Formen (auch Mindmap-Knoten und Kanban-Spalten), Textelemente, Code, Frame-Titel, Linienbeschriftungen und Tabellenzellen.
  - Kein getipptes Zeichen geht verloren oder kommt doppelt an, auch nicht an derselben Stelle. Schreiben zwei an derselben Stelle, steht der zuerst angekommene Text vorn.
  - Der eigene Cursor bleibt beim eigenen Wort, wenn davor Text dazukommt.
  - Ändert jemand anderes zur gleichen Zeit Farbe, Lage oder Größe, bleibt beides erhalten.
  - Rückgängig nimmt nur die eigene Eingabe zurück, Text anderer bleibt. Formeln in Zellen werden nicht teilweise zurückgenommen.
  - Kartendialoge bearbeiten keinen Live-Text: Beim Speichern werden Titel und Beschreibung mit inzwischen geänderten Fassungen zusammengeführt.
  - Nach Verbindungsabbruch oder Serverneustart schreibt man weiter; beim Wiederverbinden wird zusammengeführt. Ist der Verlauf auf dem Server nicht mehr vorhanden, gleicht der Browser am vollständigen Text ab.
  - Änderungen, die ein Text anders erhält (Rückgängig anderer, Einfügen), gelten als vollständiger Text und werden in laufende Eingaben eingerechnet.
  - Jede Änderung vom Server bringt den ganzen Text mit: Browser können nicht dauerhaft auseinanderlaufen.
  - Eingabeschritte unterliegen denselben Rechten und Sperren wie jede Änderung. Private und verborgene Inhalte erreichen niemanden sonst, auch nicht als Schritte.
  - Wer in einem Text schreibt, ist für alle anderen als farbiger Cursor mit Namen zu sehen, auch für Personen, die selbst nicht in diesem Text arbeiten. Markierter Text wird farbig hinterlegt. Der Name blendet nach drei Sekunden ohne Änderung aus. Geändert in 4.14.0.
  - Geändert in 4.18.0: In gedrehtem Text (Pool, Lane) liegt der fremde Cursor quer zur Zeile an der richtigen Stelle.
  - Bei anonymen Beiträgen wird kein Cursor gezeigt, sonst wäre erkennbar, wer schreibt.
  - Ein Zellbezug, der per Klick oder Ziehen in eine Formel kommt, bleibt an seiner Stelle, auch wenn jemand gleichzeitig in derselben Zelle schreibt. Geändert in 4.14.0.
  - Zelländerungen, die unterwegs sind, während jemand die Tabellenstruktur ändert, landen an der neuen Stelle derselben Zeile und Spalte; Formeln passen sich an. Wurde die Zeile oder Spalte gelöscht, entfällt die Änderung. Das gilt für Tippen wie für Einfügen, Leeren und Formatieren. Geändert in 4.14.0.
  - Geprüft durch `npm run test:text` (Simulation mit der echten Logik) in der CI.
  - Geändert in 4.55.2: Auch Titel, die der Server ändert (etwa der Ticketabgleich), gehen als Eingabeschritt in den gemeinsamen Text ein.
  - Geändert in 4.55.5: Wird ein Element beim Tippen gelöscht, verborgen oder gesperrt oder lehnt der Server die Eingabe ab, zeigt ein Dialog Eingaben ab 41 Zeichen zum Kopieren. Das gilt auch für Zellen, deren Zeile oder Spalte jemand löscht. Die Dialoge für Rückseite, Zustimmungsskala und Tabellenspalte bleiben mit der Eingabe offen und nennen den Grund, wenn das Element inzwischen fehlt oder gesperrt ist.
  - Geändert in 4.71.6: Das gilt auch, wenn der Editor schon geschlossen und die Eingabe noch nicht bestätigt ist.
  - Geändert in 4.67.0: Auch Rückgängig, Wiederholen und der Kartendialog senden Eingabeschritte statt des ganzen Textes, die Beschreibung von Karten eingeschlossen. Ersetzt ein Programm einen Text, behalten formatierte Wörter zwischen den geänderten Stellen ihre Formatierung.
  - Geändert in 4.68.0: Wer Zeilen oder Spalten einfügt oder löscht und dazwischen schnell in Zellen schreibt, sieht den eigenen Text weiterhin, und wiederholte Eingaben zählen auch nach dem Umzug einer Zelle nur einmal. Ändern zwei Personen zugleich Zeilen oder Spalten, trifft jede Änderung die gemeinte Zeile oder Spalte. Fügt jemand mitten in einem Bereich etwas ein, den eine andere Person gerade löscht, bleibt das Neue stehen und der Rest verschwindet. Löschen zwei dieselbe Zeile, fehlt danach nur diese eine.
  - Geändert in 4.68.0: Das gilt auch nach einer Unterbrechung: Offene Änderungen ziehen beim Wiederverbinden an die Stelle ihrer Zeile. Lässt sich nicht mehr sagen, wohin eine Änderung gehört (Tabelle als Ganzes ersetzt oder gelöscht und zurückgeholt, sehr viele Umbauten inzwischen, nach einem Neustart des Servers eine inzwischen geänderte Tabelle), oder passt eine neue Zeile oder Spalte nicht mehr hinein, wird sie nicht übernommen, und ein Hinweis erklärt es. Eine falsche Zelle trifft sie nie.
  - Geändert in 4.70.0: Dasselbe gilt, wenn jemand Zeilen ordnet ([REQ-ELEM-052](02-elemente.md)). Lehnt der Server einen Umbau ab oder übernimmt er nur einen Teil einer Übertragung, treffen auch die Änderungen danach ihre Zeile.
  - Geändert in 4.71.7: Hat der Live-Stream eine Übertragung schon als ganz übernommen gemeldet und ist sie sicher gespeichert, führt der Server sie auch nach einem Neustart nicht noch einmal aus; der Browser holt sich dann den gültigen Stand. War sie noch nicht gespeichert (Absturz), oder wurde etwas daraus abgelehnt, wird sie noch einmal ausgeführt: So fehlt nichts, und der Hinweis auf die Ablehnung kommt an. Heben sich fremde Umbauten nach einem Neustart gegenseitig auf, bleibt eine offene Änderung in ihrer Zeile.
  - Bekannte Grenze: Löschen zwei Personen gleichzeitig dieselbe Zeile oder Spalte und nehmen es beide zurück, kann sie doppelt erscheinen. Eine sichtbare Zeile zu viel ist harmloser als ein stiller Verlust.
  - `npm run test:table-together` prüft das mit dem echten Abgleich von Server und Browser in zufälligen Abläufen mit Verzögerungen, verlorenen Antworten und Abbrüchen: Jede Eingabe muss in der Zeile stehen, für die sie gedacht war.

### REQ-COLLAB-021 Board-Chat
- **Seit:** 4.21.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Absprachen, die das ganze Board betreffen, stehen dauerhaft neben dem Board statt in einem anderen Programm.
- **Akzeptanzkriterien:**
  - Ein Knopf in der Kopfzeile öffnet den Chat als Seitenpanel und zeigt die Zahl ungelesener Nachrichten, ab 100 „99+“. Gelesen ist eine Nachricht, wenn das Ende des Verlaufs wirklich zu sehen war. Der Lesestand gilt für die Person in allen Fenstern.
  - Lesen darf, wer das Board ansehen darf, auch Gäste; schreiben und reagieren ab Kommentieren, auch die Gaststufe „Beiträge“. Der Server prüft das bei jeder Anfrage und bestimmt Name und Zuordnung selbst.
  - Nachrichten lassen sich beantworten (mit Zitat und Sprung zur ursprünglichen Nachricht) und mit denselben Emojis wie Elemente versehen. Eigene lassen sich bearbeiten (mit Hinweis „bearbeitet“) und löschen; fremde löschen nur der Besitzer und Moderierende.
  - Löschen entfernt Text, Name, Reaktionen und Benachrichtigungen, auch in Zitaten. Übrig bleibt der Hinweis „Nachricht gelöscht“.
  - @Erwähnungen und Antworten benachrichtigen wie bei Kommentaren (REQ-COLLAB-010). Ein Klick auf den Hinweis oder die Adresse `/board/<id>#chat=<Nummer>` springt zur Nachricht und lädt dafür ältere nach.
  - Neues erscheint über Stream und Long-Polling. Nach jedem Verbinden wird der neueste Teil des Verlaufs vollständig geladen, sodass keine Nachricht, Änderung oder Löschung fehlt. Scheitert das Senden, bleibt der Text im Feld; erneutes Senden ergibt keine doppelte Nachricht.
  - Geladen werden zuerst 50 Nachrichten, ältere mit „Ältere laden“. Eine Nachricht hat höchstens 4000 Zeichen, je Person sind 40 Nachrichten und 120 Änderungen oder Reaktionen pro Minute möglich.
  - Nachrichten sind reiner Text. Adressen mit `http://`, `https://` oder `www.` werden zu Links, die in einem neuen Tab öffnen.
  - Der Chat gehört nicht zum Inhalt des Boards: Versionen, Kopien, Vorlagen und Exporte enthalten ihn nicht, das Wiederherstellen einer Version ändert ihn nicht. Im Papierkorb bleibt er erhalten, mit dem endgültigen Löschen des Boards verschwindet er.
  - Wird ein Konto gelöscht oder läuft ein Gastzugang ab, bleiben Nachrichten mit Namen erhalten wie Kommentare; Reaktionen und Lesestand der Person werden gelöscht.
  - Die Administration kann den Chat für die ganze Installation abschalten (REQ-ADMIN-010).
  - Der Chat ist mit der Tastatur bedienbar: Enter sendet, Umschalt+Enter beginnt eine Zeile, Esc beendet zuerst Antwort oder Bearbeitung. Neue Nachrichten werden Bildschirmlesern gemeldet.
  - Geändert in 4.56.7: Solange eine Nachricht gesendet wird, lassen sich Antwort und Bearbeitung weder wechseln noch beenden. Zu lange eingefügte Texte werden gemeldet.

### REQ-COLLAB-022 Hand heben
- **Seit:** 4.21.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Wer etwas sagen möchte, meldet sich, ohne die Runde zu unterbrechen.
- **Akzeptanzkriterien:**
  - Alle Teilnehmenden, auch Betrachter und Gäste, heben und senken ihre Hand über einen Knopf in der Kopfzeile. Wer einer Präsentation für alle folgt, findet ihn in der Leiste des Publikums.
  - Avatare von Personen mit gehobener Hand stehen vorn und zeigen ✋ mit dem Platz in der Reihenfolge des Meldens. Reihenfolge und Namen kommen vom Server.
  - Besitzer, Moderierende und wer gerade präsentiert sehen zusätzlich eine Liste der gehobenen Hände, auch während der Präsentation, und einen Hinweis, wenn sich jemand meldet.
  - Besitzer und Moderierende können einzelne oder alle Hände senken; der Server prüft das. Die betroffene Person erfährt davon.
  - Eine Hand gehört der Person und gilt in all ihren Fenstern. Sie entfällt beim Verlassen und beim Neuladen des Boards. Reißt nur die Verbindung ab, bleibt der Platz 30 Sekunden erhalten.
  - Wer später dazukommt, sieht bereits gehobene Hände. Gespeichert wird nichts.

### REQ-COLLAB-023 Bilder in Kommentaren
- **Seit:** 4.26.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Ein Bildschirmfoto erklärt oft schneller als Text, was gemeint ist.
- **Akzeptanzkriterien:**
  - Ein Beitrag fasst bis zu vier Bilder, mit oder ohne Text. Sie kommen über den Bild-Knopf, durch Einfügen aus der Zwischenablage oder durch Ziehen auf das Kommentarfenster dazu und lassen sich vor dem Senden entfernen.
  - Der Beitrag zeigt Vorschaubilder; ein Klick öffnet das Bild groß. In Listen, Aufgaben und Benachrichtigungen steht für ein Bild ohne Text „🖼️“.
  - Der Browser verkleinert große Bilder auf höchstens 1800 Pixel Kantenlänge und kodiert sie neu; Zusatzangaben wie der Aufnahmeort entfallen. GIFs bleiben unverändert, einschließlich ihrer Zusatzangaben. SVG wird vor dem Hochladen in ein Pixelbild umgewandelt.
  - Der Server nimmt PNG, JPEG, GIF und WebP bis 5 MB an, erkennt den Typ am Inhalt und prüft jedes Bild auf Schadsoftware (REQ-UPL-001). Je Board sind 500 Bilder und zusammen 250 MB möglich, je Gast 50 Bilder.
  - Anhängen darf, wer kommentieren darf, und nur selbst hochgeladene Bilder desselben Boards. Gäste nur, wenn die Administration es erlaubt (Standard: aus, REQ-ADMIN-010).
  - Ansehen darf ein Bild, wer den Kommentar sehen darf; vor dem Absenden nur die hochladende Person. In verborgenen Bereichen bleibt es verborgen.
  - Kopien eines Boards und Versionen enthalten die Bilder. Ein Import übernimmt sie nicht; Beiträge nur mit Bild entfallen dabei. Gesendete Bilder werden gelöscht, wenn seit sieben Tagen weder ein Kommentar noch eine Version darauf verweist. Nicht gesendete verschwinden beim Entfernen oder Schließen, spätestens nach einem Tag; je Person sind höchstens 20 zugleich möglich.
  - Geändert in 4.55.5: Scheitert das Hochladen, bleibt das Bild am Entwurf und lässt sich erneut senden. Lehnt der Server einen Beitrag ab, steht er mit Text und Anhängen wieder im Eingabefeld. Ein Beitrag fasst 5.000 Zeichen; längere werden abgelehnt statt still gekürzt. Fenster von vor dieser Version kürzen weiter, nennen es aber.

### REQ-COLLAB-024 Kommentar-Threads folgen
- **Seit:** 4.26.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Jede Person bestimmt selbst, welche Gespräche sie verfolgt.
- **Akzeptanzkriterien:**
  - Ohne eigene Angabe folgt einem Thread, wer darin geschrieben hat oder zuständig ist.
  - Die Glocke im Kommentarfenster schaltet das Folgen für diesen Thread ein oder aus, auch für Personen, die das Board nur ansehen dürfen. Die Angabe bleibt bestehen, auch wenn die Person später im Thread schreibt.
  - Im Kommentar-Panel lässt sich „Über alle neuen Kommentare benachrichtigen“ einschalten. Das gilt für alle Threads des Boards und meldet auch neue Kommentare. Die Angabe zu einem einzelnen Thread geht vor.
  - @Erwähnungen und Zuweisungen benachrichtigen immer, auch in Threads, denen man nicht folgt.
  - Benachrichtigt wird wie in REQ-COLLAB-010 (Glocke, sofort, E-Mail, Webhook). Neue Kommentare laufen beim Webhook unter „Antworten“. Kommentare in verborgenen Bereichen lösen nichts aus.
  - Die Angaben sind persönlich; andere sehen sie nicht. Sie werden gelöscht, wenn die Person aus den Mitgliedern des Boards entfernt wird. Ohne Zugriff auf das Board kommt in keinem Fall eine Benachrichtigung. Gäste erhalten keine Benachrichtigungen und können nicht folgen. Auf archivierten Boards bleiben die Angaben änderbar.

### REQ-COLLAB-025 Gelöschte Elemente wiederherstellen
- **Seit:** 4.27.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Versehentlich Gelöschtes lässt sich einzeln zurückholen, auch später, von anderen Personen und ohne das ganze Board auf eine frühere Version zu setzen.
- **Akzeptanzkriterien:**
  - Im Aktivitätsverlauf steht an gelöschten Elementen der Knopf „Wiederherstellen“, für alle, die das Board bearbeiten dürfen. Das Element kommt mit Inhalt, Autor und Reaktionen an seine alte Stelle zurück, und die Ansicht springt dorthin.
  - Verbindungen, die nur mit dem Element gelöscht wurden, kommen mit, sobald beide Enden wieder da sind.
  - Kommentare kann nur zurückholen, wer sie gelöscht hat, oder der Besitzer; Inhalte verborgener Bereiche nur, wer sie sehen darf. Private Elemente werden nicht aufbewahrt. Anonyme Beiträge bleiben anonym, die Notiz eines Gastes bleibt seine.
  - Es gelten die Regeln fürs Bearbeiten: kein Wiederherstellen auf archivierten Boards, bei gesperrtem Bearbeiten oder in einen verborgenen Bereich hinein.
  - Aufbewahrt wird so lange wie im Papierkorb (REQ-BOARD-009), höchstens 500 Elemente und 50 MB je Board; Freihandstriche entfallen zuerst, dann das Älteste. Leere neue Texte und Mindmap-Knoten werden nicht aufbewahrt. Dateianhänge und Kommentarbilder bleiben so lange erhalten. Kopien eines Boards enthalten Gelöschtes nicht.
  - Der Verlauf vermerkt „hat wiederhergestellt“. Vor 4.27.0 Gelöschtes und durch das Wiederherstellen einer Version Ersetztes ist nicht aufbewahrt.
  - Geändert in 4.55.2: Auch „Rückgängig“ stellt nach einem Neustart Autor, Reaktionen, Ticket und Abhängigkeiten wieder her.

### REQ-COLLAB-026 Board-Änderungen abonnieren
- **Seit:** 4.28.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Von Änderungen an einem Board erfahren, ohne es regelmäßig zu öffnen.
- **Akzeptanzkriterien:**
  - Das Panel „Aktivität“ bietet „Bei Änderungen an diesem Board benachrichtigen“ für alle mit Konto und Zugriff, auch zum bloßen Ansehen und auf archivierten Boards. Voreinstellung: aus. Niemand sonst erfährt davon. Gäste können nicht abonnieren.
  - Gemeldet werden Änderungen anderer seit dem letzten eigenen Besuch, nicht die eigenen und keine, während man im Board ist. Kommentare zählen nicht, sie haben ein eigenes Abo ([REQ-COLLAB-010](#req-collab-010-benachrichtigungen)).
  - Die Meldung kommt gebündelt: nach fünf Minuten Ruhe, spätestens gut 30 Minuten nach der ersten neuen Änderung. Solange sie ungelesen ist, wird sie aufgefrischt, statt dass weitere dazukommen. Wer das Board öffnet, hat sie gelesen.
  - Sie nennt das Board und bis zu drei Namen, aber keine Inhalte. Private Elemente lösen keine Meldung aus, anonyme Beiträge erscheinen als „Anonym“.
  - E-Mails dazu kommen je Board höchstens täglich; im Profil sind auch „höchstens stündlich“ und „nie“ wählbar. Ohne Mailserver, ohne öffentliche Adresse oder mit abgeschalteten E-Mails im Profil bleibt es bei der Glocke. Der eigene Webhook kennt das Ereignis ebenfalls.
  - Endet der Zugriff, endet das Abo. Ohne Zugriff kommt keine Meldung.

### REQ-COLLAB-027 Konferenz zum Board
- **Seit:** 4.35.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Alle am Board finden dieselbe Video- oder Audiokonferenz, ohne einen Link suchen zu müssen.
- **Akzeptanzkriterien:**
  - Besitzer und Mitbesitzer hinterlegen eine https-Adresse oder erzeugen einen Raum mit zufälligem Namen (160 Bit) auf dem Server der Administration. Ändern sie etwas, sehen es alle sofort, auch im Rückfall-Transport.
  - Der Knopf erscheint für alle mit Zugriff, auch Gäste, sobald eine Konferenz hinterlegt ist. Der Dialog nennt den Host.
  - Die Konferenz öffnet sich in einem neuen Tab. vibeboard lädt keine fremden Skripte oder Rahmen, übergibt keine Namen und gibt Kamera und Mikrofon nicht frei.
  - Die Adresse steht nicht in Kopien, Vorlagen, Exporten, Versionen, Einbettungen, der API oder dem Protokoll. Archivierte Boards zeigen sie, ändern lässt sie sich dort nicht.
  - Geändert in 4.56.8: Eine getippte Adresse bleibt stehen, wenn sich die Konferenz währenddessen ändert oder die Verbindung zurückkehrt.

### REQ-COLLAB-028 Töne bei Änderungen anderer
- **Seit:** 4.39.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Kurze Töne sagen, dass andere etwas angelegt oder gelöscht haben.
- **Akzeptanzkriterien:**
  - Einstellung „Töne, wenn andere etwas anlegen oder löschen“, je Browser, von Haus aus aus.
  - Höchstens ein Ton in 0,4 Sekunden, keiner für eigene Änderungen, beim Laden oder im Hintergrund. Die Töne erzeugt der Browser selbst.

### REQ-COLLAB-029 Reaktionen auf Kommentare und Emoji-Kürzel
- **Seit:** 4.41.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Zustimmen, ohne einen weiteren Beitrag zu schreiben.
- **Akzeptanzkriterien:**
  - Wer kommentieren darf, setzt und entfernt an jedem Beitrag Reaktionen aus derselben Auswahl wie im Board-Chat. Zahl und Namen sehen alle, die den Kommentar sehen. Reaktionen benachrichtigen niemanden.
  - Der Server setzt die Person selbst ein: Niemand reagiert für andere. Höchstens 200 Personen je Emoji. Im Inkognito-Modus gibt es keine Reaktionen, denn sie tragen einen Namen.
  - Kopien eines Boards übernehmen Reaktionen nicht.
  - „:“ und mindestens zwei Buchstaben am Wortanfang schlagen Emojis vor, in der Sprache der Oberfläche und mit den verbreiteten englischen Namen, in Kommentaren und im Chat. Uhrzeiten bleiben unverändert.

### REQ-COLLAB-030 @Alle
- **Seit:** 4.41.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Alle Beteiligten auf einen Kommentar hinweisen.
- **Akzeptanzkriterien:**
  - „@Alle“ steht in Kommentaren zur Wahl, wenn die Person das Board bearbeiten darf und ein Konto hat; während reservierter Werkzeuge nur für Moderierende.
  - Benachrichtigt werden Konten mit Zugriff, die den Kommentar sehen dürfen, nur in der Glocke: keine E-Mail, kein Webhook. Wer schon wegen einer Erwähnung oder Antwort eine Meldung bekommt, erhält keine zweite. Gäste erhalten keine.
  - Höchstens 5-mal je Person und 10-mal je Board und Stunde. Darüber wird der Kommentar gespeichert, und die Person erfährt, dass nicht alle benachrichtigt wurden.

### REQ-COLLAB-031 Labels für Kommentare
- **Seit:** 4.41.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Kommentare nach Art oder Dringlichkeit ordnen.
- **Akzeptanzkriterien:**
  - Nur der Besitzer legt Labels an, ändert, ordnet und löscht sie: höchstens 12, Name bis 30 Zeichen, eigene Farbe. Ohne Labels ist die Funktion aus.
  - Wer Kommentare erledigen darf, setzt höchstens eines je Kommentar, auch beim Anlegen. Der Kommentar trägt dann dessen Farbe, der Name steht im geöffneten Kommentar und im Panel. Das Panel „Kommentare“ filtert danach.
  - Wird ein Label gelöscht, verschwindet es von allen Kommentaren.
  - Labels gehören zu Kopien und zur JSON-Datei, nicht zu Kopien über einen Vorlagenlink. Das Wiederherstellen einer Version ändert die Liste nicht. Beim Import übernimmt sie nur der Besitzer. Einbettungen und die API zeigen sie nicht.

### REQ-COLLAB-032 Lange und wichtige Threads
- **Seit:** 4.41.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Das Ergebnis eines Threads auf einen Blick sehen und wichtige Threads im Auge behalten.
- **Akzeptanzkriterien:**
  - Wer Kommentare erledigen darf, kennzeichnet Beiträge als Entscheidung. Alle sehen, wer das war.
  - Threads ab drei Beiträgen lassen sich einklappen: Sichtbar bleiben der erste Beitrag und die letzte Entscheidung, ohne Entscheidung der letzte Beitrag. Erledigte Threads öffnen sich eingeklappt.
  - Angeheftete Threads stehen als kleine Karte offen neben ihrem Kommentar, höchstens 20 je Board. Beim Präsentieren erscheinen sie nicht.
  - Ein als ungelesen gemerkter Thread trägt einen roten Punkt und lässt sich im Panel filtern, bis man ihn öffnet.
  - Anheften und Merken sind persönlich, gelten auf allen Geräten, gehen auch mit bloßem Ansehen und auf archivierten Boards, aber nicht als Gast. Sie enden mit der Mitgliedschaft, dem Board oder dem Konto.

### REQ-COLLAB-033 Erwähnung in Elementen
- **Seit:** 4.41.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** @Name in einer Notiz, einem Text oder einer Form sagt der Person Bescheid.
- **Akzeptanzkriterien:**
  - Gemeldet wird, wenn das Element 15 Sekunden ruht, spätestens nach zwei Minuten, und nur, wer in dieser Zeit neu dazukam. Dieselbe Person wird am selben Element höchstens einmal am Tag benachrichtigt, je schreibender Person gehen höchstens 60 Meldungen pro Stunde hinaus. Gleichzeitig warten höchstens 50 Elemente je Person und 300 je Board; was darüber hinausgeht, meldet nichts.
  - Nur Konten mit Zugriff auf das Board, die das Element zu diesem Zeitpunkt sehen dürfen, erfahren davon. Private und anonyme Beiträge sowie Änderungen im Inkognito-Modus melden nichts.
  - Passt der Name auf mehrere Personen, geht keine Meldung hinaus. Eingefügte und kopierte Elemente melden nichts.

### REQ-COLLAB-034 Sprachnachrichten in Kommentaren
- **Seit:** 4.47.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Manches ist schneller gesagt als geschrieben.
- **Akzeptanzkriterien:**
  - Die Administration muss sie einschalten (Standard: aus) und legt die Höchstdauer fest (10 bis 300 Sekunden, Standard 120). Beim Abschalten bleiben vorhandene hörbar.
  - Der Dialog weist auf personenbezogene Daten hin. Das Mikrofon geht erst mit „Aufnahme starten“ an und mit dem Ende oder dem Schließen des Dialogs wieder aus.
  - Ein Beitrag fasst eine Aufnahme, mit oder ohne Text. Vor dem Senden lässt sie sich anhören und verwerfen. Scheitert das Senden, bleibt sie erhalten; an zwei Beiträge gelangt sie nie.
  - Aufnehmen darf, wer kommentieren darf und ein Konto hat, Gäste nicht. Abspielen darf, wer den Kommentar sehen darf; vor dem Absenden nur die aufnehmende Person. Im Inkognito-Modus ist das Aufnehmen gesperrt.
  - Der Server erkennt das Format am Inhalt, begrenzt die Größe passend zur Höchstdauer und prüft auf Schadsoftware. Am Beitrag stehen nur Kennung und Dauer.
  - Ist der Kommentar gelöscht, kann niemand mehr die Aufnahme abrufen. Für Kopien, Versionen, Speicherkontingent und endgültiges Löschen gelten die Regeln für Bilder in Kommentaren (REQ-COLLAB-023).
  - Eine Umschrift in Text gibt es nicht. Die API meldet nur, dass ein Beitrag eine Sprachnachricht hat.
  - Geändert in 4.55.5: Scheitert das Hochladen, bleibt die Aufnahme am Entwurf und lässt sich erneut senden oder als Datei herunterladen. Eine laufende Aufnahme verwirft der Dialog nur nach Rückfrage. Wird der Kommentar inzwischen gelöscht, lässt sich die Aufnahme noch herunterladen.

### REQ-COLLAB-035 Kamerabild im Rundgang
- **Seit:** 4.55.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Wer einen Rundgang aufzeichnet, kann dabei zu sehen sein.
- **Akzeptanzkriterien:**
  - Die Administration muss Kamerabilder einschalten (Standard: aus, auch nach dem Update). Beim Abschalten bleiben vorhandene abspielbar.
  - Die Kamera ist bei jeder Aufnahme zunächst abgewählt. Erst nach der Wahl geht sie an, mit Vorschau und Hinweis auf personenbezogene Daten. Aufgenommen wird erst nach „Aufnahme starten“.
  - Während der Aufnahme stehen „Kamera an“ und das eigene Bild rot umrandet auf dem Bildschirm. Die Kamera geht aus beim Beenden, Verwerfen, Abwählen, Schließen des Dialogs, bei Fehlern, beim Verlassen der Seite und beim Sperren wegen Untätigkeit.
  - Wird die Kamera getrennt oder die größte Größe erreicht, hält die Aufnahme an und wird erst nach einem Klick gespeichert.
  - Beim Abspielen liegt das Bild klein über dem Board, lässt sich mit Maus, Finger und Pfeiltasten verschieben und ausblenden; der Ton läuft weiter. Bild, Ton, Ansicht und Zeiger bleiben zusammen, auch nach dem Springen und bei anderer Geschwindigkeit.
  - Aufnehmen und abspielen dürfen dieselben Personen wie bei Rundgängen ohne Kamerabild, auch Gäste mit der Rolle „Kommentieren“. Im Inkognito-Modus ist das Speichern gesperrt.
  - Der Server nimmt nur WebM mit VP8 und Opus an, erkennt das am Inhalt, begrenzt Dauer und Größe (4 MB je Minute zuzüglich 4 MB, höchstens 80 MB, auch nach dem Neuverpacken), prüft auf Schadsoftware und speichert nur Bild- und Tonpakete ohne weitere Angaben aus der Datei. Es zählt zum Speicherkontingent. Browser ohne Aufnahme in diesem Format bieten die Kamera nicht an.
  - Ist die Einstellung aus, kommt auch als Tonspur kein Bild an: Der Server nimmt dort nur Dateien an, deren sämtliche Spuren Ton sind (WebM, Ogg, MP4), und lehnt Unklares ab.
  - Zugleich laufen höchstens zwei Uploads mit Kamerabild, je Person und für alle Gäste eines Boards zusammen einer, mit mindestens 160 KB/s; wer keinen Platz bekommt, wartet bis zu 45 Sekunden. Wie viele Pakete eine Datei haben darf, hängt von ihrer Dauer ab ([REQ-SEC-009](11-sicherheit.md)).
  - Liefert der Browser weder Bild noch Ton, fragt er nach, statt still ohne beides zu speichern. Scheitert das Speichern, lässt sich die Aufnahme noch einmal senden, ohne doppelt zu entstehen, oder als Datei herunterladen; auch eine abgelaufene Anmeldung verwirft sie nicht. Lehnt ein Webserver vor vibeboard die Größe ab oder ist die Verbindung zu langsam, sagt die Meldung das. Ist die gespeicherte Aufnahme inzwischen gelöscht, legt ein erneutes Senden sie neu an.
  - Ausgeliefert wird in Teilbereichen; für jeden gelten die Rechte neu.
  - Wer zugesehen hat, wird nicht festgehalten.

### REQ-COLLAB-036 Rundgang kürzen
- **Seit:** 4.55.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Versprecher am Anfang und Leerlauf am Ende entfernen, ohne neu aufzunehmen.
- **Akzeptanzkriterien:**
  - Kürzen dürfen die aufzeichnende Person und der Besitzer. Anfang und Ende werden beim Abspielen an der gezeigten Stelle gesetzt; vor dem Kürzen sagt eine Rückfrage, dass es endgültig ist. Mindestens eine Sekunde bleibt.
  - Der Server schneidet selbst und ersetzt die alte Fassung: Ansicht, Zeiger, Laser, Ton und Kamerabild außerhalb des gewählten Teils sind für niemanden mehr abrufbar. Bild und Ton werden dabei nicht umgerechnet, eine andere Aufnahme lässt sich nicht unterschieben.
  - Das Kamerabild kann am neuen Anfang kurz stillstehen, bis das nächste vollständige Bild kommt. Dieses Bild stammt immer aus dem gewählten Teil. Gibt es darin keines, lehnt der Server das Kürzen ab und nennt den Grund.
  - Kürzen zwei Personen zugleich, gilt nur eines. Läuft die Aufzeichnung gerade bei anderen, endet die Wiedergabe mit einem Hinweis. In der Liste steht „gekürzt“.
  - Aufnahmen in anderen Formaten (Ogg, MP4 aus einigen Browsern) oder mit ungewohntem Aufbau lassen sich nicht kürzen; der Knopf fehlt dort. Ein bloßes Ausblenden gibt es nicht.
  - Auf archivierten Boards und im Inkognito-Modus ist das Kürzen gesperrt.
  - Unter Aufbewahrung ([REQ-ADMIN-030](10-administration.md)) bleibt jede frühere Fassung zurück und ist nur über den Export erreichbar. In Sicherungen der Datenbank steht die alte Fassung, bis diese gelöscht werden.
