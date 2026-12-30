# 12 – Datei-Uploads und Virenschutz

### REQ-UPL-001 Virenscan aller hochgeladenen Dateien
- **Seit:** 3.1.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Jede hochgeladene Datei wird vor dem Speichern und Verteilen auf Schadsoftware geprüft.
- **Akzeptanzkriterien:**
  - Geprüft werden:
    - Bilder, die per Upload, Drag & Drop oder Zwischenablage in ein Board gelangen
    - Bilder in importierten Boards (JSON) und beim einmaligen Import alter Daten
    - Vorschaubilder
    - Geändert in 4.1.0: Dateianhänge (PDF, Office, Text), deren PDF-Vorschauen und Bilder in eigenen Vorlagen
    - Geändert in 4.26.0: Bilder in Kommentaren
    - Geändert in 4.71.0: Dateien und Bilder an Karten ([REQ-PROJ-017](16-projektarbeit.md)), Bilder in der gespeicherten Fassung ohne Begleitdaten
    - Geändert in 4.62.0: Visio-Schablonen für Formenpakete der Administration ([REQ-ADMIN-014](10-administration.md)), im Original vor dem Umwandeln
    - Geändert in 4.42.0: SVG-Dateien für Formenpakete, für die der Administration ([REQ-ADMIN-014](10-administration.md)) und für eigene Formen
      ([REQ-ELEM-044](02-elemente.md)). Geprüft wird jede Originaldatei vor dem Bereinigen, eine nach der anderen. Ist der Scanner nicht erreichbar, endet der Aufruf sofort.
  - Die Prüfung erfolgt mit ClamAV über das clamd-Protokoll (INSTREAM).
  - Infizierte Dateien werden abgelehnt:
    - Das Element wird nicht gespeichert und nicht an andere verteilt.
    - Bei der hochladenden Person wird es wieder entfernt; sie sieht eine Meldung mit dem Namen des Funds.
    - Der Vorgang erscheint im Sicherheitsprotokoll.
  - Bereits geprüfte, saubere Dateien werden anhand ihres Hashs nicht erneut geprüft (z. B. beim Verschieben eines Bildes).

### REQ-UPL-002 Automatisch aktualisierte Virensignaturen
- **Seit:** 3.1.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Im Standard-Setup (docker compose) läuft ClamAV als eigener Dienst; `freshclam` aktualisiert die Signaturen selbstständig mehrmals täglich, die Signaturen liegen in einem eigenen Volume.
  - Die Administration zeigt Version und Datum der Signaturen und warnt, wenn sie älter als drei Tage sind.

### REQ-UPL-003 Verhalten ohne Scanner
- **Seit:** 3.1.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Ist kein Scanner eingerichtet, werden Uploads standardmäßig abgelehnt (abschaltbar: „Uploads ohne Virenscanner sperren“).
  - Ist der Scanner vorübergehend nicht erreichbar, werden Uploads standardmäßig abgelehnt (fail-closed), mit der Bitte, es später erneut zu versuchen; optional abschaltbar.
  - Geändert in 4.55.6: Auch mit Docker Compose schaltet ein leeres `CLAMAV_HOST=` in der `.env` den Scanner ab. Fehlt die Zeile, gilt der mitgelieferte Dienst.
  - Beim einmaligen Import alter Daten beim Start werden Bilder nur bei nachgewiesener Schadsoftware verworfen.

### REQ-UPL-004 Prüfung des Dateityps
- **Seit:** 3.1.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Erlaubt sind PNG, JPEG, GIF, WebP und SVG als eingebettete Data-URL.
  - Der Inhalt muss zum angegebenen Typ passen (Signaturbytes bzw. `<svg`), sonst wird die Datei abgelehnt.
  - Externe Bildadressen werden nicht übernommen.
  - Geändert in 4.37.0: Die Liste der gespeicherten Formate ist unverändert. Andere Formate wandelt der Browser vorher um ([REQ-ELEM-011](02-elemente.md)). Der Browser erkennt den Typ dafür am Inhalt.

