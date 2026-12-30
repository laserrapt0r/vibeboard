# 15 – Nicht-funktionale Anforderungen

### REQ-NFR-001 Sprache
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Oberfläche, E-Mails, Fehlermeldungen und Dokumentation sind auf Deutsch, in verständlicher Sprache ohne Fachjargon, wo möglich.
  - Geändert in 4.2.0: siehe [REQ-NFR-008](#req-nfr-008-mehrsprachigkeit).

### REQ-NFR-002 Browser und Geräte
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Aktuelle Versionen von Chrome/Edge, Firefox und Safari.
  - Bedienbar mit Maus, Trackpad und Touch; auf Smartphones ohne waagerechtes Scrollen der Seiten (Werkzeugleiste unten, angepasste Panels).
  - Geändert in 4.56.10: Enter, das eine Silbenkomposition bestätigt (zum Beispiel Japanisch), schickt auch in Safari nichts ab.

### REQ-NFR-003 Leistung
- **Seit:** 1.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Boards mit über 1.000 Elementen bleiben flüssig bedienbar (Rendering gebündelt pro Bildaufbau, nur geänderte Elemente werden neu gezeichnet).
  - Änderungen beim Ziehen werden gebündelt (40 ms) und pro Element zusammengefasst übertragen.
  - Geändert in 4.55.3: Das nächste Paket entsteht erst, wenn das vorige beantwortet ist. Bei langsamer Verbindung sehen andere beim Ziehen vieler Elemente weniger Zwischenstände, dafür kommt der letzte Stand früher an.
  - Aktive Boards werden im Arbeitsspeicher gehalten und nach 5 Minuten ohne Nutzung freigegeben.

### REQ-NFR-004 Wenige Abhängigkeiten, kein Build-Schritt
- **Seit:** 1.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Frontend ohne Framework und ohne Build-Schritt (ES-Module).
  - Laufzeit-Abhängigkeiten auf das Nötigste beschränkt (derzeit `pg`, `nodemailer`, `uqr`) und ohne bekannte Sicherheitslücken.

### REQ-NFR-005 Barrierearmut
- **Seit:** 1.0.0 · **Priorität:** Soll · **Status:** teilweise umgesetzt
- **Akzeptanzkriterien:**
  - Alle Schaltflächen haben eine Beschriftung oder einen Tooltip; Formulare haben zugeordnete Beschriftungen; Fehlermeldungen werden als `role="alert"` ausgegeben.
  - Tastatursteuerung für alle wichtigen Board-Funktionen.
  - Offen: vollständige Bedienbarkeit des Boards mit Screenreadern.

### REQ-NFR-006 Testbarkeit
- **Seit:** 3.1.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - `npm run test:upgrade` prüft die Datenbank-Migrationen ([REQ-OPS-004](14-betrieb-versionierung.md)).
  - `?transport=poll` erzwingt den Rückfall-Transport für Tests.

### REQ-NFR-007 Installierbare App (PWA)
- **Seit:** 4.1.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Web-App-Manifest mit Symbolen (auch „maskable“) und Designfarbe; die App lässt sich über den Browser installieren (Kontomenü „App installieren“, sobald der Browser es anbietet) und läuft im eigenen Fenster.
  - Ein Service Worker hält nur statische Dateien (Oberfläche, Skripte, Symbole) für den Offline-Fall vor – immer „Netz zuerst“, damit Updates sofort gelten. Schnittstellen, Echtzeitkanal, Dateien und Seiten mit Anmeldestatus werden nie zwischengespeichert; ohne Verbindung erscheint eine Offline-Seite.

### REQ-NFR-008 Mehrsprachigkeit
- **Seit:** 4.2.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Die Anwendung gibt es auf Englisch, Deutsch, Spanisch und Französisch.
- **Akzeptanzkriterien:**
  - Die Sprache folgt den Spracheinstellungen des Browsers (erste unterstützte Sprache). Wird keine unterstützt, gilt Englisch. Datum und Zahlen folgen der Browsersprache.
  - Übersetzt sind Oberfläche, Administration, Vorlagen, Fehlermeldungen und E-Mails.
  - E-Mails gehen in der Sprache der empfangenden Person (zuletzt beim Anmelden verwendet); bei Einladungen an Adressen ohne Konto in der Sprache der einladenden Person.
  - Inhalte der Boards werden nicht übersetzt; Vorlagen entstehen in der Sprache der Person, die sie einfügt.
  - Die Vorlagen für Impressum und Datenschutzerklärung bleiben deutsch: Sie beziehen sich auf deutsches Recht und werden vom Betreiber verantwortet.
  - Wörterbücher: `public/i18n/*.json`, Quellsprache Deutsch; `npm run check:i18n` prüft Vollständigkeit und Platzhalter.
  - Geändert in 4.56.8: Auch der Grund eines abgelehnten Bildes und die Ergebnisse der Verbindungstests kommen in der Sprache der Person.
  - Geändert in 4.65.0: Übersetzt der Browser die Seite selbst, bleiben die Boardfläche (auch eingebettet und auf Displays), die Texteingabe darauf, die Notizen zum Board und der Editor für Dokumente davon ausgenommen. So gelangt keine Übersetzung unbemerkt in den Inhalt.

### REQ-NFR-009 Barrierefreiheit
- **Seit:** 4.3.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Oberflächen außerhalb der Zeichenfläche halten WCAG 2.2 AA ein, in hellem und dunklem Design; der automatische Test mit axe-core meldet keine Verstöße.
  - Dialoge: Rolle, Titel, Fokus darin gefangen, Escape schließt, Fokus kehrt zum Auslöser zurück.
  - Menüs: Pfeiltasten, Pos1, Ende, Escape; Zustände werden maschinenlesbar gesetzt.
  - Tastaturfokus ist immer sichtbar; Sprunglinks führen zu Inhalt oder Werkzeugen; `prefers-reduced-motion` wird beachtet.
  - Meldungen und Änderungen der Auswahl werden Bildschirmlesern angesagt; `lang` folgt der Sprache der Oberfläche.
  - Die Elementliste bietet den Boardinhalt als Text; ein gewähltes Element lässt sich per Tastatur verschieben, bearbeiten und löschen.
  - Bekannte Grenze: Freies Zeichnen und das Anordnen auf der Zeichenfläche bleiben visuell. Ein Test mit echten Bildschirmlesern steht noch aus.
  - Geändert in 4.20.0: Einzeltasten-Kürzel lassen sich abschalten (WCAG 2.1.4, REQ-EDIT-025), Bilder haben eine Bildbeschreibung (WCAG 1.1.1, REQ-ELEM-026).
  - Geändert in 4.25.0: Die Elementliste ist nach Frames gegliedert (Überschriften, Reihenfolge wie im Panel „Frames“, zuletzt Inhalte
    ohne Frame) und nennt lange Texte vollständig, höchstens 2000 Zeichen.
  - Geändert in 4.25.0: Mit „Farbzeichen auf Notizen“ (Einstellungen, je Person und Browser) trägt jede Notiz unten links ein Zeichen für
    ihre Farbe (WCAG 1.4.1). Jede angebotene Farbe hat ein eigenes; andere tragen das der ähnlichsten mit einem Strich darunter. Farbauswahl
    und Filter zeigen die Zeichen als Legende, PNG, SVG und PDF wie die eigene Ansicht.
  - Geändert in 4.30.0: Von Element zu Element geht es mit der Tastatur, auch beim bloßen Ansehen: Strg+Pfeiltaste zum Nachbarn (erst
    im selben Frame, dann darüber hinaus), Alt+Bild↓ und Alt+Bild↑ in der Reihenfolge der Elementliste, Alt+Enter in den gewählten
    Frame, Alt+Umschalt+Enter zum umgebenden Frame. Alt+I nennt Anzahl und Art der Elemente und die Stelle der Auswahl. Ohne Auswahl
    beginnt Strg+Pfeiltaste in der Mitte der Ansicht. Die Ansage einer Auswahl nennt auch den Frame. Verborgene Inhalte anderer und
    eingeklappte Äste werden übersprungen.
  - Geändert in 4.31.0: „Barrierefreiheit prüfen“ untersucht die Inhalte eines Boards, siehe REQ-NFR-014.
  - Geändert in 4.55.5: Startseite, Vorlagengalerie und die Listen der Administration behalten beim Neuzeichnen den Tastaturfokus. Die gewählte Ansicht ist mit `aria-current` gekennzeichnet, gewählte Filter mit `aria-pressed`.
  - Geändert in 4.55.5: Abschnitte im Panel „Frames“ und Einträge im Panel „Kommentare“ lassen sich mit der Tastatur öffnen. Nach dem Schließen eines Dialogs über einem anderen kehrt der Fokus in den unteren zurück, nach einer länger dauernden Aktion auf ihren Knopf.

### REQ-NFR-010 Große Boards
- **Seit:** 4.10.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Auch Boards mit Tausenden Elementen lassen sich flüssig bedienen.
- **Akzeptanzkriterien:**
  - Ab 300 Elementen zeichnet der Browser nur, was in der Ansicht oder innerhalb einer Bildschirmgröße darum liegt. Exporte, Minimap, Suche und Abgleich arbeiten weiter mit allen Elementen.
  - Die Lage der Zeichenfläche wird zwischengespeichert: Abfragen beim Browser erzwingen ein neues Layout und dürfen nicht je Bild anfallen.
  - Herausgezoomt, wenn alles sichtbar ist, bleibt der Aufwand proportional zur Elementzahl.
  - Geändert in 4.55.3: Ein einzelnes Element hält das Board nicht an, auch wenn es in einem älteren Board sehr große Werte trägt. Es wird vereinfacht gezeichnet (Text gekürzt, Striche mit weniger Punkten), bleibt dabei vollständig gespeichert, auswählbar und löschbar. Gewöhnliche Elemente sehen unverändert aus.

### REQ-NFR-011 Design und Fenstergrößen
- **Seit:** 4.11.4 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Standardfarben von Text, Linien und Stift folgen dem Untergrund: auf dem dunklen Board hell, im Frame passend zu dessen Farbe. Bewusst gewählte Farben bleiben. Exporte zeigen Schwarz auf Weiß.
  - Alle Werkzeuge bleiben ab einer Fensterhöhe von rund 500 px erreichbar, die Kontextleiste bleibt im Fenster.
  - Geändert in 4.16.0: Was in Kopfzeile oder Werkzeugleiste keinen Platz findet, wandert hinter „Mehr“. Keine Leiste scrollt oder blendet Funktionen ersatzlos aus, auch nicht auf dem Handy.
  - Auf dem Handy sind Timer, Abstimmung und Moderation in der oberen Leiste erreichbar.
  - Mit Enter lässt sich mit gewähltem Werkzeug ohne Maus ein Element anlegen. Panels schließen mit Esc.

### REQ-NFR-012 Hinweise und Fehlerseiten
- **Seit:** 4.11.5 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Leere Panels und Hinweise nennen nur, was die jeweilige Rolle auch tun kann. Tasten-Tipps erscheinen nicht auf Touch-Geräten.
  - Unbekannte Adressen zeigen eine verständliche Seite mit Status 404. Fehlende Dateien bleiben schlicht.
  - Ohne Verbindung erscheint statt der Browsermeldung ein verständlicher Text; Meldungen des Servers bleiben erhalten.
  - Die Offline-Seite bemerkt selbst, wenn der Server zurück ist, und führt an die ursprüngliche Adresse zurück.
  - Sind Dateianhänge abgeschaltet, bietet die Oberfläche sie nicht an (seit 4.12.0).
  - Langes Drücken öffnet auf Touch-Geräten das Kontextmenü, auch auf iOS (seit 4.12.0).
  - Geändert in 4.55.5: Startet der Server gerade neu oder scheitert ein Seitenaufruf, erscheint eine kleine Seite mit der Meldung und der Bitte, neu zu laden, statt rohem JSON. Schnittstellen antworten unverändert. Die Offline-Seite führt auch zu Adressen mit einem Teil hinter `#` zurück.
  - Geändert in 4.71.1: Das Loslassen nach langem Drücken löst keinen Eintrag des Kontextmenüs aus.

### REQ-NFR-013 Teilnehmeransicht auf dem Handy
- **Seit:** 4.16.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Auf schmalen Bildschirmen bleibt das Board sichtbar, auch wenn Retro und Abstimmung laufen.
- **Akzeptanzkriterien:**
  - Bis 760 px Breite lassen sich Retro-Leiste, Abstimmung, privater Modus und Moderationsbanner einklappen. Wer nur teilnimmt, sieht sie zunächst eingeklappt, wer leitet, aufgeklappt. Die Wahl gilt für die Sitzung.
  - Eingeklappt bleiben Schritt, Stimmen und Knöpfe mit Aufgabe in diesem Schritt sichtbar.
  - Banner stapeln sich ohne Überlappung unter der Kopfzeile und über der Werkzeugleiste. Rückgängig und Hilfe rücken darüber.
  - Meldungen stehen auf dem Handy oben unter den Bannern und verdecken keine Leiste und kein „Weiter“.
  - Am Rechner ändert sich nichts.

### REQ-NFR-014 Inhalte auf Barrierefreiheit prüfen
- **Seit:** 4.31.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Wer ein Board gestaltet, findet Hürden für andere, ohne die Regeln zu kennen.
- **Akzeptanzkriterien:**
  - „Barrierefreiheit prüfen“ im Boardmenü listet Schrift und Linien mit zu geringem Kontrast, Bilder und Dateien ohne Bildbeschreibung sowie Frames ohne oder mit mehrfach vergebenem Titel. Ein Klick springt zum Element.
  - „Beheben“ ändert die Farbe so weit wie nötig bzw. fragt nach Beschreibung oder Titel. „Alle beheben“ korrigiert alle Kontraste in einem Rückgängig-Schritt; Fettdruck und andere Formatierungen bleiben.
  - Gesperrte Elemente werden genannt, aber nicht geändert. Wer nur ansehen darf, sieht die Liste ohne Korrekturen.
  - Verborgene Inhalte anderer erscheinen nicht. Die Prüfung läuft im Browser und sendet nichts.

### REQ-NFR-015 Betrieb bei knappem Arbeitsspeicher
- **Seit:** 4.55.3 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Große Eingaben und viele Verbindungen einzelner Personen dürfen den Server nicht für alle aufhalten oder beenden. Ehrlicher Gebrauch scheitert daran nicht.
- **Akzeptanzkriterien:**
  - Der Server zählt, was Anfragen und noch nicht abgeholte Antworten im Speicher belegen, je Person und insgesamt. Die Grenzen richten sich nach dem Speicher des Containers, ohne eine Grenze nach dem des Rechners. Bei Gästen zählt der Gastlink, ohne Anmeldung die Adresse. Kleine Anfragen (bis 256 KB) gehen immer.
  - Ist kein Platz, antwortet der Server mit 429, dem Grund `busy` und `Retry-After`, ohne etwas auszuführen. Der Browser versucht es von selbst noch einmal, Änderungen am Board gehen dabei nicht verloren. Reicht der Platz nicht für alle, weicht zuerst die Person, die am meisten belegt. Bekommen mehrere denselben Inhalt, zählt er nur einmal. Eine Antwort behält ihren Platz mindestens 30 Sekunden und länger, je größer sie ist; danach muss sie nur weichen, wenn ihn jemand braucht.
  - Vor dem Umwandeln von JSON schätzt der Server, wie viel Speicher der Inhalt braucht. Zu viele einzelne Teile lehnt er mit 413 und dem Grund `too_many_parts` ab.
  - Verbinden sich viele Personen zugleich mit einem großen Board, etwa nach einem Neustart, entsteht der Stand für jede erst, während sie ihn abholt. Niemand wartet auf langsame Leitungen anderer. Je Person laufen höchstens 6, je Gastlink höchstens 100 solcher Abholungen zugleich. Große Elemente liegen dabei nur einmal im Speicher. Verborgenes und Privates bleibt je Person getrennt.
  - Nimmt eine Gegenseite 30 Sekunden lang nichts von einer Antwort ab, endet die Verbindung. Langsame, aber stetige Leitungen sind davon nicht betroffen.
  - Der Aufwand für ein Paket von Änderungen wächst mit seiner Größe, nicht mit deren Quadrat: beim Tippen mit altem Stand, bei Abhängigkeiten zwischen Karten, Tickets, Dateien, Frames mit verborgenem Inhalt, Tabellen und Bildern. Wo das nicht reicht, begrenzt ihn ein Vorrat je Paket: Bei Texten gleicht sich dann der Browser ab und sendet die Eingabe neu, bei Tabellen gilt der Stand des Servers. Der Browser teilt große Änderungen vorher nach demselben Maß auf. Eine Zelländerung liest nur die geänderten Texte, nicht die ganze Tabelle. Passt eine von mehreren zusammengefassten Zellen nicht, gelten die übrigen.
  - Bis die Antwort auf ein Paket da ist, fasst der Browser weitere Änderungen zusammen. Was aufeinander aufbaut, etwa Tippen und Rückgängig oder ein neues Feld und Karten damit, kommt trotzdem in seiner Reihenfolge an.
  - Beim Hochladen von Aufzeichnungen und Vorschauen zählt die Zeit erst, wenn der Server einen Platz dafür hat.
  - Wer auf einem Board nicht bearbeiten darf, sendet je Paket höchstens 2 MB. Signale wie Auswahl, Laser und Reaktionen sind je Person, Board und Minute auf 8 MB begrenzt.
