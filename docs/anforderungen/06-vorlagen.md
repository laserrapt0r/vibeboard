# 06 – Vorlagen

### REQ-TPL-001 Vorlagen-Bibliothek
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Mindestens 35 fertige Vorlagen in den Kategorien Brainstorming, Meetings & Retros, Agile & Projekte, Strategie, Design & UX und Diagramme.
- **Geändert in 3.2.0:** Mindestens 65 Vorlagen; neue Kategorien:
  - **Softwareentwicklung:** Sprint-Planung, Entwicklungs-Kanban mit WIP-Limits, Definition of Ready & Done, Architektur (C4-Kontext), Sequenzdiagramm, ER-Diagramm, Event Storming, Bug-Triage, Tech-Debt-Matrix, Release-Planung, API-Design, Architekturentscheidung (ADR).
  - **Projektmanagement:** Projekt-Kick-off, Risikomatrix, RAID-Log, Projektstatus, Meilensteinplan, RACI-Matrix, Teamübergreifende Planung, Lessons Learned.
  - **IT-Service-Management:** Incident-Postmortem, Major-Incident-Lagezentrum, Problem-Analyse (Ist / Ist nicht), Change-Request & CAB, Service Blueprint, SIPOC, Wertstromanalyse, Service-Katalog, On-Call-Übergabe, Runbook, SLA-/Service-Review.
- **Geändert in 3.6.0:** Mindestens 75 Vorlagen; neue Kategorien:
  - **UML:** Klassendiagramm, Anwendungsfalldiagramm, Aktivitätsdiagramm (mit Verantwortungsbereichen), Zustandsdiagramm, Komponentendiagramm, Verteilungsdiagramm; das Sequenzdiagramm wechselt in diese Kategorie.
  - **IT-Infrastruktur:** Netzwerkplan, Rack-Belegung, Container-Plattform (Cluster).
  - **IT-Service-Management:** zusätzlich Prozessmodell (BPMN): Störung (geändert in 4.44.0: mit den Formen Pool und Lane, damit der BPMN-Export sie versteht).
- **Akzeptanzkriterien:**
  - Jede Vorlage liegt in einem benannten Frame und besteht aus normalen, bearbeitbaren Elementen.
  - Hintergrundflächen von Vorlagen sind gesperrt, damit Inhalte darauf abgelegt werden können.
  - Enthaltene Verbindungen verweisen nur auf Elemente derselben Vorlage.