### REQ-UPL-005 Protokollierung der Prüfergebnisse
- **Seit:** 3.8.1 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Jede Prüfung einer hochgeladenen Datei ist nachvollziehbar.
- **Akzeptanzkriterien:**
  - Für jede Prüfung entsteht ein Eintrag im Anwendungsprotokoll (Komponente `uploads`) mit Ergebnis (`clean`, `cached`, `infected`, `type_rejected`, `no_scanner`, `unscanned`, `error`, `error_accepted`), Art der Datei (Bild, Import, Vorschaubild, Tonspur, Formenpaket und andere), Größe, den ersten 16 Zeichen des SHA-256-Hashs, Dauer und Benutzer-ID – nie den Dateiinhalt.
  - Geändert in 4.42.0: Bei vielen Dateien in einem Aufruf (Formenpakete) stehen falsche Dateitypen in einem gemeinsamen Eintrag mit ihrer Anzahl, ebenso alles, was nach dem ersten Fehlschlag ungeprüft angenommen wurde. Funde stehen immer einzeln da.
  - Geändert in 4.55.3: Das gilt auch für Bilder in Importen und in Änderungen am Board. Nach 20 Funden in einem Aufruf prüft der Server die übrigen Bilder nicht mehr, lehnt sie ab und vermerkt sie gemeinsam mit ihrer Anzahl.
  - Stufen: sauber = `info`, aus dem Zwischenspeicher = `debug`, abgelehnt oder ohne Scanner angenommen = `warn`, Ausfall des Scanners = `error`.
  - Im Sicherheitsprotokoll stehen zusätzlich Funde und abgelehnte Dateitypen („Upload abgelehnt“) sowie Dateien, die bei nicht erreichbarem Scanner ungeprüft angenommen wurden („Upload ungeprüft angenommen“, nur wenn die Administration das erlaubt).
  - Die Übersicht der Administration nennt neben blockierten auch ungeprüft angenommene Uploads der letzten 30 Tage.

### REQ-UPL-006 Dokumente auf dem Board prüfen
- **Seit:** 4.4.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Bei PDF-Dateien lassen sich alle Seiten (höchstens 50) als gesperrte Bilder in einem Frame auf das Board legen; darauf lässt sich kommentieren und zeichnen, der Frame kann zur Freigabe.
  - Office-Dateien funktionieren genauso, wenn der optionale Umwandlungsdienst eingerichtet ist (`OFFICE_CONVERTER_URL`). Sonst erscheint die Funktion nicht.
  - Die Seiten laufen wie alle Bilder durch die Upload-Prüfung.
  - Geändert in 4.55.3: Die Ansicht zählt zu den begrenzten Abrufen (600 in 10 Minuten je Person). Umwandlungen in PDF laufen höchstens drei zugleich, weitere warten; das Ergebnis darf höchstens 64 MB groß sein.

### REQ-UPL-007 Bild oder Datei über eine Webadresse einfügen
- **Seit:** 4.37.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Ein öffentlich erreichbares Bild oder Dokument kommt ohne Umweg über den eigenen Rechner auf das Board.
- **Akzeptanzkriterien:**
  - „Über Webadresse einfügen …“ gibt es nur, wenn die Administration es einschaltet ([REQ-ADMIN-023](10-administration.md)), und nur für Bearbeitende mit Konto.
  - Der Server lädt die Adresse. Bilder (höchstens 10 MB) speichert der Browser danach wie jedes eingefügte Bild. Dokumente legt der Server als Dateianhang ab, mit denselben Regeln für Typ, Größe, Anzahl und Kontingent wie beim Hochladen.
  - Der Typ zählt nach dem Inhalt. Webseiten und SVG werden abgelehnt, auch unter der Endung eines Dokuments. Bei Textdateien heißt das: In den ersten 8 KB steht kein Merkmal einer Webseite oder SVG-Datei (etwa `<html>`, `<body>`, `<script>`, `<svg>`), auch nicht nach Kommentar, Leerraum oder Kodierungskennung. Texte, die solche Beispiele weiter vorn zeigen, werden deshalb ebenfalls abgelehnt; was erst später im Text steht, prüft der Server nicht. Dateien liefert er ohnehin nur als Download aus.
  - Die Adresse selbst wird nicht gespeichert. Nur ihr letzter Teil wird zum Namen, und nur, wenn er auf eine bekannte Endung endet, die zum Inhalt passt. Sonst heißt das Eingefügte „Bild“ oder „Datei“, denn dieser Teil kann ein Geheimnis sein. Rechnername und Angaben hinter `?` oder `#` gehen nie in den Namen ein.
  - Alles läuft durch den Virenscan.
  - Rechte, Archiv und Einstellung prüft der Server vor und nach dem Abruf.
  - Den Schutz beim Abruf beschreibt [REQ-SEC-020](11-sicherheit.md).

