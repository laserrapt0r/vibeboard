# 08 – Board-Übersicht, Teilen und Rechte

### REQ-BOARD-001 Board-Übersicht
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - „Meine Boards“ und „Mit mir geteilt“ mit Vorschaubild, Name, letzter Änderung, Anzahl Elemente, Personen online, Freigabe und Mitgliederzahl.
  - Suche, Sortierung (zuletzt bearbeitet, zuletzt erstellt, Name), Aktualisierung alle 30 Sekunden.
  - Aktionen: öffnen, teilen, umbenennen (ab Bearbeiter), duplizieren (Kopie gehört der duplizierenden Person), Link kopieren, löschen (nur Besitzer, mit Rückfrage), Board verlassen (Mitglieder, mit Rückfrage).
  - Geändert in 3.8.0: Die Startseite gliedert sich nach der Navigation links: „+ Neues Board“ (leeres Board, häufige Vorlagen, alle Vorlagen), „Start“ (einklappbare Vorlagenleiste, Hinweis auf fällige Aufgaben, zuletzt bearbeitete Boards), „Meine Aufgaben“ (eigene Seite mit Filtern), Boards, Ordner und Teams. Rechts erscheint nur die gewählte Ansicht; beim Suchen die Suchergebnisse. Die gewählte Ansicht bleibt gespeichert, `/#aufgaben` öffnet die Aufgaben.
  - Geändert in 3.7.2: Die Navigation steht als eigene Spalte links oben (beim Scrollen sichtbar), auf schmalen Bildschirmen als Leiste oben.
  - Geändert in 3.7.0: Navigation links mit „Alle Boards“, „Meine Boards“, „Mit mir geteilt“, eigenen Ordnern und Teams ([REQ-BOARD-007](#req-board-007-teams-und-ordner)); Board-Karten zeigen Team und Ordner; Glocke für Benachrichtigungen. Die zuletzt gewählte Ansicht bleibt erhalten.
  - Geändert in 3.2.0: Beim Duplizieren werden private Elemente anderer Personen nicht mitkopiert ([REQ-COLLAB-009](04-zusammenarbeit.md)). Die Übersicht zeigt zusätzlich „Meine Aufgaben“ ([REQ-PROJ-002](16-projektarbeit.md)).
  - Geändert in 4.16.0: Duplizieren, In Ordner verschieben und Löschen gehen auch im geöffneten Board über das Boardmenü, mit denselben Rechten.
  - Geändert in 4.22.0: Neue Ansichten „Favoriten“ ([REQ-BOARD-014](#req-board-014-favoriten)) und „Archiv“ ([REQ-BOARD-016](#req-board-016-board-archivieren)); archivierte Boards erscheinen nur dort. Die Karten zeigen die Schlagwörter des Boards, Suche und Filterleiste berücksichtigen sie ([REQ-BOARD-015](#req-board-015-schlagwörter-am-board)).
  - Geändert in 4.22.0: „Duplizieren“ fehlt, wenn der Besitzer das Kopieren eingeschränkt hat ([REQ-BOARD-019](#req-board-019-kopieren-und-exportieren-einschränken)). Boards hinter einem noch nicht eingegebenen Kennwort erscheinen nicht.
  - Geändert in 4.27.0: Das Suchfeld findet auch Inhalte der Boards ([REQ-BOARD-020](#req-board-020-suche-in-board-inhalten)).
  - Geändert in 4.40.0: Mehrere Boards lassen sich gemeinsam ordnen ([REQ-BOARD-024](#req-board-024-mehrere-boards-gemeinsam-ordnen)). Dazu kommen eine Listenansicht und die Sortierung nach dem letzten Besuch ([REQ-BOARD-025](#req-board-025-liste-und-sortierung)) sowie Beschreibung, Symbol und Status ([REQ-BOARD-026](#req-board-026-beschreibung-symbol-und-status)).
  - Geändert in 4.55.3: Gewöhnliche Boards lassen sich weiter sofort duplizieren. Ab 5000 Elementen oder 20 MB samt Dateien wartet die Kopie, bis einer von zwei Plätzen frei ist.
  - Geändert in 4.55.5: Scheitert ein Abruf, bleiben Boards, Aufgaben, Einladungen und Papierkorb stehen, wie sie waren. War noch nichts geladen, steht die Meldung mit „Erneut versuchen“ an der Stelle der Liste. „Meine Aufgaben“ zeigt mehr als 200 Einträge über „Weitere anzeigen“. Der Wechsel zu Start, Aufgaben, Papierkorb oder einem Arbeitsbereich leert das Suchfeld.

### REQ-BOARD-002 Besitz und Rollen
- **Seit:** 2.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Rollen je Board: Besitzer, Bearbeiter, Betrachter. Administratoren haben Besitzerrechte auf allen Boards.
- **Akzeptanzkriterien:**
  - Betrachter: Board live sehen, abstimmen, Reaktionen, Laserpointer; keine Änderungen (vom Server erzwungen).
  - Bearbeiter: zusätzlich alle Inhalte ändern und umbenennen.
  - Besitzer: zusätzlich teilen, Freigabe ändern, Mitglieder verwalten, löschen.
  - Rechteänderungen wirken sofort: offene Verbindungen der betroffenen Person werden neu aufgebaut.
  - Geändert in 3.7.0 – Rolle „Kommentieren“ zwischen Betrachter und Bearbeiter: wie Betrachter, zusätzlich Kommentare schreiben, beantworten, erledigen und zuweisen sowie Rundgänge aufzeichnen. Wählbar für Mitglieder, für die Link-Freigabe und für Teams. Gilt aus mehreren Quellen eine Rolle (Mitgliedschaft, Team, Link), zählt die höchste. Im Board steht die eigene Rolle als Hinweis neben dem Namen.
  - Geändert in 4.15.0: Wer nicht bearbeiten darf, bekommt beim Doppelklick oder einer Werkzeugtaste einmal je Seite einen Hinweis, was die eigene Rolle kann; Gäste einen eigenen Wortlaut.
  - Geändert in 4.20.0: Der Besitzer kann das Board an eine andere Person übertragen ([REQ-BOARD-012](#req-board-012-besitz-übertragen)); wer keinen oder zu wenig Zugriff hat, kann ihn anfragen ([REQ-BOARD-013](#req-board-013-zugriff-anfragen)).
  - Geändert in 4.29.0: Dazu kommt „Mitbesitzer“ ([REQ-BOARD-021](#req-board-021-mitbesitzer)).
  - Geändert in 4.56.6: „Aus meiner Liste entfernen“ fehlt bei Boards aus einem Arbeitsbereich, dort bliebe es wirkungslos. Die Rückfrage beim Verlassen sagt, wenn das Board über Team oder Arbeitsbereich erreichbar bleibt.

### REQ-BOARD-003 Teilen mit Personen
- **Seit:** 2.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Einladen per Benutzername oder E-Mail mit Vorschlagsliste (nur aktive, bestätigte Konten; ohne Anzeige fremder E-Mail-Adressen).
  - Geändert in 4.0.0: Eine Suche über alle Konten gibt es nicht mehr (`/api/users/search` entfällt). Eingeladen wird
    - über die vollständige E-Mail-Adresse (genauer Abgleich, höchstens 150 Versuche je Stunde und Person; gibt es kein Konto, wird das gemeldet – seit 4.2.0 mit dem Angebot einer Einladung, [REQ-BOARD-010](#req-board-010-einladung-an-adressen-ohne-konto)) oder
    - aus der Liste der Personen, mit denen die einladende Person ein Team teilt (Name, Farbe und gemeinsame Teams; ohne E-Mail-Adressen). Der Server prüft das gemeinsame Team.
  - Geändert in 4.0.0: Die Mitgliederliste zeigt Namen; E-Mail-Adressen nur dem Besitzer (Namen sind nicht eindeutig) – außer bei Personen, die er aus einem Team kennt, in dem er nicht verwaltet (wie in der Team-Ansicht).
  - Optional Einladungs-Mail mit Link zum Board.
  - Rolle ändern und entfernen; Fehler werden angezeigt, die Auswahl springt dann zurück.
  - Geändert in 4.12.0: Wer schon Mitglied ist, erhält keine zweite Einladung. Mit gleicher Rolle ändert sich nichts, mit anderer wird nur die Rolle geändert und das gemeldet.
  - Geändert in 4.15.0: Einladungen legen immer eine Benachrichtigung an. Ohne Mailserver entfällt das Häkchen „Per E-Mail benachrichtigen“, Dialog und Meldung sagen, dass der Link selbst weitergegeben werden muss. Die Grenze liegt bei 150 Versuchen je Stunde.
  - Geändert in 4.22.0: Erlaubt es der Besitzer, laden auch Bearbeitende ein und ändern Rollen ([REQ-BOARD-018](#req-board-018-bearbeitende-verwalten-teilnehmende)).
  - Geändert in 4.29.0: Die Administration legt die vorgeschlagene Rolle fest ([REQ-ADMIN-017](10-administration.md)); sie gilt auch, wenn eine Anfrage keine oder eine unbekannte Rolle nennt.
  - Geändert in 4.56.5: Rolle und Haken für die E-Mail bleiben für die nächste Einladung gewählt. Gerade erstellte Gast-, Vorlagen- und Einbettungslinks bleiben dabei sichtbar.

### REQ-BOARD-004 Freigabe per Link
- **Seit:** 2.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Stufen: nur eingeladene Personen, alle angemeldeten Nutzer mit dem Link dürfen ansehen, … dürfen bearbeiten.
  - Geändert in 3.7.0: zusätzlich „… dürfen kommentieren“. Gäste ([REQ-BOARD-006](#req-board-006-gastzugang-per-link)) erhalten über die Link-Freigabe keinen Zugriff.
  - Über einen Link geöffnete Boards erscheinen unter „Mit mir geteilt“, solange die Freigabe besteht.
  - Geändert in 4.16.0: Der Teilen-Dialog meldet „Zugriff geändert“. Die Administration zeigt dieselbe Einstellung in der Spalte „Zugriff“.
  - Geändert in 4.22.0: Die Freigabe lässt sich mit einem Kennwort schützen ([REQ-BOARD-017](#req-board-017-kennwort-für-links)).
  - Geändert in 4.29.0: Die Administration kann die höchste Stufe und eine Frist für ungenutzte Freigaben festlegen ([REQ-ADMIN-017](10-administration.md)). Nicht erlaubte Stufen bietet der Teilen-Dialog nicht an, die Frist nennt er.

### REQ-BOARD-005 Speicherung
- **Seit:** 1.0.0, geändert in 2.0.0 (PostgreSQL) · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Jedes Element ist ein eigener Datensatz; Änderungen werden spätestens etwa eine Sekunde nach der letzten Änderung gespeichert.
  - Beim Beenden des Servers werden ausstehende Änderungen gespeichert.
  - Ein fehlerhaftes Element verhindert nicht das Speichern der übrigen.
  - Ein gelöschtes Board kann nicht durch gleichzeitig eintreffende Änderungen wieder entstehen.
  - Geändert in 4.55.3: Geladene Boards belegen zusammen höchstens einen einstellbaren Teil des Arbeitsspeichers (`BOARD_CACHE_MB`). Darüber gehen gespeicherte, gerade ungenutzte Boards früher aus dem Speicher und werden beim nächsten Öffnen neu geladen.

### REQ-BOARD-006 Gastzugang per Link
- **Seit:** 3.7.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Externe Personen ohne Konto sehen oder kommentieren ein einzelnes Board – befristet und widerrufbar.
- **Akzeptanzkriterien:**
  - Standardmäßig abgeschaltet; ein Admin schaltet den Gastzugang ein und legt die längste Gültigkeit fest ([REQ-ADMIN-010](10-administration.md)).
  - Der Besitzer erstellt im Teilen-Dialog Gastlinks mit Rolle („ansehen“ oder „kommentieren“), Laufzeit (1–30 Tage, höchstens bis zur Grenze der Administration) und Bezeichnung. Der Link wird nur einmal angezeigt; gespeichert wird nur sein Hash. Die Liste zeigt Rolle, Ablauf und Zahl der Gäste; „Sperren“ beendet ihn sofort.
  - Beitritt unter `/g/<Link>`: Board-Name, Rolle und Ablauf werden angezeigt; der Gast gibt einen Namen an und bestätigt den Datenschutzhinweis. Angemeldete Personen werden auf eine direkte Einladung verwiesen.
  - Gäste sehen nur dieses eine Board: keine Startseite, keine anderen Boards (auch nicht per Link-Freigabe), keine Aufgaben, Benachrichtigungen, Teams, Profil- oder Administrationsfunktionen – der Server lehnt alle anderen Schnittstellen ab. Sie erscheinen für andere als „Name (Gast)“.
  - Sperren oder Ablaufen des Links löscht die Gastzugänge samt Sitzungen; verbundene Gäste werden sofort getrennt. Abgeschaltet der Gastzugang, werden alle Links gesperrt. Beiträge der Gäste bleiben mit ihrem Namen erhalten.
  - Anmelden mit Benutzername/Kennwort ist für Gastzugänge nicht möglich; Benutzernamen „gast-…“ sind reserviert. Gäste erscheinen nicht in der Benutzerverwaltung.
  - Missbrauchsschutz: Ratenbegrenzung für Beitritt und Linkerstellung, höchstens 100 Gäste je Link. Abgelaufene Gastzugänge werden spätestens nach einer Minute entfernt und getrennt. Gastlink-Tokens erscheinen nicht im Protokoll.
  - Geändert in 4.11.5: Abgeschnittene Gastlinks und beendete Gastzugänge führen zur Seite „Link nicht gültig“, nicht zur Anmeldung. Gäste haben kein Profilmenü.
  - Geändert in 4.16.0: Gastlinks gibt es zusätzlich mit der Stufe „Beiträge“, siehe [REQ-BOARD-011](#req-board-011-gaststufe-beiträge).
  - Geändert in 4.15.0: Der Beitritt ist auf 300 je Link in 10 Minuten begrenzt, je Adresse zählen nur Fehlversuche (20 in 10 Minuten). Die Beitrittsseite erlaubt 600 Abrufe je Adresse in 10 Minuten.
  - Geändert in 4.22.0: Jeder Gastlink kann ein Kennwort haben. Die Beitrittsseite nennt dann den Namen des Boards nicht ([REQ-BOARD-017](#req-board-017-kennwort-für-links)).
  - Geändert in 4.55.1: Zu welchem Team ein Board gehört, erfahren nur Mitglieder des Teams und der Besitzer, auch in der Übersicht und im Feed.
  - Geändert in 4.55.2: Wechselt ein Gast zu einem anderen Gastlink, entfällt sein bisheriger Zugang erst, wenn der Beitritt gelungen ist. Die Höchstzahl je Link gilt auch bei gleichzeitigen Beitritten.
  - Geändert in 4.56.4: Gastlinks gelten nur, solange die Person, die sie erstellt hat, Besitzer oder Mitbesitzer ist. Wird sie entfernt, herabgestuft oder gelöscht, enden sie endgültig. Ist ihr Konto gesperrt, ruhen sie, bis es wieder aktiv ist. Gäste darüber werden in jedem dieser Fälle sofort abgemeldet. Überträgt sie den Besitz, gehen sie auf die neue Person über; war ihr Konto da schon gesperrt, enden sie ([REQ-BOARD-012](#req-board-012-besitz-übertragen)).

### REQ-BOARD-007 Teams und Ordner
- **Seit:** 3.7.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Boards in gemeinsamen Bereichen ablegen und Rechte für ganze Teams vergeben.
- **Akzeptanzkriterien:**
  - Teams anlegen dürfen alle angemeldeten Benutzer oder – je nach Administration – nur Admins. Wer ein Team anlegt, verwaltet es.
  - Team-Verwaltende fügen Mitglieder per Benutzername oder E-Mail hinzu, ändern Rollen (Mitglied/Verwaltung), entfernen Mitglieder, benennen um und löschen das Team. Ein Team behält immer mindestens eine verwaltende Person (auch bei gleichzeitigen Änderungen); bestehende Mitglieder werden beim erneuten Hinzufügen nicht umgestuft. Mitglieder können austreten.
  - Der Besitzer ordnet ein Board im Teilen-Dialog einem eigenen Team zu und wählt die Rolle für alle Mitglieder (bearbeiten, kommentieren, ansehen). Änderungen wirken sofort; beim Austritt endet der Zugriff.
  - Ordner: persönliche Ordner (nur für die eigene Person sichtbar, für alle zugänglichen Boards) und Ordner im Team (für alle Mitglieder, nur für Boards des Teams). Je Bereich liegt ein Board in höchstens einem Ordner. Ordner lassen sich umbenennen und löschen; die Boards bleiben erhalten.
  - Startseite: Team-Ansicht mit Mitgliederverwaltung, „Ordner anlegen“ und Ordnern als Filter („Alle“, Ordner, „Ohne Ordner“); Board-Menü „In Ordner verschieben …“.
  - Wird ein Team gelöscht, bleiben die Boards beim Besitzer, sind aber nicht mehr für das Team freigegeben.
  - Geändert in 4.0.0: Mitglieder werden nicht mehr direkt hinzugefügt, sondern eingeladen und müssen annehmen ([REQ-BOARD-008](#req-board-008-einladungen-in-teams)).
  - Geändert in 4.12.0: Dürfen nur Administratoren Teams anlegen, zeigt die Übersicht allen anderen kein „+“ mehr.
  - Geändert in 4.36.0: Mitglied wird man auch über einen Einladungslink ([REQ-BOARD-023](#req-board-023-einladungslink-für-teams)) oder die Domain der eigenen Adresse ([REQ-ADMIN-021](10-administration.md)). Das Ausscheiden aus einem Team wird vermerkt, solange Team und Konto bestehen.
  - Geändert in 4.40.0: Ordner lassen sich samt Boards duplizieren ([REQ-BOARD-029](#req-board-029-ordner-samt-boards-duplizieren)).
  - Geändert in 4.46.0: Dazu kommt die Rolle „Extern“ ([REQ-BOARD-031](#req-board-031-externe-teammitglieder)).
  - Geändert in 4.52.0: Teams können Mitglied eines Arbeitsbereichs sein ([REQ-BOARD-036](#req-board-036-arbeitsbereiche)). Mit dem Austritt aus dem Team endet auch dieser Zugriff.
  - Geändert in 4.55.5: Lehnt der Server eine Team-Freigabe ab, zeigt der Teilen-Dialog wieder die gültige.
  - Geändert in 4.56.6: Wer dem zugeordneten Team nicht angehört, kann dessen Rolle nicht ändern; die Auswahl ist gesperrt und nennt den Grund. Gleiches gilt für Personen, die dort extern sind. Die Administration kann sie immer ändern.

### REQ-BOARD-008 Einladungen in Teams
- **Seit:** 4.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Niemand wird ohne Zustimmung Mitglied eines Teams. Ersetzt das direkte Hinzufügen aus [REQ-BOARD-007](#req-board-007-teams-und-ordner).
- **Akzeptanzkriterien:**
  - Team-Verwaltende laden über die vollständige E-Mail-Adresse ein und wählen die Rolle (Mitglied/Verwaltung). Ratenbegrenzung gegen das Ausprobieren von Adressen.
  - Geändert in 4.2.0: Auch Adressen ohne Konto lassen sich einladen ([REQ-BOARD-010](#req-board-010-einladung-an-adressen-ohne-konto)).
  - Die eingeladene Person erhält eine Benachrichtigung (Glocke, live und – sofern nicht abgeschaltet – per E-Mail) und sieht die Einladung auf der Startseite mit „Annehmen“ und „Ablehnen“; in der Navigation zählt ein Eintrag „Einladungen“ die offenen Einladungen.
  - Erst mit der Annahme wird die Person Mitglied mit der eingeladenen Rolle; Ablehnen entfernt die Einladung. Die zugehörige Benachrichtigung gilt danach als gelesen.
  - Team-Verwaltende sehen offene Einladungen (Name, E-Mail-Adresse, Rolle, Zeitpunkt) und können sie zurückziehen; die Benachrichtigung der eingeladenen Person verschwindet dann. Doppelte Einladungen und Einladungen bereits vorhandener Mitglieder werden abgelehnt.
  - Mitglieder sehen die E-Mail-Adressen anderer Mitglieder nicht, Team-Verwaltende schon (zur Unterscheidung gleichnamiger Personen).
  - Wird ein Team oder ein Konto gelöscht, verschwinden auch die Einladungen.
  - Geändert in 4.36.0: Daneben gibt es den Einladungslink, der ebenfalls eine ausdrückliche Bestätigung verlangt. Ausnahme ist die Zuordnung nach Domain durch die Administration: Sie wirkt ohne Zustimmung, austreten geht jederzeit. Wird eine Person entfernt, verfällt ihre offene Einladung. Eine angenommene Einladung hebt den Vermerk über das Ausscheiden auf.
  - Geändert in 4.55.1: Eine Einladung gilt nur, solange die einladende Person das Team verwaltet und ihr Konto aktiv ist.
  - Geändert in 4.56.5: Ohne Mailserver bietet der Dialog keine Einladung per E-Mail an.
  - Geändert in 4.56.6: Rolle, angefangene Eingaben und ein gerade erstellter Einladungslink bleiben im Teamdialog stehen, wenn eine Einladung verschickt oder etwas geändert wird.

### REQ-BOARD-009 Papierkorb
- **Seit:** 4.1.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Löschen legt ein Board in den Papierkorb: Es ist sofort für alle unzugänglich (offene Verbindungen werden getrennt) und erscheint in keiner Liste mehr.
  - Der Besitzer sieht seine gelöschten Boards unter „Papierkorb“ mit Restlaufzeit, kann sie wiederherstellen (auch per „Rückgängig“ direkt nach dem Löschen) oder endgültig löschen.
  - Nach Ablauf der Frist (Standard 30 Tage, einstellbar 1–365) werden sie automatisch endgültig gelöscht.
  - Löschen, Wiederherstellen und endgültiges Löschen erscheinen im Sicherheitsprotokoll.
  - Geändert in 4.3.0: Der Papierkorb zeigt das Vorschaubild des Boards; nur für Besitzer und Administration abrufbar.
  - Geändert in 4.12.0: Boards lassen sich einzeln oder mit „Alle auswählen“ markieren und gemeinsam wiederherstellen oder nach einer Rückfrage endgültig löschen. Scheitert ein Board, bleibt es markiert, und die Meldung nennt die Anzahl.
  - Geändert in 4.22.0: Ein archiviertes Board ist nach dem Wiederherstellen aus dem Papierkorb weiter archiviert ([REQ-BOARD-016](#req-board-016-board-archivieren)).
  - Geändert in 4.27.0: Die Frist gilt auch für einzelne gelöschte Elemente ([REQ-COLLAB-025](04-zusammenarbeit.md)).
  - Geändert in 4.50.0: Unter Aufbewahrung ([REQ-ADMIN-030](10-administration.md)) endet die Frist nicht, und endgültiges Löschen ist nicht möglich. Der Papierkorb zeigt dann keine Restlaufzeit.
  - Geändert in 4.55.7: Lassen sich die letzten Änderungen gerade nicht speichern, bleibt das Board offen, und eine Meldung sagt es. Sonst fehlten sie nach dem Wiederherstellen.
  - Geändert in 4.56.2: Wer ein Board zurückholt, während abgelaufene Boards gelöscht werden oder ein anderes Fenster es endgültig löscht, behält es. War es schon gelöscht, sagt das eine Meldung.
  - Geändert in 4.56.3: Auch das endgültige Löschen nach Ablauf der Frist und mit dem Konto steht je Board im Sicherheitsprotokoll, mit dem Grund.
  - Geändert in 4.69.0: Ein Board kann auch durch das Aufräumen unbenutzter Boards in den Papierkorb kommen, wenn die Administration das so einstellt ([REQ-BOARD-037](#req-board-037-unbenutzte-boards-aufräumen)). Die Frist beginnt dann an diesem Tag.

### REQ-BOARD-010 Einladung an Adressen ohne Konto
- **Seit:** 4.2.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Boards und Teams lassen sich auch mit Personen teilen, die noch kein Konto haben.
- **Akzeptanzkriterien:**
  - Gibt es zur eingegebenen Adresse kein Konto, erscheint zuerst ein Hinweis mit der Frage, ob eine Einladung verschickt werden soll. Ohne Bestätigung geht keine E-Mail hinaus.
  - Die Einladungsmail nennt, wer das Board „xy“ teilen möchte (bzw. in welches Team eingeladen wird), und führt über einen Link zur Registrierung; Sprache: die der einladenden Person. Die Einladung gilt 30 Tage.
  - Die Registrierung über den Link zeigt die Einladung, füllt die Adresse vor und braucht keine zweite Bestätigung (der Link beweist den Zugriff auf das Postfach). Danach ist die Person angemeldet und das Board mit der gewählten Rolle geteilt bzw. sie ist Mitglied des Teams. Nur der Link gilt als Annahme einer Team-Einladung.
  - Registriert sich die Person ohne den Link oder wird die Adresse später bestätigt (auch bei geänderter Adresse oder vom Admin angelegtem Konto, spätestens bei der Anmeldung), wird die Einladung ebenfalls eingelöst: Boards sind geteilt, Teams erscheinen als normale Einladung zum Annehmen.
  - Die Regeln der Registrierung gelten: Keine Einladung, wenn sie geschlossen ist oder der Mailversand fehlt; gesperrte und Wegwerf-Adressen werden abgelehnt; bei „mit Freigabe“ muss ein Admin das Konto danach freischalten.
  - Besitzer bzw. Team-Verwaltende sehen offene Einladungen und können sie zurückziehen. Erneutes Einladen erzeugt einen neuen Link. Grenzen: 20 Einladungen je Stunde und Person, 5 je Tag und Adresse.
  - Geändert in 4.55.1: Eine Einladung gilt nur, solange die einladende Person das Board oder Team verwalten darf und ihr Konto aktiv ist. Das Token steht beim Abrufen der Einladung nicht mehr in der Adresse der Anfrage.
  - Geändert in 4.55.5: Scheitert das Verschicken einer erneuten Einladung, gilt die frühere mit ihrem Link weiter.
  - Geändert in 4.56.2: Mit dem Konto der einladenden Person verschwinden auch ihre Einladungen an Adressen ohne Konto. Frühere räumt der Server auf.
  - Geändert in 4.56.3: Entstehen Konten nur über einen Anmeldedienst, führt die Einladung zur Anmeldung statt zur geschlossenen Registrierung. Legt auch der Dienst keine Konten an, geht keine Einladung hinaus. Das gilt auch, wenn nur SCIM Konten anlegt, und ebenso für Teams; dort nimmt die Person die Einladung nach der Anmeldung an.

### REQ-BOARD-011 Gaststufe „Beiträge“
- **Seit:** 4.16.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Gäste eines Workshops ergänzen eigene Notizen, ohne bearbeiten zu dürfen.
- **Akzeptanzkriterien:**
  - Die Stufe (`contributor`) gibt es nur für Gastlinks. Sie ist in der Administration abschaltbar, Standard ist aus ([REQ-ADMIN-010](10-administration.md)). Abschalten verlangt eine Bestätigung, sperrt die Links dieser Stufe und meldet ihre Gäste sofort ab; andere Gastlinks bleiben.
  - Gäste dürfen kommentieren, antworten, eigene Kommentare löschen und abstimmen, dazu Notizen anlegen und eigene Notizen bearbeiten, verschieben und löschen. Mehr nicht: keine anderen Elementarten, keine Frames, keine Struktur, keine Sitzungsoperationen, keine Moderation (auch nicht, wenn sie eingetragen werden), kein Umbenennen, keine Mitglieder, keine Uploads und Aufzeichnungen, keine Vorlagen. Anders als mit „kommentieren“ erledigen und zuweisen sie keine Kommentare.
  - Der Server prüft jede Operation. Was nicht ausdrücklich erlaubt ist, wird abgelehnt und zurückgenommen. An einer Notiz übernimmt er nur Lage, Größe, Text, Farbe und Textformat; eine Sperre gilt auch für die eigene Notiz.
  - Was „eigen“ ist, steht nur auf dem Server (Tabelle `element_owners`), nie am Element und nie im Browser anderer. `author` ist kein Beweis. Kopien, Versionen, Exporte und Importe tragen kein Eigentum. Nach dem Wiederherstellen einer Version gehört einem Gast nichts mehr.
  - Grenzen: höchstens so viele Notizen je Gast und Board wie eingestellt (Standard 50), höchstens 60 neue je Minute, 5000 Zeichen und 2000 Punkte Kantenlänge je Notiz.
  - Der Gast sieht nur Werkzeuge, die gehen, und erfährt auf der Beitrittsseite, was er kann. Der Teilen-Dialog erklärt die Stufe in einem Satz.
  - Endet der Zugang, bleiben die Notizen mit dem Namen erhalten wie Kommentare; das Eigentum wird gelöscht. Eine Notiz, die jemand löscht und wieder zurückholt, bleibt die des Gastes.
  - Geändert in 4.16.0: Kennungen neuer Notizen und Kommentare trägt der Browser mit einem Kennzeichen ein, das nur diese Person auf diesem Board bilden kann. Der Server prüft es. Die Kennung einer gelöschten fremden Notiz lässt sich so nicht übernehmen, auch nicht nach einem Neustart, und Verbinder, Anker und Prüfungen bleiben unerreichbar. Das gilt auch für neue Kommentare der Rolle Kommentieren. Kennungen verraten nicht, von wem ein anonymer Beitrag stammt.
  - Geändert in 4.16.0: Eine Ablehnung erreicht den Browser auch bei fremden privaten Notizen.
  - Geändert in 4.16.0: Änderungen an eigenen Notizen sind auf 3000 je Minute und Gast begrenzt. Darüber nimmt der Server sie zurück, Eingaben sendet der Browser später erneut.
  - Geändert in 4.16.0: Eingabeschritte (`tsync`) bekommt der Gast nur für eigene Notizen, sonst den sichtbaren Text.

### REQ-BOARD-012 Besitz übertragen
- **Seit:** 4.20.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Bei Personalwechsel übergibt der Besitzer ein Board selbst an eine andere Person, ohne die Administration zu bemühen.
- **Akzeptanzkriterien:**
  - Im Teilen-Dialog wählt der Besitzer (oder eine Administratorin) unter „Besitz übertragen“ ein Mitglied des Boards oder eine Person aus einem gemeinsamen Team und bestätigt in einem Dialog (`POST /api/boards/:id/owner`).
  - Der Server lässt nur aktive Konten ohne Gaststatus zu, die Mitglied des Boards, Mitglied des zugeordneten Teams oder mit der handelnden Person in einem Team sind; Administratoren dürfen jedes aktive Konto wählen. Sonst antwortet er mit 404, Bearbeitende und alle anderen Rollen mit 403.
  - Die neue Person wird Besitzer und verliert ihre bisherige Mitgliedschaft; die bisherige Besitzerin bzw. der bisherige Besitzer bleibt mit der Rolle „Bearbeiten“ Mitglied. Team-Zuordnung, Ordner, Link-Freigabe, Gastlinks und Mitglieder bleiben unverändert. Eine offene Zugriffsanfrage der neuen Person entfällt.
  - Offene Verbindungen beider Personen werden mit den neuen Rechten neu aufgebaut.
  - Gleichzeitige Übertragungen: Der Server prüft innerhalb der Transaktion, ob die handelnde Person noch Besitzer ist; hat sie den Besitz inzwischen abgegeben, lehnt er mit 403 ab (Administration ausgenommen).
  - Die neue Person erhält eine Benachrichtigung in der Glocke und – nach den Einstellungen für E-Mail-Benachrichtigungen und ihrem Profil – eine E-Mail. Der Aktivitätsverlauf zeigt „hat den Besitz des Boards übertragen an …“, das Sicherheitsprotokoll den Eintrag „Board an neuen Besitzer übertragen“ mit bisheriger und neuer Person.
  - Geändert in 4.22.0: Kennwörter der Links, die Verwaltung durch Bearbeitende und die Einschränkung des Kopierens bleiben unverändert; die neue Person kann sie ändern.
  - Geändert in 4.29.0: Mitbesitzer können den Besitz nicht übertragen, aber selbst Besitzer werden.

### REQ-BOARD-013 Zugriff anfragen
- **Seit:** 4.20.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Wer angemeldet einen Board-Link ohne Berechtigung öffnet, landet nicht in einer Sackgasse, sondern bittet den Besitzer um Zugriff. Wer nur ansehen oder kommentieren darf, bittet um mehr Rechte.
- **Akzeptanzkriterien:**
  - Die Seite „Kein Zugriff“ zeigt angemeldeten Personen (nicht Gästen) ein Formular mit gewünschtem Recht (ansehen, kommentieren, bearbeiten) und optionaler Nachricht (höchstens 500 Zeichen). Im Board bieten Boardmenü („Mehr Rechte anfragen …“) und Teilen-Dialog dasselbe für die Rollen Ansehen und Kommentieren an; angeboten werden nur höhere Rechte.
  - Name, Besitzer und Inhalt des Boards erfährt die anfragende Person nicht. Ob es das Board gibt, verrät die Seite nur so weit wie bisher (403 statt 404); gelöschte Boards bleiben „nicht gefunden“.
  - Je Person und Board gibt es höchstens eine offene Anfrage; eine weitere wird mit 409 abgelehnt, ebenso eine Anfrage nach Rechten, die die Person schon hat. Höchstens 10 Anfragen je Stunde und Person und 3 je Tag, Person und Board. Gäste und Personen ohne Anmeldung können nicht anfragen.
  - Die anfragende Person sieht ihre offene Anfrage und kann sie zurückziehen.
  - Der Besitzer erhält eine Benachrichtigung in der Glocke (Klick öffnet den Teilen-Dialog) und – nach den Einstellungen für E-Mail-Benachrichtigungen und seinem Profil – eine E-Mail mit Name, gewünschtem Recht und Nachricht.
  - Im Teilen-Dialog sieht der Besitzer offene Anfragen mit Name, E-Mail-Adresse, gewünschtem Recht, Nachricht und Zeitpunkt. Er nimmt an (Rolle wählbar, vorbelegt mit dem gewünschten Recht; die Person wird Mitglied mit dieser Rolle, offene Verbindungen werden neu aufgebaut) oder lehnt ab. Die anfragende Person wird benachrichtigt; bei einer Ablehnung ohne bestehenden Zugriff nennt die Meldung weder Namen des Boards noch den Besitzer, nur die Adresse des Boards.
  - Entschiedene und zurückgezogene Anfragen werden gelöscht, offene nach 30 Tagen. Wird die Person auf anderem Weg eingeladen oder erhält sie im Mitglieder-Abschnitt mindestens das gewünschte Recht, entfällt ihre Anfrage.
  - Anfrage, Annahme und Ablehnung stehen im Sicherheitsprotokoll.
  - Die Administration kann Zugriffsanfragen abschalten (Standard: an, [REQ-ADMIN-010](10-administration.md)); dann zeigt die Seite „Kein Zugriff“ den bisherigen Hinweis bzw. einen Hinweis auf die Abschaltung, und der Server lehnt neue Anfragen mit 403 ab.
  - Geändert in 4.22.0: Bei einem Board mit Kennwort steht die Anfrage unter „Kein Kennwort? Zugriff anfragen“ auf der Kennwortseite. Wer so Mitglied wird, braucht das Kennwort nicht. Verwalten Bearbeitende die Teilnehmenden, entscheiden auch sie; die E-Mail-Adresse der anfragenden Person sieht weiterhin nur der Besitzer, und nur er wird benachrichtigt.
  - Geändert in 4.29.0: Mitbesitzer werden ebenfalls benachrichtigt und entscheiden mit. Wer inzwischen Mitbesitzer ist, wird durch eine alte Anfrage nicht herabgestuft.
  - Geändert in 4.56.2: Die Frist von 30 Tagen gilt auch auf einem Server, der täglich neu startet.

### REQ-BOARD-014 Favoriten
- **Seit:** 4.22.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Angemeldete Personen markieren wichtige Boards für sich und finden sie in einer eigenen Ansicht.
- **Akzeptanzkriterien:**
  - Ein Stern an der Boardkarte und der Eintrag „Zu Favoriten hinzufügen“ bzw. „Aus Favoriten entfernen“ im Boardmenü setzen und entfernen die Markierung. Möglich ab dem Recht anzusehen, auch auf archivierten Boards; nicht für Gäste.
  - Der Stern ist mit der Tastatur bedienbar, der Zustand ist an der Form und für Bildschirmleser erkennbar, nicht nur an der Farbe. Der Fokus bleibt nach dem Umschalten am Stern.
  - Die Ansicht „Favoriten“ zeigt alle markierten Boards außer archivierten, unabhängig von Besitz, Team und Ordner; Suche, Sortierung und Schlagwort-Filter gelten auch dort.
  - Favoriten sind persönlich: Weder Besitzer noch Administration sehen sie in der Oberfläche, Schnittstelle oder im Aktivitätsverlauf.
  - Ohne Zugriff erscheint das Board nicht mehr. Wer als Mitglied entfernt wird oder das Board verlässt, verliert auch die Markierung.
  - Kopien, Versionen und Vorlagen übernehmen keine Favoriten. Im Papierkorb und bei einem Besitzwechsel bleiben sie erhalten; mit dem endgültigen Löschen des Boards oder des Kontos werden sie gelöscht.

### REQ-BOARD-015 Schlagwörter am Board
- **Seit:** 4.22.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Boards tragen kurze Schlagwörter, zum Beispiel für Status oder Vertraulichkeit. Sie sind unabhängig von den Schlagwörtern an Elementen ([REQ-COLLAB-016](04-zusammenarbeit.md)).
- **Akzeptanzkriterien:**
  - Höchstens 8 Schlagwörter je Board mit je höchstens 30 Zeichen; Doppelte ohne Rücksicht auf Groß- und Kleinschreibung entfallen. Der Server prüft die Grenzen.
  - Setzen dürfen Bearbeitende und der Besitzer, über das Menü der Boardkarte und das Boardmenü. Sperrt die Moderation das Bearbeiten, gilt das auch hier. Alle mit Zugriff auf das Board sehen die Schlagwörter, Betrachter und Gäste im Boardmenü nur lesend.
  - Vorgeschlagen werden nur Schlagwörter von Boards aus der eigenen Übersicht.
  - Die Übersicht zeigt die Schlagwörter auf den Karten und darüber als Filterleiste mit Anzahl. Mehrere gewählte müssen alle passen. Der Filter wirkt zusammen mit Suche, Sortierung, Ansichten, Ordnern und Teams; die Suche findet auch Schlagwörter.
  - Kopien des Boards, Kopien aus einer Version und die nächste Retro einer Serie übernehmen die Schlagwörter. Versionen und Vorlagen enthalten sie nicht; das Wiederherstellen einer Version ändert sie nicht. Im Papierkorb und bei einem Besitzwechsel bleiben sie erhalten.
  - Die öffentliche API gibt sie als `tags` aus (nur lesen).
  - Geändert in 4.55.2: Ergänzen mehrere Personen gleichzeitig Schlagwörter über die Sammelaktion, bleiben alle erhalten.

### REQ-BOARD-016 Board archivieren
- **Seit:** 4.22.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Abgeschlossene Boards werden schreibgeschützt abgelegt und bleiben lesbar.
- **Akzeptanzkriterien:**
  - Der Besitzer und die Administration archivieren ein Board (mit Rückfrage) und holen es zurück, über die Übersicht und das Boardmenü. Beides steht im Aktivitätsverlauf und im Sicherheitsprotokoll.
  - Archivierte Boards erscheinen nur in der Ansicht „Archiv“ der Personen mit Zugriff, nicht in anderen Ansichten. Ihre Aufgaben und Prüfungen fehlen in „Meine Aufgaben“ samt den Hinweisen auf fällige Aufgaben ([REQ-PROJ-002](16-projektarbeit.md)).
  - Der Server lehnt jede Änderung mit 403 und dem Code `archived` ab, auch vom Besitzer und der Administration: Inhalte, Name, Schlagwörter, Kommentare, Reaktionen, Chat, Abstimmungen, Umfragen, Schätzrunden, Versionen sichern und wiederherstellen, Dateien, Vorschaubilder, Aufzeichnungen, Prüfungen, Maßnahmen der vorherigen Retro, Zusammenfassung, Ticketabgleich, neue oder geänderte Freigaben, Besitzwechsel im Board und die öffentliche API. Der regelmäßige Ticketabgleich lässt archivierte Boards aus.
  - Erlaubt bleiben: ansehen, exportieren, als Vorlage speichern, duplizieren, eine Version als neues Board kopieren, die nächste Retro daraus anlegen (die neuen Boards sind nicht archiviert), eigene Favoriten, Ordner und der eigene Lesestand im Chat, das Board verlassen; für den Besitzer außerdem wiederherstellen, in den Papierkorb legen und Freigaben entziehen (Link, Team, Mitglieder, Einladungen, Gastlinks, Anfragen ablehnen).
  - Auf dem Board steht ein Hinweis mit Datum, für den Besitzer mit „Wiederherstellen“. Wer das Board offen hat, wechselt beim Archivieren sofort in den Lesemodus und beim Zurückholen zurück; eine laufende Präsentation und der Timer enden mit dem Archivieren.
  - Ohne Zugriff erfährt niemand, ob ein Board archiviert ist.
  - Papierkorb und Besitzwechsel durch die Administration ändern den Zustand nicht. Versionen und Vorlagen enthalten ihn nicht.
  - Geändert in 4.56.6: Das Archivieren beendet auch Retro, Besprechung, Schätzrunde, Zufallsauswahl und Umfrage; eine Umfrage mit Stimmen kommt vorher in den Verlauf. Läuft auf dem offenen Board der private Modus, nennt die Rückfrage, dass Verdecktes verdeckt bleibt.
  - Geändert in 4.69.0: Das Aufräumen unbenutzter Boards ([REQ-BOARD-037](#req-board-037-unbenutzte-boards-aufräumen)) kann ein Board archivieren. Zurückholen zählt als Nutzung.

### REQ-BOARD-017 Kennwort für Links
- **Seit:** 4.22.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Ein weitergeleiteter Link allein öffnet ein Board nicht mehr, wenn der Besitzer ihn mit einem Kennwort schützt.
- **Akzeptanzkriterien:**
  - Im Teilen-Dialog setzt, ändert und entfernt der Besitzer (oder die Administration) ein Kennwort (8 bis 200 Zeichen) für die Link-Freigabe und für jeden Gastlink einzeln. Der Dialog zeigt nur, ob eines gesetzt ist.
  - Es gilt nur für den Zugang über den Link. Besitzer, Mitglieder, Teammitglieder und Administration brauchen es nicht. Ist ein Mitglied mit weniger Rechten eingetragen, als der Link gibt, behält es seine Rolle; die höhere erhält es nach Eingabe des Kennworts (Boardmenü „Kennwort für den Link eingeben …“).
  - Gespeichert wird nur ein scrypt-Hash wie bei Kontokennwörtern. Das Kennwort und der Hash stehen in keiner Antwort, keiner Protokollzeile und nicht im Sicherheitsprotokoll; dieses vermerkt nur „Kennwort für Link gesetzt“ bzw. „entfernt“.
  - Wer es richtig eingibt, bleibt freigeschaltet (Tabelle `link_unlocks`), bis es geändert oder entfernt wird. Setzen oder Ändern hebt alle Freischaltungen auf: Wer nur über den Link hineinkam, verliert den Zugang sofort, auch in offenen Verbindungen, und gibt das neue Kennwort ein. Das gilt auch für beigetretene Gäste dieses Links; ihr Gastkonto und ihre Notizen bleiben. Entfernt der Besitzer eine Person, endet auch ihre Freischaltung.
  - Vor der Eingabe nennt die Seite weder Namen noch Besitzer noch Inhalt des Boards. Es fehlt bis dahin in Board-Übersicht, „Meine Aufgaben“, Benachrichtigungen (samt Zähler), Personenlisten für Erwähnungen und öffentlicher API; Vorschaubild und alle übrigen Schnittstellen antworten mit 403.
  - Höchstens 10 falsche Eingaben je Person und Link, 100 je Adresse und 300 je Link in 10 Minuten; richtige zählen nicht.
  - Duplizierte Boards und Kopien aus Versionen haben keine Link-Freigabe und kein Kennwort. „Nächste Retro“ übernimmt beim Besitzer Freigabe und Kennwort; eingegeben wird es im neuen Board erneut. Papierkorb und Besitzwechsel ändern nichts, mit Konto oder Board verschwinden die Freischaltungen.
  - Die Administration kann ein Kennwort verlangen ([REQ-ADMIN-016](10-administration.md)).

### REQ-BOARD-018 Bearbeitende verwalten Teilnehmende
- **Seit:** 4.22.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Der Besitzer gibt das Einladen ab, ohne das Board abzugeben.
- **Akzeptanzkriterien:**
  - Unter „Rechte auf diesem Board“ im Teilen-Dialog schaltet der Besitzer die Verwaltung durch Bearbeitende ein (Standard: aus).
  - Eingeschaltet dürfen Bearbeitende Personen einladen (auch Adressen ohne Konto), Rollen bis höchstens „Bearbeiten“ vergeben und ändern, eingetragene Mitglieder entfernen und Zugriffsanfragen beantworten.
  - Nicht erlaubt bleiben: Besitzer ändern oder entfernen, Besitz übertragen, Link-Freigabe, Kennwörter, Gastlinks und Team ändern, diesen Schalter oder die Einschränkung des Kopierens ändern, Board löschen.
  - Es zählt nur die Rolle aus Mitgliedschaft oder Team. Wer allein über die Link-Freigabe bearbeitet, verwaltet niemanden, ebenso Gäste.
  - Der Server prüft jede Anfrage gegen die aktuelle Einstellung; Ein- und Abschalten wirken sofort, offene Seiten passen ihre Menüs an.
  - Verwaltende Bearbeitende sehen keine E-Mail-Adressen von Mitgliedern und Anfragenden, und von offenen Einladungen an Adressen ohne Konto nur die eigenen, die sie auch zurückziehen können.
  - Einladung, Benachrichtigung und die Einträge „Einladung an neue Adresse verschickt“, „Zugriffsanfrage angenommen“ und „abgelehnt“ im Sicherheitsprotokoll nennen die handelnde Person.
  - Kopien beginnen mit ausgeschaltetem Schalter; „Nächste Retro“ übernimmt ihn beim Besitzer.

### REQ-BOARD-019 Kopieren und Exportieren einschränken
- **Seit:** 4.22.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Der Besitzer legt je Board fest, wer Inhalte mitnehmen darf. Das ist eine Regel für die Bedienung und die Schnittstellen, **kein technischer Kopierschutz**: Der Browser erhält alle Inhalte, um sie anzuzeigen, und wer das Board sieht, kann sie abfotografieren oder mit eigenen Mitteln auslesen.
- **Akzeptanzkriterien:**
  - Auswahl im Teilen-Dialog: „Alle mit Zugriff“ (Standard), „Nur Bearbeitende“, „Nur Besitzer“. Der Dialog sagt, dass es kein Kopierschutz ist. Die Administration zählt wie der Besitzer.
  - Der Server lehnt mit 403 `copy_restricted` ab: Board duplizieren, Kopie aus einer Version, nächste Retro anlegen, Dateianhang herunterladen, Zusammenfassung verschicken, Elemente und Kommentare über die öffentliche API lesen sowie Vorlagen, deren Herkunft die Anfrage nennt (der Browser tut das immer).
  - Der Browser bietet nicht an: Exporte, Drucken, als Bild oder Text kopieren, Code kopieren, Bild herunterladen, als Vorlage speichern, Duplizieren.
  - Kopieren, Ausschneiden, Einfügen und Duplizieren innerhalb des Boards bleibt Bearbeitenden möglich. In die Zwischenablage kommt dann nur ein Verweis; einfügen lässt sich im selben Board und Tab. In einem anderen Board erklärt eine Meldung, warum es nicht geht.
  - Seiten von PDF-Dateien, Textdateien, Vorschauen und „Seiten auf das Board legen“ funktionieren weiter. Dafür liefert `GET /api/boards/:id/files/:fid/view` PDF- und Textdateien aus; Office-Dateien ohne Vorschau sind nicht erreichbar.
  - Änderungen wirken sofort auf dem Server; offene Seiten passen ihre Menüs an.
  - Kopien beginnen ohne Einschränkung; „Nächste Retro“ übernimmt sie beim Besitzer. Das Sicherheitsprotokoll vermerkt Änderungen.
  - Geändert in 4.55.1: Rechte, Kopiersperre und Verborgenes prüft das Duplizieren unmittelbar beim Anlegen der Kopie noch einmal. Die Kopie enthält auch Änderungen, die noch nicht gespeichert sind oder während des Kopierens entstehen. Lässt sich das Original gerade nicht speichern, entsteht keine Kopie, sondern eine Meldung.

### REQ-BOARD-020 Suche in Board-Inhalten
- **Seit:** 4.27.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Wer nur noch weiß, was auf einem Board stand, findet es über die Übersicht.
- **Akzeptanzkriterien:**
  - Das Suchfeld der Übersicht zeigt unter den passenden Boards den Abschnitt „In Board-Inhalten“: je Board bis zu fünf Treffer mit Elementart und Ausschnitt, dazu die Zahl der weiteren. Gesucht wird ab zwei Zeichen.
  - Durchsucht werden dieselben Felder wie bei der Suche im Board: Texte, Titel, Beschreibungen, Beschriftungen, Zuständige, Status, Dateinamen, Bildbeschreibungen, Tabellenzellen und Kommentare. Mehrere Wörter müssen alle im selben Element stehen; Groß- und Kleinschreibung ist egal. Ergebnisse von Formeln werden nicht gefunden.
  - Ein Klick öffnet das Board und springt zum Element bzw. öffnet den Kommentar.
  - Durchsucht werden eigene und geteilte Boards, Team-Boards und schon besuchte Boards mit Link-Freigabe, auch archivierte; nicht der Papierkorb und nicht Boards hinter einem noch nicht eingegebenen Kennwort. Die Administration findet hier nichts aus fremden Boards.
  - Private Elemente anderer und verborgene Bereiche erscheinen nicht, auch nicht in der Zahl der Treffer. Autoren werden nicht genannt.
  - Höchstens 30 Boards, zuletzt bearbeitete zuerst; gibt es mehr, steht das dabei. Gäste haben keine Übersicht und keine Suche.
  - Nach dem Update auf 4.27.0 trägt der Server den Suchtext vorhandener Elemente im Hintergrund nach, ohne den Start zu verzögern.
  - Geändert in 4.47.0: Auch die Rückseiten von Wendekarten werden durchsucht.
  - Geändert in 4.55.3: Aus langen Dokumenten, Tabellen und Kommentaren liest der Server nur das Stück um die Fundstelle. Je Person läuft eine Suche zugleich, weitere warten.
  - Geändert in 4.68.0: Die Befehlspalette (REQ-EDIT-013) nutzt dieselbe Suche und denselben Zugriffsschutz, dazu bis zu 20 Boards, deren Name passt.

### REQ-BOARD-021 Mitbesitzer
- **Seit:** 4.29.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Mehrere Personen verantworten ein Board, damit es bei Urlaub oder Krankheit niemandem fehlt.
- **Akzeptanzkriterien:**
  - Im Teilen-Dialog gibt der Besitzer (oder die Administration) einem Mitglied die Rolle „Mitbesitzer“, nach einer Rückfrage. Direkt als Mitbesitzer einladen geht nicht.
  - Mitbesitzer dürfen alles, was der Besitzer darf: Freigaben, Kennwörter, Gastlinks, Team, Mitglieder, Rechte-Einstellungen, Archiv, verborgene Bereiche und Moderation. Ausgenommen sind: Board löschen, Besitz übertragen, Mitbesitzer ernennen, ändern oder entfernen. Der Server prüft das bei jeder Anfrage.
  - E-Mail-Adressen von Mitgliedern und Anfragenden und fremde Einladungen an Adressen ohne Konto sieht weiterhin nur der Besitzer selbst.
  - Ein Mitbesitzer kann das Board selbst verlassen. Verwaltende Bearbeitende ([REQ-BOARD-018](#req-board-018-bearbeitende-verwalten-teilnehmende)) können Mitbesitzer weder ändern noch entfernen, auch nicht durch erneutes Einladen.
  - Entziehen wirkt sofort, offene Verbindungen werden mit der neuen Rolle aufgebaut.
  - In der Übersicht steht das Board unter „Mit mir geteilt“ mit dem Vermerk „Mitbesitzer“.
  - Legt ein Mitbesitzer die „Nächste Retro“ an, gehört sie dem Besitzer der Serie, Mitbesitzer bleiben Mitbesitzer.
  - Löscht die Administration das Konto des Besitzers, geht das Board an den aktiven Mitbesitzer, der am längsten Mitglied ist, auch bei „Boards ebenfalls löschen“. Dann ausgenommen sind Boards im Papierkorb.
  - Ernennen und Entfernen stehen im Sicherheitsprotokoll.

### REQ-BOARD-022 Board in andere Seiten einbetten
- **Seit:** 4.35.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Ein Board oder ein einzelner Frame erscheint auf einer anderen Seite, etwa im Intranet, nur zum Ansehen und ohne Konto.
- **Akzeptanzkriterien:**
  - Besitzer und Mitbesitzer erzeugen Einbettungen im Teilen-Dialog, sofern die Administration es erlaubt (REQ-ADMIN-020): für das ganze Board oder einen Frame, befristet oder unbefristet, höchstens 20 gültige je Board. Der Code zum Einbetten erscheint nur einmal.
  - Widerrufen geht jederzeit, auch bei archivierten Boards. Neue entstehen dort nicht.
  - Zu sehen sind Notizen, Texte, Formen, Frames, Karten, Tabellen, Bilder, Linien und die übrigen Inhalte mit Zoom und Verschieben. Links öffnen sich in einem neuen Tab. Änderungen erscheinen etwa nach einer Minute.
  - Nicht dabei sind Kommentare, Autoren, Zuständige, Personenspalten, eigene Kartenfelder, Reaktionen, E-Mail-Links, private und verborgene Inhalte und eingeklappte Mindmap-Äste. Dateien erscheinen als Kachel mit Name, Typ, Größe und Beschreibung, ohne Download, eigene Formen der Administration als Rechteck.
  - Bei einem Frame gehört dazu, was mit der Mitte darin liegt. Der Name des Boards und alles Übrige verlassen den Server nicht. Wird der Frame gelöscht, privat oder verborgen, zeigt die Einbettung nichts mehr.
  - Der Dialog weist darauf hin, dass die Adresse auch ohne die einbettende Seite funktioniert, später Hinzugefügtes ebenfalls zu sehen ist und Vergrößern oder Verschieben eines Frames mehr veröffentlicht.
  - Ist die Einbettung nicht verfügbar, fragt die Seite nur noch etwa alle zehn Minuten nach, in einem verborgenen Tab gar nicht.
  - Geändert in 4.37.0: Zugeschnittene Bilder und Kreise liefert die Einbettung mit dem ganzen Bild aus, der Rest ist nur ausgeblendet. Der Dialog sagt das und nennt den Weg, ihn zu entfernen ([REQ-ELEM-037](02-elemente.md)).
  - Geändert in 4.55.3: Der Aufbau der eingebetteten Inhalte ist auf zwei zugleich begrenzt, weitere Abrufe warten. Bei großen Boards kann eine Änderung bis zu 15 Sekunden später erscheinen.
  - Geändert in 4.56.4: Einbettungen gelten nur, solange die Person, die sie erstellt hat, Besitzer oder Mitbesitzer ist. Wird sie entfernt, herabgestuft oder gelöscht, enden sie endgültig. Ist ihr Konto gesperrt, ruhen sie, bis es wieder aktiv ist. Überträgt sie den Besitz, gehen sie auf die neue Person über; war ihr Konto da schon gesperrt, enden sie ([REQ-BOARD-012](#req-board-012-besitz-übertragen)).

### REQ-BOARD-023 Einladungslink für Teams
- **Seit:** 4.36.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Viele Personen treten einem Team bei, ohne einzeln eingeladen zu werden.
- **Akzeptanzkriterien:**
  - Team-Verwaltende erzeugen Links, sofern die Administration es erlaubt (Standard: aus): 1 bis 90 Tage gültig (Vorgabe 7), für 1 bis 500 Beitritte (Vorgabe 25), höchstens 10 gültige je Team. Der Link erscheint nur einmal und lässt sich jederzeit widerrufen.
  - Gespeichert ist nur der Hash. Die Kennung steht hinter `#` und erscheint in keinem Protokoll.
  - Ohne Anmeldung verrät die Seite nichts über das Team. Angemeldet zeigt sie Teamname, einladende Person und Mitgliederzahl und fragt nach; erst die Bestätigung führt zum Beitritt, immer als einfaches Mitglied.
  - Der Link legt kein Konto an. Für die Registrierung gelten die Regeln der Instanz. Gäste können nicht beitreten.
  - Die Höchstzahl gilt auch bei gleichzeitigen Beitritten. Wer schon Mitglied ist, verbraucht keinen Beitritt.
  - Von anderen Entfernte kommen über einen Link nicht zurück, selbst Ausgetretene schon.
  - Geändert in 4.46.0: Ausgetretene Externe kommen ebenfalls nur mit einer Einladung zurück. Die gezeigte Mitgliederzahl zählt Externe nicht mit.
  - Verwaltet die erstellende Person das Team nicht mehr (herabgestuft, entfernt, gesperrt, Admin-Rolle verloren, auch über SCIM oder eine Gruppe des Anmeldedienstes), ist der Link endgültig widerrufen. Bekommt sie das Recht zurück, lebt er nicht wieder auf. Abschalten durch die Administration widerruft nach einer Rückfrage alle Links; Einschalten belebt sie nicht wieder.
  - Ungültige, abgelaufene, verbrauchte und widerrufene Links erhalten dieselbe Antwort.
  - Anlegen, Widerrufen und Beitreten stehen im Sicherheitsprotokoll.
  - Geändert in 4.55.5: Kann der Server den Link gerade nicht prüfen, bleibt er im Tab bekannt und die Seite bietet einen neuen Versuch an.

### REQ-BOARD-024 Mehrere Boards gemeinsam ordnen
- **Seit:** 4.40.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Wer viele Boards hat, ordnet sie in einem Schritt statt einzeln.
- **Akzeptanzkriterien:**
  - „Auswählen“ in der Übersicht zeigt an jedem Board ein Kästchen und darüber eine Leiste: Favorit, Schlagwörter hinzufügen und entfernen, in einen Ordner legen, einem Team zuordnen, herunterladen, archivieren, in den Papierkorb legen. In der Ansicht „Archiv“ bleiben Herunterladen, Zurückholen und Papierkorb. Höchstens 100 Boards auf einmal.
  - Der Server prüft je Board dieselben Rechte wie bei der einzelnen Aktion, unmittelbar vor jeder Änderung noch einmal. Endet das Konto währenddessen, geschieht ab da nichts mehr; endet ein Recht, betrifft das die Boards, für die es galt.
  - Zuerst prüft der Server alle Boards. Fehlt dabei bei einem das Recht, ändert sich nichts. Der Dialog nennt die Boards mit Grund und bietet an, mit den übrigen fortzufahren.
  - Fällt ein Board erst nach dieser Prüfung aus, weil sich gerade etwas geändert hat, bleibt das schon Erledigte bestehen. Der Dialog sagt, wie viele Boards erledigt sind, und nennt die übrigen mit Grund.
  - Unbekannte, gelöschte und nicht zugängliche Boards erhalten dieselbe Meldung.
  - Der Download ist ein ZIP mit einer JSON-Datei je Board, gepackt im Browser. Jede enthält nur, was die Person auf dem Board sieht, und setzt das Kopierrecht voraus ([REQ-BOARD-019](#req-board-019-kopieren-und-exportieren-einschränken)). Gäste können ihn nicht abrufen, im Inkognito-Modus ist er gesperrt.
  - Beim Zuordnen zu einem Team ist nichts vorausgewählt. Die Rolle steht auf „unverändert“ und muss gewählt werden, sobald ein Board neu zum Team kommt. Vor dem Bestätigen nennt der Dialog, wer Zugriff bekommt, wer ihn verliert und wer ihn behält.
  - Eine einzige Nachricht geht an den Kanal des Teams, nicht eine je Board. Sie zählt nur Boards, die vorher nicht zum Team gehörten.

### REQ-BOARD-025 Liste und Sortierung
- **Seit:** 4.40.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Die Übersicht zeigt Boards als Karten oder als Liste. Sortiert wird nach letzter Änderung, Anlegen, Name oder eigenem letzten Besuch. Vorgabe bleiben Karten nach letzter Änderung.
  - Beides ist am Konto gespeichert und gilt auf allen Geräten. Den Zeitpunkt des Besuchs sieht nur die Person selbst.

### REQ-BOARD-026 Beschreibung, Symbol und Status
- **Seit:** 4.40.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Bearbeitende geben einem Board über Kartenmenü und Boardmenü eine Beschreibung (höchstens 300 Zeichen, einzeilig), ein Emoji als Symbol und einen Status: Entwurf, in Prüfung, freigegeben, fertig, veraltet. Alle mit Zugriff sehen die Angaben, geöffnete Boards sofort.
  - Der Status ist ein Etikett und ändert keine Rechte. Er steht als Text da, nicht nur als Farbe.
  - Die Übersicht lässt sich nach Status filtern, auch nach „kein Status“. Der Filter erscheint, sobald ein Board der Ansicht einen Status hat. Die Suche findet auch Beschreibungen.
  - Der Server verwirft Steuerzeichen, halbe und unsichtbare Zeichen, Zeichen zum Ändern der Schreibrichtung und mehr als sechs gestapelte Akzente, ebenso in Vorlagentexten und Schlagwörtern. Er nimmt als Symbol genau ein Emoji an. Es gelten Archiv und Bearbeitungssperre der Moderation.
  - Wer die Angaben geändert hat, wird nirgends vermerkt und erfährt niemand.
  - Kopien, Versionen als neues Board, die nächste Retro und der JSON-Export (Übersicht und Board) übernehmen Beschreibung und Symbol, nicht den Status. Ein Import auf ein leeres Board ohne eigene Angaben übernimmt sie ebenfalls. Einbettungen zeigen nichts davon. Die öffentliche API gibt alle drei Felder aus (nur lesen).

### REQ-BOARD-027 QR-Code für Links
- **Seit:** 4.40.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Neben dem Board-Link, einem neuen Gastlink und einem neuen Vorlagenlink zeigt „QR-Code“ im Teilen-Dialog den Link als Code, auch zum Herunterladen als SVG. Er enthält genau den Link, der daneben steht.
  - Er entsteht im Browser. Kein fremder Dienst erfährt den Link.
  - `npm run test:qr` prüft den Erzeuger gegen bekannte Werte.

### REQ-BOARD-028 Mehrere Mitglieder gemeinsam ändern
- **Seit:** 4.40.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Wer Teilnehmende verwaltet, wählt im Teilen-Dialog mehrere Mitglieder aus (höchstens 200) und ändert ihre Rolle oder entfernt sie nach einer Rückfrage. Es ändern sich alle oder niemand.
  - Den Besitzer betrifft das nie, die eigene Rolle auch nicht. Mitbesitzer ändert nur der Besitzer; zu Mitbesitzern ernennen geht nur einzeln ([REQ-BOARD-021](#req-board-021-mitbesitzer)).
  - Der Server prüft das Recht in derselben Transaktion mit Sperre. Hat sich die Mitgliederliste inzwischen geändert, geschieht nichts, und die Meldung sagt das.
  - Offene Verbindungen aller Betroffenen enden sofort nach der Änderung und werden mit den neuen Rechten neu aufgebaut. Scheitert danach das Aufräumen, bleibt es dabei.
  - Ändern zwei Personen einander gleichzeitig, gilt eine der Änderungen, die andere erhält eine verständliche Ablehnung.

### REQ-BOARD-029 Ordner samt Boards duplizieren
- **Seit:** 4.40.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - „Ordner mit Boards duplizieren“ legt einen neuen persönlichen Ordner mit Kopien an. Die Kopien gehören der kopierenden Person, auch wenn der Ordner einem Team gehört. Private Elemente anderer und verborgene Bereiche kommen wie beim einzelnen Duplizieren nicht mit.
  - Je Board zählt das Kopierrecht. Lässt sich eines nicht kopieren, geschieht nichts, bis die Person bestätigt, ohne diese Boards fortzufahren. Boards, die sie nicht sehen darf, werden nicht erwähnt.
  - Höchstens 30 Boards, 50.000 Elemente und 300 MB auf einmal, höchstens 20 Ordner je Stunde. Das Speicherkontingent gilt.
  - Dauert es länger, fragt der Browser nach dem Ergebnis, statt auf eine einzige Antwort zu warten. Reißt die Verbindung ab, läuft die Kopie zu Ende; ein neuer Versuch erhält ihr Ergebnis und legt keinen zweiten Ordner an. Das Ergebnis ist zehn Minuten abrufbar, nur für die Person selbst.
  - Scheitert eine Kopie, werden die schon angelegten wieder entfernt. Gelingt das nicht, sagt es die Meldung.
  - Auf dem ganzen Server laufen höchstens zwei solcher Vorgänge zugleich, je Person einer.
  - Geändert in 4.55.2: Endet der Server während des Kopierens, legt der nächste Start die Kopien des unfertigen Ordners in den Papierkorb. Kopien, an denen inzwischen jemand etwas geändert hat, auch Notizen, Teilnehmende oder Dateien, oder die offen sind, bleiben in jedem Fall erhalten.
  - Geändert in 4.55.5: Der Zusatz „(Kopie)“ richtet sich bei Boards und Ordnern nach der Sprache der kopierenden Person und bleibt auch bei langen Namen erhalten. Der Zusatz „(Stand …)“ einer Kopie aus einer Version nennt die Zeitzone. Vorhandene Namen bleiben.

### REQ-BOARD-030 Vertraulichkeitsstufe eines Boards
- **Seit:** 4.46.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Boards tragen eine Stufe, die zeigt, wie vertraulich sie sind, und Grenzen durchsetzt. Die Stufen legt die Administration fest ([REQ-ADMIN-026](10-administration.md)).
- **Akzeptanzkriterien:**
  - Alle mit Zugriff sehen die Stufe im Kopf des Boards und an der Karte in der Übersicht, dort auch als Filter. Der Text steht immer neben der Farbe.
  - Besitzer und Mitbesitzer stufen im Teilen-Dialog hoch. Als Hochstufen gilt nur ein Wechsel zu einer höheren Stufe, der keine Grenze aufhebt. Fällt eine weg, ist es Herabstufen, auch wenn die neue Stufe in der Rangfolge höher steht; das prüft der Server. Herabstufen dürfen nur der Besitzer selbst und die Administration, je nach Einstellung nur die Administration. Beides steht mit alter und neuer Stufe im Sicherheitsprotokoll und im Verlauf des Boards. Das gilt auch für archivierte Boards.
  - Eine Stufe kann verbieten: Link-Freigaben, Gäste, Kopieren. Ohne Link-Freigaben gibt es auch keine Einbettungen und Vorlagenlinks, ohne Gäste keine Einbettungen, ohne Kopieren keine Vorlagenlinks. „Kein Kopieren“ heißt: nur Besitzer kopieren und exportieren ([REQ-BOARD-019](#req-board-019-kopieren-und-exportieren-einschränken)).
  - Bestehende Freigaben, die dem widersprechen, enden mit dem Einstufen. Gäste und Personen, die nur über den Link da sind, werden sofort getrennt. Eine niedrigere Stufe belebt nichts wieder.
  - Die Grenzen setzt die Datenbank durch, unabhängig vom Weg der Änderung und auch bei gleichzeitigen Anfragen. Kommen sich zwei Änderungen in die Quere, gibt es eine verständliche Meldung statt eines Serverfehlers.
  - Kopien erben die Stufe: Duplizieren, Version als Board, nächste Retro, Ordner, Vorlagenlink. Wem die Kopie gehört, darf sie nach derselben Regel ändern. 
  - **Export und Vorlage tragen keine Stufe:** Ein neues, ein aus einer Datei importiertes und ein aus einer gespeicherten Vorlage angelegtes Board erhält die Standardstufe, auch wenn das Original höher eingestuft war. Die Grenze „Kein Kopieren“ behält beide Wege den Besitzern vor. Die Verwaltung der Stufen weist darauf hin.
  - Nicht betroffen sind eingeladene Personen und Teams, auch Externe. Der Hinweis zum Kopieren in REQ-BOARD-019 gilt weiter: Wer ein Board sieht, kann es abfotografieren.
  - Geändert in 4.54.0: Eine Stufe kann auch KI-Funktionen verbieten ([REQ-SEC-026](11-sicherheit.md)). Das prüft der Server bei jeder Anfrage; zu beenden gibt es dabei nichts. Stufen, die es beim Upgrade schon gab und die Links, Gäste oder Kopieren verbieten, verbieten danach auch KI. Unabhängig davon können Besitzer KI-Funktionen für ein Board abschalten; Kopien und Bereichsvorlagen übernehmen den Schalter, Vorlagenpakete für andere Installationen wie die Stufe nicht. Sicher schützt er nur zusammen mit eingeschränktem Kopieren: Eine Kopie gehört der Person, die sie anlegt, und sie kann KI dort wieder zulassen. Die Oberfläche weist darauf hin.
  - vibeboard stuft nichts von selbst nach dem Inhalt ein: Eine falsche Einstufung wäre schlechter als keine.

### REQ-BOARD-031 Externe Teammitglieder
- **Seit:** 4.46.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Personen außerhalb der Organisation arbeiten in einem Team mit, ohne voneinander zu erfahren.
- **Akzeptanzkriterien:**
  - Team-Verwaltende laden als „Extern“ ein oder ändern die Rolle später. Der Wechsel wirkt sofort und steht im Sicherheitsprotokoll.
  - Externe öffnen die Boards des Teams mit der Rolle, die das Team dort hat. Andere Externe desselben Teams stehen für sie in keiner Liste: Mitgliederliste und Mitgliederzahl, Vorschläge beim Teilen, Personen zum Zuweisen, Erwähnen und Prüfen, Profilbilder und Kurzbeschreibungen, neue Mitglieder in den Neuigkeiten, laufende Sitzungen im Aktivitätsfeed und API.
  - Interne sehen alle, Externe sehen alle Internen. Wer sich aus einem weiteren Team kennt, in dem mindestens eine der beiden Personen intern ist, sieht sich weiterhin.
  - **Eigene Boards:** Auf Boards, die eine Person besitzt oder mitbesitzt, sieht sie alle Mitglieder in allen diesen Listen. Sonst ließe sich ein Zugang nicht entziehen.
  - **Beiträge tragen Namen**, überall gleich: Kommentare, Chatnachrichten, Prüfungen, Statusmeldungen (auch im Aktivitätsfeed), Vorlagen, der Verlauf und Elemente nennen, wer sie verfasst hat. Auch der Besitzername eines Boards bleibt sichtbar.
  - „@Alle“ benachrichtigt auch andere Externe. Die schreibende Person erfährt dabei weder Namen noch Zahl.
  - **Bei gemeinsamer Anwesenheit** gilt die Trennung nicht: Wer gleichzeitig auf einem Board ist, sieht Namen, Zeiger und Profilbild der anderen. Sollen Externe auch dabei nichts voneinander erfahren, brauchen sie getrennte Boards oder den Inkognito-Modus ([REQ-MOD-025](05-moderation.md)).
  - Externe laden auf Boards des Teams niemanden ein und verwalten dort keine Personen, auch wenn Bearbeitende das dürfen. Sie ordnen im Team keine Boards und Ordner und verwalten keine Vorlagen und Formen. Auf eigenen Boards laden sie per E-Mail-Adresse ein wie alle anderen.
  - Domain-Regel und Einladungslink vergeben die einfache Mitgliedsrolle. Liegt eine offene Einladung als „Extern“ vor, gilt sie. Eine bestehende Rolle ändern beide nie. Nach dem Ausscheiden kommen Externe nur über eine neue Einladung zurück.
  - SCIM und Gruppen des Anmeldedienstes ordnen keine Teams zu und ändern die Teamrolle nicht. Wird das Konto der letzten verwaltenden Person gelöscht, rückt keine externe Person nach.
  - Geändert in 4.56.2: Dabei zählen nur aktive Konten. Es rückt das am längsten dabei befindliche aktive interne Mitglied nach. Gibt es keines, übernimmt die Person der Administration, die das Konto löscht; das steht im Sicherheitsprotokoll.
  - Geändert in 4.52.0: Arbeitsbereiche, denen das Team angehört, öffnen sich Externen dadurch nicht ([REQ-BOARD-036](#req-board-036-arbeitsbereiche)).
  - Geändert in 4.55.1: Die Mitgliederzahl eines Boards zählt andere Externe für Externe nicht mit.

### REQ-BOARD-032 Neuigkeiten eines Boards
- **Seit:** 4.46.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Eine Zeitleiste zeigt, was auf einem Board wichtig war, samt eigenen Statusmeldungen.
- **Akzeptanzkriterien:**
  - „Neuigkeiten“ im Boardmenü zeigt Anlage, neue Mitglieder, Prüfungen und ihre Entscheidungen, Wechsel von Besitz, Archiv und Vertraulichkeitsstufe, wiederhergestellte Versionen, Rundgänge und Statusmeldungen, die neuesten zuerst. Gespeichert werden dafür nur die Statusmeldungen; alles andere stammt aus vorhandenen Daten.
  - Lesen dürfen alle Konten mit Zugriff auf das Board. Gäste lesen nicht mit, bei ihnen fehlt der Menüpunkt. Statusmeldungen schreiben Besitzer und Mitglieder mit „Bearbeiten“, nicht Gäste und nicht, wer nur über den Link bearbeitet. Löschen dürfen Besitzer und die Verfassenden, diese auch mit weniger Rechten als beim Schreiben, solange sie Zugriff haben. Beides geht auch auf archivierten Boards. Damit verschwinden auch die Benachrichtigungen dazu.
  - Eine Meldung ist reiner Text mit höchstens 2000 Zeichen. Je Board bleiben die neuesten 500, je Person sind 20 je Stunde möglich.
  - Wer das Board abonniert hat ([REQ-COLLAB-026](04-zusammenarbeit.md)), erhält Statusmeldungen sofort in der Glocke und nach den eigenen Einstellungen per E-Mail und Webhook.
  - „Als PDF drucken“ öffnet die Zeitleiste im Druckfenster des Browsers, sofern die Person das Board kopieren darf.
  - Im Inkognito-Modus sind die Neuigkeiten gesperrt.
  - Geändert in 4.55.1: Während des Inkognito-Modus erscheint nichts vom Board in den Neuigkeiten der Startseite.

### REQ-BOARD-033 Aktivitätsfeed auf der Startseite
- **Seit:** 4.46.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Die Startseite zeigt, was sich auf gemeinsamen Boards tut. Ein- und ausgeschaltet wird der Feed in der Administration ([REQ-ADMIN-027](10-administration.md)).
- **Akzeptanzkriterien:**
  - Zu sehen sind neue Boards, Statusmeldungen der letzten 30 Tage und laufende Sitzungen, je Bereich eine begrenzte Zahl.
  - Es zählen nur Boards, zu denen die Person im Moment des Abrufs als Besitzer, Mitglied oder über ein Team gehört. Boards, die sie nur über einen Link kennt, fehlen, ebenso archivierte und gelöschte. Auch die Administration sieht keine fremden Boards.
  - Der Feed dient nicht der Überwachung: Er nennt Tage statt Uhrzeiten, keine Dauer und keine Tätigkeit einzelner Personen. Laufende Sitzungen nennen eine Zahl, Namen nur mit eigener Einstellung. Gespeichert wird dafür nichts.
  - Boards im Inkognito-Modus, Gäste, private und verborgene Inhalte erscheinen nie.
  - Im Profil nimmt sich jede Person aus laufenden Sitzungen heraus. Sie wird dann auch nicht mitgezählt.
  - Geändert in 4.52.0: Boards aus Arbeitsbereichen der Person zählen dazu.
  - Geändert in 4.55.1: Boards im Inkognito-Modus erscheinen auch mit Neuigkeiten und als neue Boards nicht im Feed.
  - Geändert in 4.56.1: Die Tage gelten in der Zeitzone der Person, Namen stehen in alphabetischer Reihenfolge.

### REQ-BOARD-034 Board auf einem Display zeigen
- **Seit:** 4.48.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Ein Bildschirm ohne Anmeldung, etwa im Besprechungsraum, zeigt ein Board. Den Schutz beschreibt [REQ-SEC-022](11-sicherheit.md), die Freigabe durch die Administration [REQ-ADMIN-028](10-administration.md).
- **Akzeptanzkriterien:**
  - Das Gerät öffnet `/display` und zeigt einen Code. Eine Person mit Besitzerrechten gibt ihn unter „Teilen“ am Board ein, benennt das Display auf Wunsch und wählt 1, 4, 8 (Standard) oder 24 Stunden.
  - Neben der Eingabe steht die Warnung, nur Codes von einem Bildschirm einzugeben, den man selbst vor sich hat.
  - Das Display zeigt genau dieses eine Board in der Sicht für Menschen ohne Zugriff, wie eine Einbettung, nie die Sicht der koppelnden Person. Änderungen erscheinen nach wenigen Sekunden.
  - Schreiben am Display gibt es bewusst nicht: Ein Gerät ohne Konto im offenen Raum könnte sonst jede Person ändern lassen, ohne dass erkennbar ist, wer es war. Links öffnen sich dort nicht.
  - Besitzer sehen alle gekoppelten Displays und trennen sie einzeln. Auch am Gerät lässt sich die Verbindung trennen. Je Board sind höchstens 10 zugleich möglich.
  - Ohne Verbindung zum Server leert sich die Anzeige nach einer Minute, ebenso, wenn sich das Board nicht darstellen lässt. Das Gerät versucht es von selbst weiter, bei zu vielen Anfragen mit wachsendem Abstand.
  - Im Inkognito-Modus lässt sich kein Display koppeln. Schon gekoppelte laufen weiter und lassen sich trennen.

### REQ-BOARD-035 Notizen zum Board
- **Seit:** 4.48.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Ein seitliches Feld nimmt formatierten Text zum ganzen Board auf, etwa ein Protokoll.
- **Akzeptanzkriterien:**
  - Lesen dürfen alle mit Zugriff auf das Board, schreiben ab dem Recht „Bearbeiten“. Der Server prüft Rechte, Archiv, Bearbeitungssperre der Moderation und die Länge (20.000 Zeichen).
  - Schreiben mehrere zugleich, führt der Browser die Texte zusammen, auch bei Änderungen an mehreren Stellen. Der Server lehnt eine Speicherung auf veraltetem Stand ab, statt fremden Text zu überschreiben. Geht eine Antwort verloren, erkennt der Browser an einer zufälligen Kennung, ob seine Speicherung angekommen ist, und schreibt nichts doppelt.
  - Verglichen wird nach ganzen Wörtern, damit Löschen oder Ersetzen neben einer fremden Eingabe keine Wörter verstümmelt (geändert in 4.51.0).
  - Eingefügtes geht nicht verloren. Gelöschtes kommt nur zurück, wenn jemand anderes gleichzeitig dicht davor und dahinter etwas ersetzt hat oder die Texte sehr stark voneinander abweichen.
  - Verweise führen zu Elementen des Boards. Gespeichert werden nur die selbst gewählten Wörter oder die Art des Elements, nie sein Titel. Den aktuellen Titel zeigt jeder Browser daneben aus dem, was die Person auf dem Board sehen darf, auch im Ausdruck. Er lässt sich nicht mitkopieren. Ist das Ziel verborgen, privat oder gelöscht, fehlt er.
  - Gedruckt oder als PDF gespeichert wird über den Druckdialog, nur wenn die Person Inhalte kopieren darf.
  - Kopien des Boards übernehmen den Text, Verweise zeigen auf die neuen Elemente. In Einbettungen, auf Displays, in Vorlagenlinks und über die API erscheint er nicht.
  - Gespeichert wird nicht, wer etwas geschrieben hat. Kommentare im Notizfeld, Schreibmarken anderer Personen und ein eigener Versionsverlauf sind nicht vorgesehen. Das Wiederherstellen einer Board-Version ändert es nicht.
  - Geändert in 4.55.5: Was wegen einer Bearbeitungssperre nicht gespeichert werden konnte, geht mit ihrem Ende von selbst hinaus. Vor dem Schließen der Seite fragt der Browser auch während der Sperre nach.
  - Geändert in 4.56.5: Endet eine Bearbeitungssperre, lässt sich ein offenes Panel ohne Neuöffnen wieder bearbeiten.
  - Geändert in 4.56.8: Schreiben andere davor, bleibt die Markierung auch ohne Fokus auf denselben Wörtern. Hat sich der Text geändert, während der Link-Dialog offen war, bittet eine Meldung um eine neue Markierung.
  - Geändert in 4.56.10: Im Link-Dialog ist die vorgeschlagene Adresse markiert. Strg + Klick öffnet den angeklickten Link auch dann, wenn vorher etwas anderes markiert war.

### REQ-BOARD-036 Arbeitsbereiche
- **Seit:** 4.52.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Ein Arbeitsbereich fasst zusammengehörige Boards auf einer Übersichtsseite zusammen und gibt seinen Mitgliedern eine Rolle, die für alle enthaltenen Boards gilt.
- **Akzeptanzkriterien:**
  - Ein Arbeitsbereich hat Name (80 Zeichen), Beschreibung (2000), eine Übersichtsseite mit eigener Adresse und Abschnitte in frei wählbarer Reihenfolge, in denen Boards ebenso frei geordnet sind. Geordnet wird über Knöpfe und Menüs, vollständig mit der Tastatur. Möglich sind 50 Abschnitte, 500 Boards und 200 Einträge in der Mitgliederliste; darüber lehnt der Server ab, statt zu kürzen.
  - Mitglieder sind Personen und Teams, je mit einer Rolle: Ansehen, Kommentieren, Bearbeiten oder Verwalten. Name, Beschreibung, Abschnitte und Reihenfolge ändern Mitglieder ab „Bearbeiten“. Mitglieder verwalten und den Arbeitsbereich löschen nur Verwaltende.
  - **Wirkung auf Boards:** Die Rolle gilt für jedes enthaltene Board. „Verwalten“ wirkt dort wie „Bearbeiten“ und macht niemanden zum Besitzer. Kommen mehrere Quellen zusammen (Mitgliedschaft, Team, Arbeitsbereich, Link), zählt die höchste. Vertraulichkeitsstufe, Archiv, Sperren der Moderation und Vorgaben der Administration gelten unverändert.
  - Ein Board liegt in höchstens einem Arbeitsbereich. Hineinlegen darf nur, wer am Board Besitzerrechte und im Arbeitsbereich mindestens „Bearbeiten“ hat. Archivierte Boards und Boards im Papierkorb lassen sich nicht hineinlegen.
  - **Vorschau:** Vor dem Hineinlegen steht da, welche Personen und Teams welches Recht bekommen und dass Verwaltende später weitere Personen und Teams aufnehmen und Rollen bis „Bearbeiten“ erhöhen können. Ändern sich zwischen Vorschau und Bestätigung die Mitglieder oder der Arbeitsbereich, in dem das Board liegt, lehnt der Server ab und die Vorschau erscheint neu. Der Prüfwert dafür lässt nicht erraten, welche verborgenen Externen dabei sind.
  - **Besitzer bleiben im Bild:** Kommt eine Person oder ein Team dazu oder bekommt eine höhere Rolle, erfahren es Haupt- und Mitbesitzer der enthaltenen Boards in der Glocke, außer der handelnden Person. Je Arbeitsbereich gibt es eine Meldung, eine ungelesene wird ergänzt. E-Mails und Webhooks gibt es dazu nicht. Externe, die jemand nicht sehen soll, stehen ohne Namen darin. Wer einem schon aufgenommenen Team beitritt, wird nicht gemeldet.
  - Herausnehmen dürfen Besitzer des Boards und Verwaltende des Arbeitsbereichs. Damit endet nur der Zugriff über den Arbeitsbereich: Dürfen Bearbeitende am Board Mitglieder verwalten, bleiben Personen, die sie dort in der Zwischenzeit eingetragen haben, als Mitglieder am Board. Sie stehen im Teilen-Dialog und lassen sich dort entfernen.
  - Ordnen zwei Personen gleichzeitig um, gilt die erste Änderung. Die zweite wird abgelehnt, und die Seite lädt den neuen Stand.
  - **Entzug wirkt sofort,** auch in offenen Fenstern: beim Entfernen von Personen, Teams, Teammitgliedern und Boards, beim Herabstufen und beim Löschen des Arbeitsbereichs. Die Boards bleiben dabei bei ihren Besitzern.
  - Aufnehmen lassen sich Teams, denen man angehört, Personen aus gemeinsamen Teams und Konten über die genaue E-Mail-Adresse, mit Ratenbegrenzung. Einladungen an Adressen ohne Konto gibt es hier nicht, ebenso keine Benachrichtigung über die Aufnahme.
  - **Externe Teammitglieder** ([REQ-BOARD-031](#req-board-031-externe-teammitglieder)) erhalten über ihr Team keinen Zugang zum Arbeitsbereich. Sie lassen sich einzeln als Person aufnehmen. Andere Externe stehen für sie auch hier in keiner Liste. Ausnahme: Verwalten Externe den Arbeitsbereich, sehen sie alle Mitglieder, sonst ließe sich ein Zugang nicht entziehen. Gäste eines Boards sehen in dessen Personenlisten die Namen der Mitglieder des Arbeitsbereichs, wie bei Teams.
  - Es bleibt immer mindestens eine Person mit „Verwalten“, auch bei gleichzeitigen Änderungen; Teams zählen dafür nicht. Wird das Konto der letzten gelöscht, übernimmt die löschende Administration. Gibt es keine weiteren Mitglieder, entfällt der Arbeitsbereich.
  - Wer nicht Mitglied ist, erhält für vorhandene und nicht vorhandene Arbeitsbereiche dieselbe Antwort. Die Administration findet alle Arbeitsbereiche in einer Liste mit Verwaltenden und der Zahl der Mitglieder und Boards und kann jeden öffnen und verwalten.
  - Anlegen darf, wer Teams anlegen darf ([REQ-ADMIN-010](10-administration.md)).
  - Duplizierte Boards und Folge-Retros liegen nicht im Arbeitsbereich der Vorlage. Boards im Papierkorb erscheinen dort nicht, behalten aber ihren Platz. Beim Wiederherstellen weist ein Hinweis darauf hin, dass die Mitglieder wieder Zugriff haben.
  - Änderungen an Mitgliedern und Boards sowie das Löschen stehen im Sicherheitsprotokoll, auch wenn sie die Folge eines gelöschten Teams oder Kontos sind.
  - Lässt sich die Übersichtsseite nicht laden, steht das dort, mit einem Knopf für einen neuen Versuch.
  - Geändert in 4.56.5: Eine unbekannte Adresse bleibt beim Hinzufügen stehen, ebenso die gewählte Rolle.

### REQ-BOARD-037 Unbenutzte Boards aufräumen
- **Seit:** 4.69.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Boards, die lange niemand benutzt hat, kommen nach einer Ankündigung ins Archiv oder in den Papierkorb. Ob und wann, legt die Administration fest ([REQ-ADMIN-034](10-administration.md)). Im Zweifel bleibt ein Board stehen.
- **Akzeptanzkriterien:**
  - Als Nutzung zählen Öffnen (auch über einen Link, als Gast und über die öffentliche Schnittstelle), ein durchgehend offenes Board, jede Änderung, „Behalten“ und das Zurückholen aus Archiv oder Papierkorb. Öffnet jemand eine Retro, zählt das auch für ihre Vorgängerin, deren offene Maßnahmen dort stehen. Gespeichert wird nur der Zeitpunkt, höchstens stündlich, nicht die Person. Für Boards aus der Zeit vor 4.69.0 beginnt die Zählung mit dem Update.
  - **Ankündigung:** Besitzer und Mitbesitzer erhalten eine gesammelte Meldung in der Glocke, einen Webhook-Aufruf und, wenn eingerichtet und nicht abgeschaltet, eine E-Mail. Ohne Ankündigung wird kein Board verschoben. Die Hinweisfrist zählt nur Tage, an denen der Server lief.
  - Die Übersicht zeigt angekündigte Boards unter „Unbenutzte Boards“, mit letzter Nutzung und dem frühesten Tag. Kein Board wird früher verschoben, als dort oder in der E-Mail steht. Beim Papierkorb steht dabei, nach wie vielen Tagen dort endgültig gelöscht wird. „Behalten“ geht einzeln und für alle; der Link in der E-Mail öffnet nur die Liste.
  - Wer das Board in der Frist benutzt oder behält, beendet die Ankündigung. Dann beginnt alles von vorn, und die Meldung in der Glocke nennt es nicht mehr. Das gilt auch, wenn niemand mehr Besitzer ist, der die Ankündigung bekam.
  - **Es bleibt stehen,** was unter Aufbewahrung steht ([REQ-ADMIN-030](10-administration.md)), gerade geöffnet ist, eingebettet ist, auf einem Display läuft, einen gültigen Gast- oder Vorlagenlink hat, einen synchronisierten Bereich für ein anderes Board liefert oder keinen aktiven Besitzer mit bestätigter Adresse hat.
  - In den Papierkorb kommt ein Board nur, wenn der Hauptbesitzer ein aktives, bestätigtes Konto hat und die Ankündigung nachweislich selbst bekam: Der Mailserver hat seine E-Mail angenommen, oder er hat die Liste geöffnet. Nur er kann es dort zurückholen. Sonst kommt es ins Archiv, das auch Mitbesitzer auflösen.
  - Nach dem Verschieben nennt eine zweite Meldung die Boards und führt ins Archiv oder in den Papierkorb. Mitbesitzer erfahren beim Papierkorb stattdessen, dass nur der Besitzer es zurückholen kann. Bricht der Server nach dem Verschieben ab, holt der nächste Lauf die Meldung nach, auch bei inzwischen geänderter Regel. Ist das Board bis dahin zurückgeholt oder endgültig gelöscht, entfällt sie. Beide Meldungen nennen nur Boards, die der Person noch gehören.
  - Geändert in 4.71.6: Die zweite Meldung nennt nur Boards, die seither noch dort liegen. Beim Papierkorb stehen in der E-Mail an Mitbesitzer auch der Besitzer, sofern sie ihn sehen dürfen, und die Frist bis zum endgültigen Löschen. Endet der Server zwischen Glocke und E-Mail, verschickt sie der nächste Lauf, höchstens drei Tage später und nach dem dann geltenden Stand. Jede E-Mail geht höchstens einmal hinaus: Scheitert der Versand selbst, wiederholt ihn der Server nicht.
  - Personen ohne Besitzrechte sehen die Liste nicht und erhalten keine Meldung. Behalten dürfen nur Besitzer, Mitbesitzer und die Administration; das prüft der Server.
  - Ankündigen, Behalten und Verschieben stehen im Sicherheitsprotokoll.