### REQ-TPL-002 Vorlagen-Galerie
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Vorschaubild, Name und Beschreibung je Vorlage; Filter nach Kategorie; Suche in Name und Beschreibung.
  - Geändert in 3.1.0: Bei vielen Vorlagen (Kategorie „Alle“) scrollt die Galerie; alle Karten werden in voller Höhe dargestellt – auf Desktop und Smartphone.
  - Geändert in 4.40.0: Filter nach Sprache, hervorgehobene Vorlagen und große Vorschau, siehe [REQ-TPL-012](#req-tpl-012-angaben-zu-eigenen-vorlagen).

### REQ-TPL-003 Vorlage einfügen bzw. Board aus Vorlage
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - In der Übersicht entsteht ein neues Board aus einer Vorlage; im Board wird die Vorlage eingefügt.
  - Eingefügte Vorlagen überlappen bestehende Inhalte nicht (Platzierung rechts daneben oder darunter) und die Ansicht springt dorthin.

### REQ-TPL-004 Rechte Dritter
- **Seit:** 2.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Vorlagen nach Werken unter freien Lizenzen enthalten die erforderliche Namensnennung auf dem Board (Business Model Canvas, Lean Canvas: CC BY-SA 3.0).
  - Geschützte Marken werden nicht als Vorlagenname verwendet.
  - Geändert in 4.2.0: Die Vorlage „Angebot & Kundenprofil“ ist entfernt (Nachbildung eines geschützten Canvas ohne Erlaubnis). „Offene Themenrunde“ ersetzt einen möglicherweise geschützten Namen; „Sechs Perspektiven“ hat eine eigene Reihenfolge und eigene Farben. Hinweise der CC-Vorlagen nennen Quelle, Lizenz und Lizenzadresse gut lesbar.

### REQ-TPL-005 Weitere Retro-Vorlagen
- **Seit:** 4.1.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Neu: Seestern, DAKI, Zeitleiste, Heißluftballon, Speedcar, Offene Themenrunde, Team-Radar (Kategorie „Meetings & Retros“).

### REQ-TPL-007 Zuletzt verwendete Vorlagen zuerst
- **Seit:** 4.3.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Alle Vorlagen-Auswahlen (Galerie im Board und auf der Startseite, Schnellauswahl, „+ Neues Board“) zeigen zuletzt verwendete Vorlagen zuerst, die jüngste vorn.
  - Auch eigene Vorlagen zählen; „Leeres Board“ bleibt an erster Stelle und zählt nicht.
  - Die Reihenfolge gehört zum Konto und gilt auf allen Geräten. Die Schnellauswahl behält ihre Länge.
  - In der Galerie sind zuletzt verwendete Vorlagen gekennzeichnet; gelöschte Vorlagen werden übersprungen.

### REQ-TPL-006 Eigene Vorlagen
- **Seit:** 4.1.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Ein Board oder die Auswahl lässt sich als persönliche Vorlage oder als Vorlage eines eigenen Teams speichern (Name, Symbol, Beschreibung).
  - Geändert in 4.16.0: „Als Vorlage speichern“ steht im Boardmenü, im Menü „Mehr“ der Auswahl und im Vorlagen-Dialog.
  - Nicht übernommen werden Kommentare, Dateianhänge, Reaktionen, Autorennamen, Zuweisungen, Moderationssperren und private Inhalte. Geändert in 4.8.0: Klargestellt, dass eigene Sperren und Fixierungen erhalten bleiben; sie gehören zum Aufbau einer Vorlage. Bilder werden geprüft. Höchstens 10 MB und 100 Vorlagen je Person bzw. Team.
  - Die Galerie (Startseite und Board) zeigt sie unter „Eigene Vorlagen“ mit Vorschau. Team-Vorlagen sehen alle Mitglieder.
  - Löschen dürfen, wer sie angelegt hat, und bei Team-Vorlagen die Team-Verwaltung.
  - Geändert in 4.22.0: Aus einem Board mit eingeschränktem Kopieren speichern nur Berechtigte eine Vorlage ([REQ-BOARD-019](08-boards-teilen.md)).
  - Geändert in 4.40.0: Sprache und Schlagwörter lassen sich angeben, alle Angaben später ändern ([REQ-TPL-012](#req-tpl-012-angaben-zu-eigenen-vorlagen)).
  - Geändert in 4.55.3: Die Übersicht liest nur Angaben zu den Vorlagen, nicht ihren Inhalt.
  - Geändert in 4.55.4: Verweise auf das Herkunfts-Board bleiben ebenfalls weg, etwa die Kennungen synchronisierter Kopien, von Dokumenten und Dateien. Der Text von Dokumenten kommt weiterhin mit. Aus bestehenden Vorlagen entfallen sie beim Lesen.
  - Geändert in 4.56.2: Eine Vorlage enthält höchstens 5.000 Elemente. Größeres wird mit einer Meldung abgelehnt, nicht gekürzt. Elemente, die der Server nicht annimmt, nennt der Browser mit ihrer Zahl.
  - Geändert in 4.56.11: Eine Linie zu einem Dateianhang behält dort ein freies Ende. Linien zu privaten Elementen kommen nicht mit, denn ihre Beschriftung gehört zu deren Inhalt.

### REQ-TPL-008 Zentrale Vorlagen
- **Seit:** 4.4.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Administratoren speichern Vorlagen für die ganze Installation; sie erscheinen bei allen unter „Unsere Vorlagen“. Nur die Administration legt sie an und löscht sie (serverseitig geprüft).
  - Auf Wunsch werden nur zentrale und eigene Vorlagen angeboten.

### REQ-TPL-009 Sperren in Vorlagen
- **Seit:** 4.8.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Hintergründe von Vorlagen sind gesperrt. Beschriftungen sind nur fixiert ([REQ-EDIT-010](03-bearbeiten.md)): Ihr Text lässt sich direkt ändern.
  - Geändert in 4.15.0: Gesperrte Vorlagenteile tragen das Merkmal `backdrop` und liegen unter den Inhalten. Boards von vor 4.15.0 werden über gesperrte Elemente ohne Autor erkannt.
  - Bestehende Boards und eigene Vorlagen bleiben unverändert.

### REQ-TPL-010 Angebote zur Vorlage
- **Seit:** 4.8.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Nach dem Einfügen oder beim ersten Öffnen eines Boards aus der Vorlage erscheint ein Hinweis mit Schaltfläche: Retro-Vorlagen bieten den geführten Ablauf an, Brainstorming 10 Minuten Timer mit Privatmodus, Crazy 8s 8 Minuten Timer.
  - Nichts startet ohne Klick. Das Angebot sehen nur Personen, die steuern dürfen, und nicht, wenn bereits ein Retro-Ablauf oder Timer läuft. Läuft beim Klick inzwischen einer, bleibt er unverändert.

### REQ-TPL-011 Kanban auf dem Board
- **Seit:** 4.8.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Zieht man Karten auf dem Board in eine andere Kanban-Spalte der Vorlagen „Kanban-Board“ und „Entwicklungs-Kanban“, erhalten sie deren Überschrift als Status, ohne führendes Emoji und ohne Zusatz nach „·“ (z. B. WIP-Limit). Das lässt sich zusammen mit dem Verschieben rückgängig machen. Liegende Karten behalten nach dem Umbenennen einer Spalte ihren Status bis zum nächsten Wechsel.
  - Züge innerhalb einer Spalte und Karten außerhalb einer Spalte ändern den Status nicht. Karten aus Jira oder Azure DevOps bleiben ausgenommen: Ihr Status kommt aus dem Ticket. Geändert in 4.11.4: Eine Statusänderung in der Kanban-Ansicht verschiebt die Karte in die passende Spalte auf dem Board; Spalten des Boards bleiben dort auch leer sichtbar.
  - Geändert in 4.15.0: Eine volle Spalte wird länger, ihr Frame wächst mit; Karten liegen nicht mehr aufeinander. Darf die Spalte nicht wachsen (Sperre der Moderation), läuft sie nach unten über. Neue Karten erhalten den Status der Spalte, in der sie entstehen.
  - Gantt-Diagramm und Zeitleiste bestehen aus Karten mit Terminen. Die Lage auf dem Board ändert die Termine nicht.

### REQ-TPL-012 Angaben zu eigenen Vorlagen
- **Seit:** 4.40.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Eigene, Team- und zentrale Vorlagen tragen eine Sprache und bis zu 8 Schlagwörter. Die Suche der Galerie findet sie. Mitgelieferte Vorlagen entstehen in der Sprache der Oberfläche und gelten beim Filtern als solche.
  - Der Sprachfilter erscheint, sobald es Vorlagen in mehr als einer Sprache gibt.
  - Die Lupe an einer Vorlage zeigt eine große Vorschau mit Beschreibung, bevor etwas entsteht.
  - Die Administration hebt bis zu 12 zentrale Vorlagen hervor. Sie stehen in der Galerie vorn und in einer eigenen Kategorie.
  - Name, Beschreibung, Sprache und Schlagwörter ändert, wer die Vorlage löschen darf. Der Inhalt bleibt dabei unverändert.

### REQ-TPL-013 Vorlagenlink
- **Seit:** 4.40.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Ein Link gibt ein Board als Vorlage weiter, ohne Zugriff auf das Board selbst.
- **Akzeptanzkriterien:**
  - Besitzer und Mitbesitzer erstellen ihn im Teilen-Dialog, sofern die Administration es erlaubt (Standard: aus): 1 bis 365 Tage gültig (Vorgabe 30), für 1 bis 1000 Kopien (Vorgabe 100), höchstens 10 gültige je Board. Er erscheint nur einmal und ist jederzeit widerrufbar.
  - Gespeichert ist nur der Hash. Die Kennung steht hinter `#` und erscheint in keinem Protokoll.
  - Ohne Anmeldung verrät die Seite nichts über das Board. Angemeldet zeigt sie Name, Symbol, Beschreibung und die Person, die den Link erstellt hat. Erst die Bestätigung legt eine Kopie an, die der aufrufenden Person gehört. Gäste können das nicht.
  - Die Kopie enthält nur die Felder einer festen Liste je Elementart, die sie mit der Einbettung teilt. Sie entspricht dem Stand beim Aufruf. Private Elemente aller Personen, verborgene Bereiche, Kommentare, Namen, Zuständige und Personenspalten, Reaktionen und Status fehlen, Dateianhänge kommen mit. Das Speicherkontingent der aufrufenden Person gilt.
  - Ist die erstellende Person nicht mehr Besitzer oder Mitbesitzer oder wird ihr Konto gesperrt, ist der Link endgültig widerrufen. Bekommt sie das Recht zurück, lebt er nicht wieder auf. Der Server prüft das beim Aufruf und noch einmal beim Speichern der Kopie.
  - Die Höchstzahl gilt auch bei gleichzeitigen Aufrufen. Eine gescheiterte Kopie zählt nicht.
  - Hat die Administration Link-Freigaben abgeschaltet oder verlangt sie ein Kennwort dafür, ruhen Vorlagenlinks. Schaltet sie Vorlagenlinks ab, sind nach einer Rückfrage alle widerrufen.
  - Im Inkognito-Modus des Boards entstehen weder Links noch Kopien. Widerrufen geht weiterhin; die Liste der Links nennt so lange niemanden.
    - Geändert in 4.55.4: Das gilt auch, wenn der Modus erst beginnt, während eine Kopie auf ihren Platz wartet.
  - Im Papierkorb ruhen die Links eines Boards. Wird es wiederhergestellt, gelten sie mit ihrer alten Frist weiter. Wer das nicht möchte, widerruft sie vorher. Beim endgültigen Löschen entfallen sie.
  - Höchstens 50.000 Elemente und 300 MB, wie beim Duplizieren von Ordnern ([REQ-BOARD-029](08-boards-teilen.md)). Ein größeres Board wird abgelehnt, ohne eine Kopie zu zählen.
  - Höchstens 20 Kopien je Stunde und Person. Ungültige, abgelaufene, aufgebrauchte und widerrufene Links erhalten dieselbe Antwort.
  - Erstellen, Widerrufen und Kopieren stehen im Sicherheitsprotokoll. Wer eine Kopie anlegt, erfährt die Person, die den Link erstellt hat, nicht; sie sieht nur die Anzahl.
  - Geändert in 4.55.7: Nach einer Störung bietet die Seite „Erneut versuchen“ an, statt den Link zu verwerfen.

### REQ-TPL-014 Layout-Bausteine
- **Seit:** 4.42.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Fertige kleine Anordnungen beschleunigen den Aufbau eines Boards.
- **Akzeptanzkriterien:**
  - „Layout-Baustein einfügen …“ im Boardmenü und im Kontextmenü zeigt neun Bausteine mit Vorschau, etwa drei Schritte, Zeitstrahl, Gegenüberstellung, Kennzahlen und Organigramm.
  - Ein Baustein kommt auf freie Fläche, ist gruppiert und ausgewählt und besteht aus gewöhnlichen, frei änderbaren Elementen. Einfügen ist ein Schritt für Rückgängig.

### REQ-TPL-015 Vorlagen für ganze Bereiche
- **Seit:** 4.47.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Wiederkehrende Vorhaben brauchen oft mehrere Boards. Sie lassen sich zusammen speichern und anlegen.
- **Akzeptanzkriterien:**
  - „Ordner als Vorlage speichern …“ im Ordnermenü übernimmt alle Boards des Ordners, die die Person kopieren darf, höchstens 30, zusammen 20.000 Elemente und 15 MB, gemessen am ungepackten Inhalt. Lassen sich einzelne nicht kopieren, fragt der Browser nach, bevor etwas entsteht.
  - Gespeichert ist je Board, was ein Vorlagenlink weitergäbe (REQ-TPL-013), dazu ohne Dateianhänge. Private Elemente aller Personen, verborgene Bereiche, Kommentare und Angaben zu Personen fehlen.
  - Die Vorlage ist persönlich oder gehört einem Team. Externe Teammitglieder verwenden sie, legen aber keine an. Löschen darf, wer sie angelegt hat, im Team auch die Verwaltung. Je Person und je Team sind 30 möglich. Ihre Größe zählt zum Speicherkontingent der Person, die sie angelegt hat ([REQ-ADMIN-018](10-administration.md)).
  - „Bereich aus Vorlage …“ unter „Neues Board“ legt alle Boards in einem neuen persönlichen Ordner an, alles oder nichts. Sie gehören der Person und sind nicht freigegeben.
  - Links zwischen den Boards der Vorlage führen danach zu den neuen Boards, Links auf andere Boards bleiben.
  - Die Vertraulichkeitsstufe jedes Boards gilt auch für das neue ([REQ-ADMIN-026](10-administration.md)). Wird die Stufe gelöscht, tritt an ihre Stelle dieselbe wie bei Boards.
  - Speichern und Anlegen laufen als Vorgang wie das Duplizieren von Ordnern, je Person einer. Rechte prüft der Server zu Beginn und noch einmal vor dem Speichern.
  - Geändert in 4.55.3: Der Server lehnt das Verwenden ab, wenn die Boards nach dem Einsetzen der Verweise zusammen über 45 MB groß würden.

### REQ-TPL-016 Vorlagenpakete
- **Seit:** 4.47.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Eigene Vorlagen lassen sich als Datei in eine andere Installation mitnehmen, ohne Dienst nach außen.
- **Akzeptanzkriterien:**
  - Ausgeben lassen sich Vorlagen und Bereichsvorlagen, die die Person verwaltet: höchstens 50 Vorlagen und 10 Bereiche. Enthält ein Bereich ein Board, dessen Stufe Kopieren oder Links verbietet, lehnt der Server ab.
  - Das Paket nennt keine Personen, Kennungen von Boards oder Stufen. Links auf diese Installation, in interne Netze und E-Mail-Adressen werden verdeckt, in Elementen ebenso wie in Namen, Beschreibungen, Schlagwörtern, Kartenfeldern und Ebenen. Das gilt auch ohne „https://“, für andere Protokolle, IP-Adressen und Netzfreigaben (`\\server\freigabe`). Begleitdaten in PNG, JPEG und WebP entfallen. Nicht erkennen lassen sich Namen von Personen, Telefonnummern, Rechnernamen ohne Endung, interne Seiten unter öffentlicher Adresse und Inhalte von Bildern; der Dialog sagt das. SVG und GIF gehen unverändert mit.
  - Eingelesene Vorlagen sind immer persönlich. Es wird alles oder nichts übernommen.
  - Der Server behandelt eine eingelesene Datei als nicht vertrauenswürdig: Er begrenzt Größe (16 MB), Verschachtelung, Zahl der Werte und Mengen, prüft jedes Element wie beim Speichern auf einem Board und jedes Bild auf Typ und Schadsoftware. Gerechnet wird beim Einlesen und Ausgeben in einem eigenen Prozess mit Grenzen für Zeit (20 s) und Speicher, ohne Umgebungsvariablen und immer nur für ein Paket zugleich. Bricht er ab, läuft der Server weiter.
  - Ein Paket ist eine einzelne JSON-Datei, kein Archiv. Ausgeben und Einlesen stehen im Sicherheitsprotokoll.
  - Geändert in 4.55.3: Sind alle Plätze zum Verarbeiten belegt, wartet das Paket bis zu 45 Sekunden, bevor der Server es ablehnt.