### REQ-UPL-008 Liste der Dateien eines Boards
- **Seit:** 4.37.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Alle Dateianhänge eines Boards an einer Stelle finden und aufräumen.
- **Akzeptanzkriterien:**
  - „Dateien auf diesem Board“ zeigt Name, Größe, wer die Datei wann hochgeladen hat und jede Fundstelle, die ein Klick ansteuert. Herunterladen lässt sich, was die Kopierregel des Boards erlaubt. Eingefügte Bilder sind keine Dateien und stehen in der Elementliste.
  - Liegt eine Datei nur in privaten Elementen oder verborgenen Bereichen anderer, fehlt sie ganz, auch in Zahl und Gesamtgröße. Gibt es daneben sichtbare Fundstellen, erscheinen nur diese.
  - Dateien ohne Element sehen nur die Person, die sie hochgeladen hat, und der Besitzer.
  - Bei anonymen Beiträgen fehlt der Name.
  - Löschen dürfen der Besitzer und, mit Bearbeitungsrecht, wer die Datei hochgeladen hat. Die Elemente verschwinden mit, samt angeschlossener Verbinder. Ist eines davon gesperrt, auch über seine Ebene oder die Moderation, oder ist das Board archiviert, bleibt alles, wie es ist.
  - Braucht eine Version oder ein aufbewahrtes gelöschtes Element die Datei noch, kann nur der Besitzer sie löschen, nach einer zweiten Bestätigung. Dieselbe Ablehnung erhält, wer eine Datei löschen will, die auch in einem für ihn verborgenen Bereich liegt. Später Wiederhergestelltes zeigt die Datei als nicht verfügbar.
  - Kopien des Boards haben eigene Dateien und bleiben unberührt. Vorlagen enthalten keine Dateien.
  - Eine Datei, die noch auf keinem Element liegt und vor weniger als zehn Minuten hochgeladen wurde, kann nur löschen, wer sie hochgeladen hat.
  - Steckt die Datei in einem privaten Beitrag einer anderen Person, erfährt der Besitzer diesen Grund und kann sie nach dem Aufdecken löschen.
  - Ein Element verweist nur auf Dateien dieses Boards, die die Person sehen darf. Das prüft der Server beim Anlegen und bei jeder Änderung. Ein vorhandenes Element wird weder zur Datei noch von einer Datei zu etwas anderem. Während des Löschens nimmt er keine neuen Verweise auf die Datei an.
  - Geändert in 4.55.1: Eine Datei ohne Element auf dem Board können auch über ihre Kennung nur die hochladende Person, der Besitzer und wer das Element gelöscht hat abrufen. War das gelöschte Element für alle sichtbar, holt es weiterhin zurück, wer bearbeiten darf.
  - Geändert in 4.71.0: Karten mit der Datei als Anhang ([REQ-PROJ-017](16-projektarbeit.md)) zählen als Fundstelle. Beim Löschen der Datei bleiben sie stehen und verlieren nur den Anhang.
  - Geändert in 4.71.1: War eine Datei je an einem anonymen Beitrag zu sehen, bleibt der Name für andere dauerhaft verborgen, auch wenn nur noch eine Kopie mit Namen sie zeigt. Ist der Beitrag gelöscht oder verborgen, sieht die hochladende Person ihren Namen weiter. Steckt die Datei zugleich in einem privaten oder verborgenen anonymen Beitrag und offen in einem mit Namen, ändert sich für andere nichts, bis der anonyme Beitrag selbst zu sehen ist: Sonst verriete ihn der fehlende Name. Kopien eines Boards nennen an jeder Datei die Person, der die Kopie gehört.
  - Geändert in 4.71.2: Das gilt auch, wenn der anonyme Beitrag nie zu sehen war, etwa weil er noch privat gelöscht oder die Datei vorher von ihm gelöst wurde, und für jede Datei, die hochgeladen wird, während Beiträge ohne Namen entstehen, auch wenn sie nie an einen Beitrag kommt. Ist die Datei offen in einem Beitrag mit Namen zu sehen, ändert ein privater oder gelöschter anonymer Beitrag daran weiter nichts. Hochladende sehen ihren eigenen Namen, außer solange sie ein anonymes Element mit der Datei auf dem Board sehen: Dann nennt die Liste niemanden.

### REQ-UPL-009 Bilder im Web suchen
- **Seit:** 4.42.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Bearbeitende suchen Bilder und legen sie als Kopie auf das Board.
- **Akzeptanzkriterien:**
  - Es gibt den Eintrag nur, wenn die Administration ihn freigibt ([REQ-ADMIN-025](10-administration.md)), nur für Bearbeitende mit Konto und nicht im Inkognito-Modus.
  - Alle Anfragen stellt der Server, auch die für Vorschaubilder. Der Anbieter erhält Suchwort und Sprache, keine Angaben zu Person oder Board. Der Server fragt nur Adressen des Anbieters über https ab, auch nach Weiterleitungen, mit demselben Schutz wie beim Einfügen über Webadressen ([REQ-SEC-020](11-sicherheit.md)).
  - Abrufen lassen sich nur Bilder aus einer eigenen Suche der letzten 24 Stunden. Unbekannte, abgelaufene und von anderen gefundene Bilder beantwortet der Server gleich (410).
  - So lange merkt sich der Server im Arbeitsspeicher Suchwörter und Treffer ohne Bezug zur Person, wie es der Anbieter verlangt, und je Person die Nummern der
    gefundenen Bilder. Bekannte Einschränkung: Ein Wort, das schon jemand gesucht hat, wird schneller beantwortet. Wer es war, ist nicht zu erkennen.
  - Vorschaubilder lädt der Server höchstens sechs zugleich, jedes nur einmal, weitere warten. Eine Trefferseite erscheint dadurch vollständig.
  - Der Dialog nennt Herkunft und Urheber. Das gewählte Bild wird am Inhalt erkannt, auf Schadsoftware geprüft und als gewöhnliches Bild gespeichert; Urheber und Nummer stehen in seinem Namen, die Schlagwörter in seiner Beschreibung.
  - Je Person höchstens 30 Suchen und 30 Bilder in zehn Minuten, für den ganzen Server zusammen 60 je Minute.
  - Bewegte Bilder (GIF) gehören nicht dazu.

### REQ-UPL-010 Dateien aus Nextcloud und WebDAV
- **Seit:** 4.49.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Bearbeitende wählen eine Datei aus ihrer eigenen Nextcloud oder einem anderen WebDAV-Server und legen sie als Kopie auf das Board.
- **Akzeptanzkriterien:**
  - Den Eintrag gibt es nur, wenn die Administration ihn freigibt ([REQ-ADMIN-029](10-administration.md)), nur für Bearbeitende mit Konto und nicht im Inkognito-Modus.
  - Jede Person verbindet ihr eigenes Konto. Bei Nextcloud meldet sie sich auf deren Seite an, vibeboard erhält ein App-Kennwort. Sonst gibt sie Benutzername und App-Kennwort ein. Falsche Angaben werden nicht gespeichert.
  - Der Dialog zeigt Ordner und Dateien mit Größe und Datum, höchstens 2000 je Ordner, und sagt, wenn etwas fehlt. Einträge mit unzulässigem Namen oder unbrauchbaren Angaben nennt er als Anzahl.
  - Es wird nur gelesen. Auf dem Board liegt eine Kopie, spätere Änderungen am Original kommen nicht an.
  - Für die Datei gelten Dateityp, Größe, Virenscan und Kontingent wie beim Hochladen. SVG-Dateien gehen nicht. Rechte am Board, Archiv und Freigabe der Funktion prüft der Server vor und nach dem Abruf.
  - Trennen löscht die Zugangsdaten und widerruft ein App-Kennwort, das bei der Anmeldung im Browser entstand. Kopien auf Boards bleiben.
  - Je Person höchstens 60 Dateien und 300 Ordner in zehn Minuten.
  - Getestet mit einem nachgebauten Server, nicht mit einer echten Nextcloud.
  - Geändert in 4.55.2: Antwortet die Nextcloud beim Trennen nicht, holt der Server den Widerruf nach ([REQ-SEC-023](11-sicherheit.md)).
