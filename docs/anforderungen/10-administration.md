# 10 – Administration

### REQ-ADMIN-001 Zugang
- **Seit:** 2.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Die Administration unter `/admin` und alle Admin-Schnittstellen sind nur für Administratoren zugänglich (Prüfung auf dem Server).
  - Ist die Zwei-Faktor-Pflicht aktiv, ist sie für Administratoren ohne Zwei-Faktor-Anmeldung gesperrt; die Seite bietet die Einrichtung an.
  - Geändert in 4.56.5: Nicht gespeicherte Änderungen gehen nicht mehr still verloren: Ein Wechsel des Bereichs und das Schließen der Seite fragen nach. Nach dem Einrichten der verpflichtenden Zwei-Faktor-Anmeldung öffnet sich der Bereich von selbst.

### REQ-ADMIN-002 Übersicht
- **Seit:** 2.0.0, erweitert in 3.0.0 und 3.1.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Kennzahlen:
    - Benutzer nach Status, Anteil mit Zwei-Faktor-Anmeldung, unbestätigte Konten
    - fehlgeschlagene Anmeldungen (24 h)
    - Boards und Elemente, Personen online, Sitzungen
    - Datenbankgröße und PostgreSQL-Version
    - Version und Laufzeit
    - Virenscanner-Status mit Signaturstand und Anzahl blockierter Uploads (30 Tage)
  - Hinweise bei wartenden Freigaben, fehlendem Mailserver, fehlender öffentlicher Adresse, vielen Fehlanmeldungen, fehlendem, nicht erreichbarem oder veraltetem Virenscanner.
  - Versionshistorie der letzten Upgrades ([REQ-OPS-003](14-betrieb-versionierung.md)).
  - Geändert in 3.3.0 – Abschnitt „System“ mit Live-Metriken (alle 5 Sekunden, Verlauf der letzten 10 Minuten als Diagramm):
  - Geändert in 4.56.1: Beim Arbeitsspeicher des Containers zählt Zwischenspeicher für Dateien, den das System jederzeit freigibt, nicht mit.
    - CPU-Auslastung von vibeboard (bezogen auf die verfügbaren Kerne bzw. das Container-Limit), CPU des Hosts, Systemlast
    - Arbeitsspeicher von vibeboard (gesamt und JavaScript-Heap) sowie Belegung des Containers (cgroup-Limit) bzw. des Hosts
    - Reaktionszeit der Ereignisschleife (Mittelwert und 99-%-Wert)
    - freier Speicherplatz für Anwendung und Sicherungsverzeichnis
    - Datenbankverbindungen, Poolgröße, Cache-Trefferquote
    - Echtzeit-Verbindungen, aktive Boards, Boards im Arbeitsspeicher
    - Laufzeit von vibeboard und Host, Node.js-Version, Betriebssystem
    - Kacheln mit Engpässen (CPU über 80 %, Speicher über 90 %, Ereignisschleife über 50 ms, weniger als 10 % freier Speicherplatz) werden rot hervorgehoben.
    - Die Metriken liefert `GET /api/admin/metrics`, nur für Administratoren.

### REQ-ADMIN-003 Benutzerverwaltung
- **Seit:** 2.0.0, erweitert in 3.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Liste mit Name, E-Mail (bestätigt/unbestätigt, ausstehende Änderung), Rolle, Status, Zwei-Faktor, Anzahl Boards, letzte Anmeldung.
  - Suche und Filter (wartend, unbestätigt, deaktiviert, Administratoren, ohne Zwei-Faktor).
  - Benutzer anlegen – bevorzugt per Einladungs-Mail (72 h gültiger Link zum Festlegen des Kennworts), alternativ mit Kennwort.
  - Bearbeiten (Anzeigename, E-Mail, Rolle, Status, neues Kennwort), freischalten, deaktivieren/aktivieren, Adminrechte vergeben/entziehen.
  - Bestätigungsmail erneut senden oder E-Mail manuell bestätigen.
  - Link zum Kennwort-Zurücksetzen (24 h, per Mail oder zum Weitergeben).
  - Zwei-Faktor-Anmeldung zurücksetzen, alle Sitzungen beenden.
  - Löschen mit Wahl, ob die Boards übertragen oder mitgelöscht werden.
  - Geändert in 4.0.0: Anlegen und Bearbeiten mit Name und E-Mail-Adresse (beide Pflicht, der Name muss nicht eindeutig sein; eine vorhandene Adresse kann nicht entfernt werden). Die Übersicht zeigt die Zahl der Konten ohne E-Mail-Adresse und einen Hinweis bei vermutlich falsch erkannten IP-Adressen ([REQ-SEC-008](11-sicherheit.md)).
  - Der letzte aktive Administrator kann weder herabgestuft, deaktiviert noch gelöscht werden – auch bei gleichzeitigen Änderungen.
  - Administratoren können eigene Rolle und eigenen Status nicht über den Dialog ändern.
  - Geändert in 4.15.0: Ohne Mailserver bietet „Benutzer anlegen“ keine Einladung per E-Mail an, das Kennwort ist vorgewählt.
  - Geändert in 4.29.0: Boards mit Mitbesitzern gehen beim Löschen eines Kontos an diese ([REQ-BOARD-021](08-boards-teilen.md)); der Dialog weist darauf hin.
  - Geändert in 4.55.1: „Sperre übernehmen“ macht aus einer Sperre der Benutzerverwaltung (SCIM) eine der Administration; dann hebt SCIM sie nicht mehr auf. Beim Herabstufen enden lokale Sitzungen, wenn sich nur die Administration lokal anmelden darf.
  - Geändert in 4.55.2: Lässt sich beim Löschen eines Kontos samt Boards ein Board nicht löschen, liegt es im Papierkorb der löschenden Person. Die übrigen werden gelöscht, das Sicherheitsprotokoll nennt die Zahl.
  - Geändert in 4.55.3: Die Liste lädt seitenweise. Suche und Filter arbeiten auf dem Server und finden auch Konten, die noch nicht geladen sind.
  - Geändert in 4.55.5: Nach einer Änderung bleiben Suche, Filter und nachgeladene Zeilen der Liste erhalten. „Kennwort jetzt festlegen“ verlangt ein Kennwort.
  - Geändert in 4.55.7: Konten mit einer Adresse ohne Punkt in der Domain (aus einem internen Verzeichnis) lassen sich bearbeiten. Geprüft wird nur eine neue Adresse.
  - Geändert in 4.56.1: Umlaute stehen in Namenslisten bei ihrem Grundbuchstaben (Voraussetzung: ICU-Sortierung der Datenbank, im mitgelieferten Container vorhanden). Springt beim Blättern ein Eintrag nach vorn oder fällt einer weg, laden die Listen der Administration neu, statt einen auszulassen. Treffen mehrere Änderungen zusammen, kann ein Eintrag bis zum nächsten Laden fehlen.
  - Geändert in 4.56.5: „Freischalten“ sagt bei unbestätigter Adresse, dass die Bestätigung noch fehlt; beides geht auch in einem Schritt.

### REQ-ADMIN-004 Allgemeine Einstellungen
- **Seit:** 2.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Name der Instanz, öffentliche Adresse (für Links in E-Mails), Registrierungsmodus, Benachrichtigung der Admins über wartende Registrierungen.
  - Geändert in 4.55.2: Hat inzwischen jemand anderes denselben Bereich geändert, wird ein Formular der Administration abgelehnt, statt die fremde Änderung zu überschreiben. Schickt eine Anfrage mehrere Bereiche, werden alle gespeichert oder keiner. Seiten aus der Zeit vor dem Upgrade bitten um Neuladen. Scheitert nach dem Speichern eine Folge davon, etwa das Widerrufen von Links, sagt es die Meldung; erneutes Speichern wiederholt sie.

### REQ-ADMIN-005 Sicherheitseinstellungen
- **Seit:** 3.0.0, erweitert in 3.1.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Kennwort-Mindestlänge, Pwned-Passwords-Abgleich, Wegwerf-Domains sperren, eigene Sperr- und Erlaubnislisten für Domains.
  - Zwei-Faktor-Pflicht für Administratoren (nur aktivierbar, wenn das eigene Konto sie nutzt).
  - Virenscan: Status, „Uploads ohne Virenscanner sperren“, „bei nicht erreichbarem Scanner trotzdem annehmen“.
  - Geändert in 4.55.1: Die Zwei-Faktor-Pflicht gilt nicht nur für die Verwaltung, sondern für alle Vorrechte: fremde Boards, Teams, Arbeitsbereiche und Zugriffstokens. Bis zum Einrichten arbeitet die Person mit dem, was ihr gehört oder freigegeben ist, und wird im Konto darauf hingewiesen. Das Einrichten ist immer möglich, auch mit dem Notzugang. Offene Verbindungen betroffener Konten bauen sich beim Einschalten neu auf. Was sie nur kraft dieser Vorrechte für fremde Boards und Teams angelegt haben (Displays, Einladungen, Einladungslinks, Webhooks), endet oder ruht, auch beim Upgrade einer Installation mit schon eingeschalteter Pflicht. Ein rein externes Konto braucht den Faktor nur dann nicht, wenn es ausschließlich mit Keycloak, SAML oder Kerberos verknüpft ist; bei Zugriffstokens zählt dafür jede Verknüpfung, auch LDAP.
  - Geändert in 4.55.5: Ungültige Einträge in den Domainlisten (etwa mit Platzhalter) werden beim Speichern mit Meldung abgelehnt statt weggelassen. Domains mit Umlauten werden in die Schreibweise der Mailadressen umgesetzt.
  - Geändert in 4.55.7: Die eigene Zwei-Faktor-Anmeldung ist nur beim Einschalten der Pflicht nötig, nicht für jede spätere Änderung an den Sicherheitseinstellungen.
  - Geändert in 4.56.3: Der Text zur Liste erlaubter Domains nennt, wofür sie gilt: Registrierung, Einladungen und Änderungen der Adresse, nicht für Konten aus Anmeldediensten, SCIM oder von der Administration.
  - Geändert in 4.66.0: Die Zwei-Faktor-Pflicht lässt sich auf alle Konten ausdehnen, die sich mit einem Kennwort von vibeboard anmelden ([REQ-AUTH-020](09-konten-anmeldung.md)).

### REQ-ADMIN-006 Mailserver
- **Seit:** 2.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - SMTP-Host, Port, Verschlüsselung (STARTTLS, SSL/TLS, keine), Benutzer, Kennwort, Absender, Zertifikatsprüfung.
  - Testmail mit den Formularwerten auch vor dem Speichern; das gespeicherte Kennwort wird nur an den gespeicherten Server gesendet.
  - Das gespeicherte Kennwort wird nie an den Browser zurückgegeben.
  - Geändert in 4.55.4: Auch eine geänderte Verschlüsselung oder Zertifikatsprüfung verlangt für die Testmail das Kennwort erneut. Dasselbe gilt beim Speichern: Neue Angaben zu Server, Port, Benutzer, Verschlüsselung oder Zertifikatsprüfung brauchen das Kennwort neu, oder das gespeicherte wird entfernt.
  - Geändert in 4.55.5: Scheitert die Testmail, nennt die Meldung den Grund des Mailservers.

### REQ-ADMIN-007 Boards
- **Seit:** 2.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Alle Boards mit Besitzer, Elementen, Mitgliedern, Freigabe, Personen online und letzter Änderung.
  - Besitzer ändern (offene Verbindungen erhalten sofort die neuen Rechte) und löschen.
  - Geändert in 4.20.0: Beim Ändern des Besitzers bleibt die bisherige Person mit der Rolle „Bearbeiten“ Mitglied, die neue wird benachrichtigt, und der Wechsel steht im Aktivitätsverlauf (wie [REQ-BOARD-012](08-boards-teilen.md)).
  - Geändert in 4.55.3: Die Listen der Boards und Arbeitsbereiche laden seitenweise, die Suche arbeitet auf dem Server.
  - Geändert in 4.55.5: Löschen legt das Board in den Papierkorb der besitzenden Person; Rückfrage und Liste sagen das. Gelöschte Boards sind als „im Papierkorb“ gekennzeichnet.
  - Geändert in 4.56.5: Boards im Papierkorb haben keinen Link zum Öffnen mehr.
  - Geändert in 4.66.0: Eine Auswahl zeigt nur die Boards im Papierkorb, zuletzt gelöschte zuerst, mit der Zahl der verbleibenden Tage oder dem Hinweis auf eine Aufbewahrung. Die Administration kann sie wiederherstellen oder nach einer Rückfrage endgültig löschen, auch von gelöschten Konten. Unter Aufbewahrung ist endgültiges Löschen nicht möglich. Das Sicherheitsprotokoll nennt die besitzende und die handelnde Person.

### REQ-ADMIN-008 Sicherheitsprotokoll
- **Seit:** 3.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Protokolliert:
    - Anmeldungen, Fehlanmeldungen und falsche Zwei-Faktor-Codes
    - Abmeldungen und Registrierungen
    - E-Mail-Bestätigung, Kennwort- und E-Mail-Änderungen
    - Zwei-Faktor an/aus und Verwendung von Wiederherstellungscodes
    - beendete Sitzungen und Admin-Aktionen
    - abgelehnte Uploads und Upgrades der Anwendung
    - Geändert in 4.20.0: Besitzwechsel von Boards sowie Zugriffsanfragen und ihre Entscheidung
  - Je Eintrag: Zeitpunkt, Ereignis, betroffene Person, handelnde Person, IP-Adresse, Browser, Details – nie Kennwörter oder Tokens.
  - Suche nach Benutzer oder IP, Filter nach Ereignis, Nachladen älterer Einträge.
  - Aufbewahrung 12 Monate.
  - Geändert in 4.36.0: Dazu kommen Abmeldungen wegen Untätigkeit, Zuordnungen von Domains zu Teams, Einladungslinks für Teams und Beitritte darüber.
  - Geändert in 4.56.3: Dazu kommt das erneute Verschicken der Bestätigungsmail durch die Administration.
  - Geändert in 4.56.4: Auch Adress- und Rollenwechsel durch Anmeldedienste und SCIM sowie neue Wiederherstellungscodes stehen im Protokoll. Konten mit lokalem Kennwort erhalten bei neuer Adresse eine E-Mail an die bisherige, bei neuen Codes geht eine E-Mail an die Person.
  - Geändert in 4.56.8: Alle Einträge sind übersetzt; `npm run check:i18n` prüft das.
  - Geändert in 4.66.0: Mehrere Ereignisse lassen sich zugleich auswählen, dazu ein Zeitraum in Tagen (Zeitzone des Browsers, beide Tage eingeschlossen).
  - Geändert in 4.66.0: Die Auswahl lässt sich als CSV-Datei herunterladen, höchstens 100.000 Einträge je Datei; bei mehr nennt eine Meldung den Grund. Die Zeiten stehen in UTC. Inhalte gelten in einer Tabellenkalkulation nie als Formel. Der Abruf steht mit Auswahl und Zahl der Einträge im Protokoll, bevor die Datei hinausgeht. Bricht er ab, speichert der Browser nichts.

### REQ-ADMIN-009 Rechtstexte
- **Seit:** 3.1.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Siehe [REQ-LEGAL-001](13-datenschutz-rechtliches.md).

### REQ-ADMIN-010 Zusammenarbeit
- **Seit:** 3.7.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Bereich „Zusammenarbeit“: E-Mails bei Erwähnungen/Antworten/Zuweisungen (Standard: an), Gastzugang (Standard: aus) mit längster Gültigkeit (Standard 30 Tage), wer Teams anlegen darf (Standard: alle), Aufzeichnungen erlauben (Standard: an) mit Höchstdauer (Standard 10 Minuten, höchstens 30).
  - Geändert in 4.1.0: zusätzlich Dateianhänge erlauben (Standard: an) mit größter Datei (Standard 20 MB, höchstens 100), Aufbewahrung im Papierkorb (Standard 30 Tage; seit 4.27.0 auch für gelöschte Elemente), Webhooks erlauben (Standard: aus) und interne Webhook-Ziele zulassen (Standard: aus).
  - Abschalten des Gastzugangs erfordert eine Bestätigung und beendet sofort alle Gastzugänge.
  - Geändert in 4.16.0: Dazu kommen die Gaststufe „Beiträge“ (Standard: aus) und die Höchstzahl eigener Notizen je Gast (Standard 50, höchstens 500), siehe [REQ-BOARD-011](08-boards-teilen.md).
  - Geändert in 4.20.0: Dazu kommt „Zugriffsanfragen erlauben“ (Standard: an), siehe [REQ-BOARD-013](08-boards-teilen.md).
  - Geändert in 4.55.0: Dazu kommt „Kamerabild in Aufzeichnungen erlauben“ (Standard: aus), siehe [REQ-COLLAB-035](04-zusammenarbeit.md).
  - Geändert in 4.52.0: Wer Teams anlegen darf, darf auch Arbeitsbereiche anlegen ([REQ-BOARD-036](08-boards-teilen.md)).
  - Geändert in 4.21.0: Dazu kommt „Dauerhaften Chat auf allen Boards anbieten“ (Standard: an), siehe [REQ-COLLAB-021](04-zusammenarbeit.md). Abgeschaltet ist der Chat weder les- noch beschreibbar, vorhandene Nachrichten bleiben gespeichert.
  - Die Übersicht zeigt die Zahl der Teams und aktiven Gastzugänge; Gäste zählen nicht als Benutzer.
  - Geändert in 4.22.0: Dazu kommt „Kennwort für Link-Freigaben verlangen“ (Standard: aus), siehe [REQ-ADMIN-016](#req-admin-016-kennwort-für-links-verlangen).
  - Geändert in 4.26.0: Dazu kommt „Gäste dürfen Bilder an Kommentare anhängen“ (Standard: aus), siehe [REQ-COLLAB-023](04-zusammenarbeit.md).
  - Geändert in 4.29.0: Dazu kommen die Regeln unter „Teilen“, siehe [REQ-ADMIN-017](#req-admin-017-regeln-für-freigaben).
  - Geändert in 4.36.0: Dazu kommen „Einladungslinks für Teams“ (Standard: aus), siehe [REQ-BOARD-023](08-boards-teilen.md), und die Teams nach Domain, siehe [REQ-ADMIN-021](#req-admin-021-teams-nach-e-mail-domain).
  - Geändert in 4.37.0: Dazu kommt „Bilder und Dateien über eine Webadresse einfügen“ (Standard: aus), siehe [REQ-ADMIN-023](#req-admin-023-einfügen-über-webadressen-freigeben).
  - Geändert in 4.40.0: Dazu kommen „Vorlagenlinks“ (Standard: aus), siehe [REQ-TPL-013](06-vorlagen.md).
  - Geändert in 4.47.0: Dazu kommen Ton und Video (Standard: an, bis 25 MB), siehe [REQ-ELEM-049](02-elemente.md), und Sprachnachrichten in Kommentaren (Standard: aus), siehe [REQ-COLLAB-034](04-zusammenarbeit.md).
  - Geändert in 4.56.3: Der Schalter für E-Mails sagt, dass er für alle Benachrichtigungen gilt, und zählt sie auf. Die E-Mail beim Teilen eines Boards nimmt er aus.

### REQ-ADMIN-011 Anmeldung
- **Seit:** 4.3.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Der Bereich „Anmeldung“ konfiguriert lokale Anmeldung, Umgang mit neuen Konten, Sitzungsdauer, Direktweiterleitung, Keycloak, LDAP und Kerberos.
  - Geheimnisse werden nie ausgeliefert; ein leeres Feld behält den gespeicherten Wert.
  - Je Methode prüft ein Test die gespeicherten Einstellungen; bei LDAP zeigt er die Zuordnung für eine Beispielperson.
  - Die Benutzerverwaltung zeigt verknüpfte Methoden, gibt Admin-Konten für die Verknüpfung frei und löst Verknüpfungen, sofern ein Kennwort besteht.
  - Geändert in 4.55.1: Wird die lokale Anmeldung auf die Administration beschränkt, enden bestehende lokale Sitzungen anderer Konten.

### REQ-ADMIN-012 Designvorgaben
- **Seit:** 4.4.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Akzentfarbe sowie die Farben für Formen, Text und Notizen sind einstellbar; die Auswahl zeigt dann nur diese Farben. Bestehende Elemente bleiben unverändert.
  - Schrift auf der Akzentfarbe und Links passen sich an, damit der Kontrast nach REQ-NFR-009 erhalten bleibt.
  - Geändert in 4.18.0: Unter „Formenpakete“ legt die Administration fest, welche Pakete verfügbar sind. Standard: alle eingebauten. Die Grundformen lassen sich nicht abschalten. Abgeschaltete Pakete verschwinden aus Menü, Panel und persönlicher Verwaltung, vorhandene Elemente bleiben unverändert. Das gilt auch für das Paket „Allgemeine Symbole“.
  - Geändert in 4.19.0: Die Liste umfasst auch Kubernetes, IT und Technik, Elektrotechnik und Verfahrenstechnik (REQ-ELEM-024). Eigene Pakete verwaltet REQ-ADMIN-014.
  - Geändert in 4.36.0: Logo, Kopfzeile, Willkommenstext und Hilfe-Link regelt [REQ-ADMIN-022](#req-admin-022-erscheinungsbild). Knöpfe folgen weiterhin der Akzentfarbe und erhalten einen Rand, wenn der Kontrast zum Hintergrund unter 3:1 liegt.

### REQ-ADMIN-013 Anbindungen
- **Seit:** 4.4.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Die Administration verwaltet Verbindungen zu Jira und Azure DevOps mit Test. Tokens werden nie ausgeliefert.
  - Geändert in 4.28.1: Die Seite listet alle verknüpften Boards mit Abfrage und Projekt. Ruhende Verknüpfungen lassen sich freigeben, alle lösen.
  - Geändert in 4.55.4: Tokens mit Steuerzeichen lehnt der Server ab, ohne Benutzername auch solche mit Zeichen außerhalb von ASCII. Scheitert ein Aufruf, nennt das Protokoll nur die Art des Fehlers.

### REQ-ADMIN-014 Eigene Formenpakete
- **Seit:** 4.19.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Die Administration legt eigene Symbolpakete für alle an, etwa aus den offiziellen Symbol-Downloads von AWS, Azure oder Google Cloud. vibeboard liefert diese Symbole nicht mit, ihre Nutzung richtet sich nach den Bedingungen des Herstellers.
- **Akzeptanzkriterien:**
  - Unter „Design & Vorlagen“ → „Eigene Formenpakete“ lassen sich ein ZIP-Archiv oder beliebig viele SVG-Dateien importieren. Das Archiv wird im Browser gelesen, auch mit mehreren Tausend Einträgen. Nur SVG-Dateien gehen weiter.
  - Der Import erkennt den Aufbau der Archive von AWS, Azure und Google Cloud, übernimmt Gruppen und lesbare Namen und nimmt je Symbol eine Größe (bevorzugt 64, helle statt dunkle Fassung). Andere Archive gruppieren nach Ordnern.
  - Vor dem Hochladen zeigt der Dialog Anzahl, Gruppen und den erkannten Aufbau. Name und „Herkunft und Lizenz“ sind vorbelegt und änderbar. Das Ergebnis nennt die übernommenen Symbole und jede abgelehnte Datei mit Grund.
  - Der Server bereinigt jede Datei (`lib/svg-clean.js`): Erlaubt sind nur Formen, Gruppen, Verläufe, Beschneidungen, Masken und Text mit geprüften Werten. Skripte, Ereignisse, Links, Bilder, eingebettetes HTML, Animationen, Filter, externe Verweise und XML-Entitäten fallen weg oder führen zur Ablehnung. Verweise gelten nur innerhalb der Datei, ihre Kennungen bekommen ein Präfix. Gespeichert und ausgeliefert wird nur die bereinigte Baumstruktur, nie die Datei. `npm run test:svg` prüft das mit Angriffsmustern.
  - Grenzen: 512 KB je Datei, 4000 Elemente je Zeichnung, 3000 Symbole und 24 MB je Paket, 50 Pakete. Hochgeladen wird in Portionen zu höchstens 100 Dateien.
  - Pakete lassen sich umbenennen, ergänzen und löschen. Anlegen und Ändern ist der Administration vorbehalten und steht im Sicherheitsprotokoll. Lesen dürfen alle Angemeldeten einschließlich Gästen, da Boards die Symbole jedem zeigen, der sie sehen darf.
  - Eigene Pakete erscheinen im Panel nach den eingebauten, mit Suche, Gruppen und Herkunft. Jede Person kann sie unter „Formen verwalten“ abwählen. Die Symbole behalten ihre Farben.
  - Ein gelöschtes Paket hinterlässt auf Boards Platzhalter mit „Symbol fehlt“, ohne Fehler. Eine Änderung am Paket gilt nach dem nächsten Laden.
  - Ein Element trägt nur den Namen `cu-<Paket>-<Nummer>`. Der Server entfernt mitgeschickte Zeichnungen.
  - Geändert in 4.55.5: Scheitert das Hochladen, füllt „Importieren“ dasselbe Paket weiter, statt ein zweites anzulegen. Das gilt auch für eigene Formen.
  - Geändert in 4.60.0: Lange Pfade und Punktlisten bleiben erhalten. Eine Zeichnung über 256 KB lehnt der Server mit Grund ab, kein Teil fehlt stillschweigend.
  - Geändert in 4.55.5: Die Nummer eines gelöschten Symbols wird nicht wieder vergeben. Boards zeigen dafür „Symbol fehlt“, nie ein anderes Symbol.
  - Geändert in 4.62.0: Der Import liest auch Visio-Schablonen (`.vssx`, bis 50 MB, höchstens 50 auf einmal), einzeln oder in einem ZIP-Archiv. Der Server prüft jede im Original auf Schadsoftware, erst dann wandelt der Browser sie um. Gespeichert wird die Schablone nicht. Übernommen werden Umrisse mit Bögen und Splines, Farben, Verläufe, Gruppen und Schrift in der Zeichnung. Eingebettete Bilder und das ältere Format `.vss` gehen nicht, der Dialog sagt es. Vereinfachtes (Muster, Pfeilspitzen, einzelne Kurven, gemischte Schrift) und Beschädigtes ist je Symbol vermerkt. Schatten und Beschriftungen neben der Zeichnung entfallen ohne Vermerk. Eine beschädigte Schablone hält die übrigen der Datei nicht auf, und der Rechenaufwand je Datei ist begrenzt.
  - Geändert in 4.62.0: Vor dem Speichern zeigt der Dialog jedes Symbol so, wie der Server es ablegen würde, mit Suche, Filter und Auswahl einzeln, je Gruppe oder für alle angezeigten. Abgelehnte und unvollständige Symbole sind gekennzeichnet. Fehlt ein eingebettetes Bild, ist das Symbol abgewählt. Name, Gruppe und Stichwörter lassen sich ändern. Ziel ist ein neues oder ein vorhandenes Paket.
  - Geändert in 4.62.0: Dieselbe Zeichnung erkennt der Server in allen Paketen der Administration, unabhängig vom Namen. Sie ist abgewählt und nennt das Paket. Bei gleichem Namen im Zielpaket und anderem Bild gilt eine Wahl für alle oder je Symbol: überspringen (Vorgabe), ersetzen oder beide behalten. Ersetzt wird zuerst das Symbol derselben Gruppe, jedes höchstens einmal. Ersetzen behält die Nummer, bestehende Boards zeigen nach dem nächsten Laden das neue Bild. Geht beim Import nur die Antwort des Servers verloren, legt der nächste Versuch nichts doppelt an (bis zu eine Stunde lang, solange der Server nicht neu startet).
  - Geändert in 4.62.0: Zahlen am Ende eines Dateinamens gelten nur als Größe, wenn sie ein übliches Maß sind (16 bis 1024). „Switch 2960“ und „Switch 3750“ bleiben zwei Symbole. Der Dialog nennt, wie viele weitere Größen und Farben entfallen.
  - Geändert in 4.62.0: Eine Liste verlinkt Seiten der Hersteller mit Format und Hinweis zu den Bedingungen. vibeboard lädt von dort nichts selbst.
  - Geändert in 4.63.0: Die Liste nennt 15 weitere Quellen, alphabetisch sortiert, Sammlungen am Ende. Lassen sich Schablonen eines Herstellers nicht übernehmen (eingebettete Bilder, Format `.vss`), steht es dabei. Inoffizielle Quellen sind als solche gekennzeichnet.
  - Geändert in 4.64.0: Der Import liest auch das ältere Format `.vss` (Visio 2000 bis 2010) mit denselben Grenzen und demselben Virenscan. Dieselbe Schablone ergibt aus `.vss` und `.vssx` dieselbe Zeichnung. Noch ältere Fassungen und Schablonen mit Makros (`.vssm`) lehnt der Dialog mit Grund ab.
  - Geändert in 4.64.0: Eingebettete Metadateien (EMF, EMF+) werden als Vektorgrafik nachgezeichnet: Umrisse, Farben, Verläufe, Ausschnitte und Schrift. Pixelbilder entfallen, das Symbol ist dann gekennzeichnet und abgewählt. Kleine Pixelflächen, die nur einen gleichmäßigen Verlauf zeigen, werden zum Verlauf. Passt eine Zeichnung nicht in die Größengrenze, entfallen zuerst die feinsten Einzelheiten, mit Vermerk am Symbol. Verlaufsmuster älterer Schablonen erscheinen als Verlauf.
  - Geändert in 4.64.0: Beschädigte oder feindliche Dateien enden mit einem Fehler oder einem Vermerk. Ein beschädigter Teil hält die übrigen Schablonen der Datei nicht auf. Symbole, denen dadurch oder wegen ihres Umfangs Teile fehlen, sind abgewählt. Entpackte Menge, Tiefe, Zahl der Datensätze und Rechenschritte sind je Datei begrenzt.

### REQ-ADMIN-015 Öffentliche API verwalten
- **Seit:** 4.21.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Unter „Anbindungen“ lässt sich die öffentliche API ein- und ausschalten (Standard: aus). Abschalten wirkt sofort auf alle Tokens; sie bleiben erhalten und gelten nach dem Einschalten wieder.
  - Eine Übersicht zeigt die Tokens aller Personen mit Name, Anfang, Umfang, Ablauf und letzter Verwendung, nie den Klartext oder Hash. Jedes lässt sich widerrufen.
  - Änderung des Schalters und Widerruf stehen im Sicherheitsprotokoll.

### REQ-ADMIN-016 Kennwort für Links verlangen
- **Seit:** 4.22.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Unter „Zusammenarbeit“ gibt es den Schalter „Kennwort für Link-Freigaben verlangen“ (Standard: aus).
  - Eingeschaltet lehnt der Server neue Link-Freigaben und Gastlinks ohne Kennwort ab (400 `link_password_required`), auch für die Administration. Ein vorhandenes Kennwort lässt sich ändern, aber nicht entfernen, solange der Link gilt.
  - Bestehende Freigaben und Gastlinks bleiben unverändert. Ohne Kennwort sind sie im Teilen-Dialog und in der Spalte „Zugriff“ der Board-Verwaltung als „ohne Kennwort“ erkennbar.

### REQ-ADMIN-017 Regeln für Freigaben
- **Seit:** 4.29.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Die Administration begrenzt, wie weit Boards über ihren Link offenstehen.
- **Akzeptanzkriterien:**
  - Unter „Zusammenarbeit → Teilen“ stehen: vorgeschlagene Rolle beim Einladen (Standard: bearbeiten), höchste Stufe für Link-Freigaben (Standard: bearbeiten, also keine Einschränkung; „Keine Link-Freigaben“ schaltet sie ab) und die Frist, nach der ungenutzte Link-Freigaben enden (Standard: 0 = nie, höchstens 3650 Tage).
  - Der Server lehnt höhere Stufen mit 403 `link_max` ab, auch für die Administration. Eine strengere Stufe senkt bestehende Freigaben sofort, nach einer Rückfrage; betroffene Verbindungen werden mit der neuen Rolle aufgebaut. Wird die Vorgabe später gelockert, bleiben sie gesenkt.
  - Als Nutzung zählen Aufrufe (auch über die öffentliche API) und offene Verbindungen von Personen, die ihr Recht nur über den Link haben, ebenso das Ändern der Freigabe. Vorschaubilder in der Übersicht zählen nicht. Gespeichert wird je Board nur der Zeitpunkt, auf etwa eine Stunde genau. Geprüft wird beim Ändern der Einstellung und stündlich.
  - Mitglieder, Teams und Gastlinks sind nicht betroffen. Ein gesetztes Kennwort bleibt für eine spätere Freigabe erhalten.
  - Gesenkte und beendete Freigaben stehen im Sicherheitsprotokoll.

### REQ-ADMIN-018 Speicherkontingent je Konto
- **Seit:** 4.31.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Ein einzelnes Konto kann den Speicher des Servers nicht aufbrauchen.
- **Akzeptanzkriterien:**
  - „Speicher je Konto (MB)“ begrenzt Dateianhänge, Kommentarbilder und Aufzeichnungen eines Kontos zusammen, über alle Boards. Standard: 0 = unbegrenzt.
  - Es zählt, wer hochgeladen hat; bei kopierten Boards das Konto, dem die Kopie gehört. Uploads von Gästen und gelöschten Konten zählen für den Besitzer des Boards. Bilder auf der Zeichenfläche und Vorschaubilder zählen nicht. Dateien in Kopien, die vor 4.31.0 entstanden, zählen weiter für das Konto, das sie hochgeladen hat.
  - Der Server lehnt Uploads und Kopien über der Grenze mit 413 ab, auch bei gleichzeitigen Uploads. Eine abgelehnte Kopie hinterlässt kein Board.
  - Wird die Grenze gesenkt, bleiben vorhandene Dateien erhalten; Neues ist erst wieder möglich, wenn Platz ist.
  - Das Profil zeigt den eigenen Stand. Andere Konten sehen ihn nicht.
  - Geändert in 4.47.0: Auch Sprachnachrichten und selbst angelegte Bereichsvorlagen zählen dazu.
  - Geändert in 4.55.3: Eigene Vorlagen zählen nicht zum Kontingent. Sie sind auf 100 je Konto und 10 MB je Vorlage begrenzt.

### REQ-ADMIN-019 Linkvorschau und eingebettete Inhalte freigeben
- **Seit:** 4.32.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Die Administration entscheidet, ob der Server fremde Seiten aufruft und von welchen Anbietern Inhalte geladen werden.
- **Akzeptanzkriterien:**
  - Unter „Zusammenarbeit“ lässt sich die Linkvorschau einschalten. Standard: aus. Abgeschaltet lehnt der Server die Anfrage mit 403 ab.
  - Eine Liste nennt die Hosts, deren Inhalte eingebettet werden dürfen, höchstens 100 mit zusammen 3000 Zeichen, auch als `*.example.com` für alle Unterdomains. Standard: leer, dann wird nichts eingebettet.
  - Ungültige Einträge (IP-Adressen, Ports, `*.com`, andere Zeichen) lehnt der Server mit einer Meldung ab, die den Eintrag nennt.
  - Wird ein Host entfernt, bleiben vorhandene Karten erhalten, ihr Inhalt lädt nach dem nächsten Öffnen des Boards nicht mehr.
  - Ohne neue Einstellungen verhalten sich bestehende Installationen wie vorher.

### REQ-ADMIN-020 Einbetten von Boards und Konferenzen freigeben
- **Seit:** 4.35.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Die Administration entscheidet, ob Boards auf anderen Seiten erscheinen und ob Boards auf Konferenzen verweisen.
- **Akzeptanzkriterien:**
  - Einbetten ist von Haus aus aus. Eingeschaltet wirkt es erst, wenn mindestens eine Seite eingetragen ist (Hostname oder `*.example.com`, höchstens 100 mit zusammen 3000 Zeichen, immer https). Ungültiges lehnt der Server ab.
  - Abschalten widerruft nach einer Rückfrage alle Einbettungen. Ist die Liste leer, sind Link-Freigaben abgeschaltet oder ist ein Kennwort für Links Pflicht, ruhen sie nur.
  - Die Frist für ungenutzte Link-Freigaben (REQ-ADMIN-017) gilt auch für Einbettungen. Solange sie ruhen oder das Board im Papierkorb liegt, läuft sie nicht; danach beginnt sie neu.
  - Konferenzen sind von Haus aus aus. Ein eigener Konferenzserver (https) ist wahlweise eintragbar; ohne ihn lassen sich nur Adressen hinterlegen.
  - Ohne neue Einstellungen verhalten sich bestehende Installationen wie vorher.

### REQ-ADMIN-021 Teams nach E-Mail-Domain
- **Seit:** 4.36.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Wer eine Adresse der eigenen Organisation hat, ist ohne Einladung im passenden Team.
- **Akzeptanzkriterien:**
  - Nur die Administration ordnet einem Team Domains zu, höchstens 50 je Team und 500 insgesamt. Team-Verwaltende sehen die Domains ihres Teams.
  - Verglichen wird die ganze Domain. Unterdomains zählen nur, wenn sie selbst eingetragen sind. Umlautdomains werden in Punycode gespeichert und verglichen. Eine Kontoadresse zählt nur, wenn ihre Domain schon in Normalform dasteht: Unsichtbare Zeichen, volle Breite oder Leerraum ergeben keine Firmendomain.
  - Bekannte öffentliche Mailanbieter verlangen eine zweite Bestätigung, Wegwerf-Domains werden abgelehnt.
  - Beitreten können nur freigeschaltete Konten mit bestätigter Adresse. Adressen aus SSO, LDAP und SCIM gelten nach den dort vorhandenen Regeln als bestätigt, von der Administration bestätigte ebenso, auch die von Konten aus der Zeit vor 3.0.0. Darauf weisen die Zuordnung und die Einstellung „ohne Bestätigungsvermerk vertrauen“ hin. Gäste sind ausgenommen.
  - Die Rolle ist immer die einfache Mitgliedschaft. Eine bestehende Rolle ändert sich nicht.
  - Bestehende Konten treten mit der nächsten Anmeldung bei, nicht rückwirkend beim Anlegen der Zuordnung.
  - Ändert jemand die eigene Adresse und bestätigt sie, gilt die neue Domain sofort. Bestehende Mitgliedschaften bleiben.
  - Wird eine Zuordnung gelöscht, bleiben die Mitglieder im Team.
  - Wer das Team verlassen hat oder entfernt wurde, wird nicht wieder aufgenommen. Eine persönliche Einladung hebt das auf.

### REQ-ADMIN-022 Erscheinungsbild
- **Seit:** 4.36.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Die Instanz trägt das Aussehen der eigenen Organisation.
- **Akzeptanzkriterien:**
  - Einstellbar sind Logo, Farbe der Kopfzeile, Willkommenstext auf der Boardübersicht und ein Hilfe-Link mit eigener Beschriftung. Ohne Einstellungen sieht alles aus wie vorher.
  - Der Server nimmt nur PNG, JPEG und WebP bis 300 KB und 2000 × 2000 Pixel an, geprüft an den Bilddaten und auf Schadsoftware. SVG rechnet der Browser vor dem Hochladen in ein Bild um; der Server speichert und liefert kein SVG.
  - Schrift und Symbole der Kopfzeile passen sich an die gewählte Farbe an, in hellem und dunklem Design.
  - Der Willkommenstext ist reiner Text. Jede Person kann ihn ausblenden; ein geänderter Text erscheint wieder.
  - Der Hilfe-Link nimmt nur http- und https-Adressen ohne Zugangsdaten an und öffnet sich in einem neuen Tab.
  - Vor der Anmeldung sichtbar sind Name, Logo und Farben. Willkommenstext und Hilfe-Link erhalten nur Personen mit Konto, keine Gäste.

### REQ-ADMIN-023 Einfügen über Webadressen freigeben
- **Seit:** 4.37.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Ob der Server Dateien von fremden Adressen lädt, entscheidet die Administration.
- **Akzeptanzkriterien:**
  - Der Schalter steht unter „Zusammenarbeit“ und ist unabhängig von der Linkvorschau. Standard: aus. Abgeschaltet lehnt der Server die Anfrage mit 403 ab.
  - Sind Dateianhänge abgeschaltet, lassen sich nur Bilder einfügen.
  - Eigene Netze mit öffentlichen Adressen sperrt `BLOCKED_NETWORKS`.
  - Die Vorlage der Datenschutzerklärung enthält einen Abschnitt dazu.

### REQ-ADMIN-024 Eigene Formen freigeben
- **Seit:** 4.42.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Die Administration entscheidet, ob Personen und Teams eigene Formen hochladen dürfen.
- **Akzeptanzkriterien:**
  - Der Schalter steht unter „Zusammenarbeit“. Standard: an, denn die Dateien werden bereinigt und bleiben bei Person oder Team.
  - Abgeschaltet nennt der Server keine Pakete mehr und lehnt Lesen, Hochladen und Ändern mit 403 ab. Die Pakete bleiben gespeichert und erscheinen nach dem Einschalten wieder; Bilder auf Boards bleiben.

### REQ-ADMIN-025 Bildsuche freigeben
- **Seit:** 4.42.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Die Administration kann eine Bildsuche beim Anbieter Pixabay anbieten.
- **Akzeptanzkriterien:**
  - Standard: aus. Einschalten geht nur mit einem eigenen API-Schlüssel. Der Schlüssel lässt sich ersetzen und entfernen, die Oberfläche und das Protokoll zeigen ihn nie.
  - Abgeschaltet fehlen die Menüeinträge, und der Server lehnt Anfragen mit 403 ab.
  - Die Vorlage der Datenschutzerklärung enthält einen Abschnitt dazu.

### REQ-ADMIN-026 Vertraulichkeitsstufen festlegen
- **Seit:** 4.46.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Die Administration legt fest, welche Stufen Boards tragen können und was sie unterbinden ([REQ-BOARD-030](08-boards-teilen.md)).
- **Akzeptanzkriterien:**
  - Höchstens 20 Stufen mit Name, Farbe, Grenzen und Rangfolge; weiter unten heißt vertraulicher. Ohne Stufen ist die Funktion aus, das ist der Standard.
  - Verbietet eine höhere Stufe weniger als eine niedrigere, weist die Liste darauf hin.
  - Die Verwaltung sagt ausdrücklich, dass importierte und aus Vorlagen angelegte Boards die Standardstufe erhalten.
  - Eine Stufe kann Standard für neue Boards sein. Boards ohne Stufe erhalten sie nur nach ausdrücklicher Bestätigung.
  - Strengere Grenzen gelten nach einer Rückfrage sofort für alle Boards der Stufe. Löschen verlangt bei benutzten Stufen eine Angabe, was die Boards stattdessen erhalten.
  - Die Übersicht zeigt je Stufe die Zahl der Boards und die ohne Stufe. Die Boardliste zeigt die Stufe und lässt sich danach filtern.
  - Herabstufen dürfen Besitzer und Administration oder nur die Administration (Einstellung, Standard: beide).
  - Jede Änderung steht im Sicherheitsprotokoll.
  - Geändert in 4.55.3: Der Standard für vorhandene Boards wird in Portionen gesetzt. So hält er andere Änderungen an Boards nicht auf.

### REQ-ADMIN-027 Aktivitätsfeed freigeben
- **Seit:** 4.46.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Die Administration entscheidet, ob es den Feed auf der Startseite gibt ([REQ-BOARD-033](08-boards-teilen.md)).
- **Akzeptanzkriterien:**
  - Beide Schalter sind standardmäßig aus: der Feed selbst und die Namen in laufenden Sitzungen.
  - Die Datenschutz-Vorlage beschreibt den Feed ([REQ-LEGAL-001](13-datenschutz-rechtliches.md)).

### REQ-ADMIN-028 Boards auf Displays freigeben
- **Seit:** 4.48.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Die Administration entscheidet, ob Boards auf Displays ohne Anmeldung erscheinen dürfen ([REQ-BOARD-034](08-boards-teilen.md)).
- **Akzeptanzkriterien:**
  - Der Schalter „Boards auf Displays zeigen“ ist standardmäßig aus.
  - Displays sind auch gesperrt, wenn Link-Freigaben abgeschaltet sind oder ein Kennwort verlangen, und auf Boards, deren Vertraulichkeitsstufe Link-Freigaben oder Gäste verbietet.
  - Verbietet eine Änderung Displays, enden alle Kopplungen endgültig. Die Oberfläche fragt vorher nach, auch wenn ein Kennwort für Links oder das Abschalten der Link-Freigaben der Grund ist.
  - Koppeln und Trennen stehen im Sicherheitsprotokoll. Enden Kopplungen durch Archiv, Papierkorb, Vertraulichkeitsstufe oder eine Vorgabe, steht dort ein Eintrag je Board mit Anlass und Anzahl, meist innerhalb von 20 Sekunden. Der Ablauf der Frist wird nicht vermerkt.

### REQ-ADMIN-029 Server für Nextcloud und WebDAV eintragen
- **Seit:** 4.49.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Die Administration legt fest, aus welchen Servern Personen Dateien einfügen dürfen ([REQ-UPL-010](12-uploads-virenschutz.md)).
- **Akzeptanzkriterien:**
  - Unter „Anbindungen“ gibt es einen Schalter, standardmäßig aus. Fehlt `CREDENTIALS_KEY` oder ist er zu kurz, lässt er sich nicht einschalten, und die Seite sagt, was zu tun ist.
  - Eintragen lassen sich bis zu 20 Server mit Art, Name und Adresse. Personen wählen aus dieser Liste und können keine eigene Adresse angeben.
  - Private Adressen und http sind nur mit der Angabe „im internen Netz“ möglich.
  - Die Adresse eines Servers lässt sich nicht ändern, damit gespeicherte Zugangsdaten nie an eine andere gehen.
  - „Testen“ prüft ohne Zugangsdaten, ob dort eine Nextcloud bzw. ein WebDAV-Server antwortet.
  - Entfernen und Abschalten löschen nach Rückfrage die Zugangsdaten und widerrufen selbst erhaltene App-Kennwörter, soweit die Nextcloud antwortet ([REQ-SEC-023](11-sicherheit.md)). Eintragen und Entfernen von Servern sowie Verbinden, abgelehnte Versuche und Trennen von Konten stehen im Sicherheitsprotokoll, ohne Adressen und Kontonamen.

### REQ-ADMIN-030 Aufbewahrungspflicht
- **Seit:** 4.50.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Muss ein Vorgang nachvollziehbar bleiben, etwa für ein Verfahren oder eine interne Prüfung, stellt die Administration einzelne Boards oder Personen unter Aufbewahrung. Solange sie gilt, geht dort nichts endgültig verloren.
- **Akzeptanzkriterien:**
  - Unter „Aufbewahrung“ legt nur die Administration eine an, mit Anlass und genau einem Board oder einer Person. Beginn, Ende und wer sie angelegt oder aufgehoben hat, stehen in der Liste und im Sicherheitsprotokoll. Der Name steht dort im Eintrag selbst und bleibt, wenn das Konto gelöscht wird.
  - **Reichweite der Administration:** Jede Person mit Administrationsrechten kann mit einer Aufbewahrung jedes Board vollständig lesen ([REQ-ADMIN-031](#req-admin-031-export-eines-boards-unter-aufbewahrung)). Verhindert wird das nicht, die Kontrolle ist das Sicherheitsprotokoll. Das steht auch auf der Seite.
  - Bei einer Person sind alle Boards erfasst, die ihr gehören oder auf denen sie Mitglied ist, auch künftige. Sie bleiben erfasst, wenn die Person sie abgibt oder verlässt. Boards, die sie nur über ein Team oder einen Link benutzt, sind nicht erfasst; das sagt der Dialog.
  - Ein erfasstes Board lässt sich in den Papierkorb legen, aber auf keinem Weg endgültig löschen: nicht durch Besitzer, nicht durch den Ablauf der Frist, nicht mit dem Konto. Das setzt die Datenbank durch, nicht nur die Oberfläche. Das Konto einer Person unter Aufbewahrung lässt sich sperren, aber nicht löschen.
  - Gelöschte Elemente, Kommentare und einzelne Beiträge darin, Chatnachrichten, Versionen, Dateien, gesendete Anhänge von Kommentaren, Aufzeichnungen, Sprechernotizen, Meldungen und Prüfungen verschwinden vom Board wie gewohnt. Eine Kopie bleibt, auch bei automatischen Aufräumläufen. Sie zählt nicht zum Speicherkontingent und ist nur über den Export erreichbar.
  - Geändert in 4.55.0: Wird ein Rundgang gekürzt, bleibt die Fassung davor ebenso zurück.
  - Geändert in 4.55.2: Übernimmt eine Person der Administration, für die selbst eine Aufbewahrung gilt, beim Löschen eines Kontos dessen Boards, sind diese dadurch nicht erfasst. Boards, die schon erfasst waren, bleiben es.
  - **Stand zu Beginn:** Zu jedem erfassten Board hält der Server den Stand der Elemente, der Notizen zum Board und der Sprechernotizen fest, auch bei später dazukommenden Boards. Wer etwas überschreibt statt es zu löschen, lässt damit den Stand von vorher nicht verschwinden. Er erscheint nicht unter den Versionen. Bei einem einzelnen Board geschieht das sofort, bei einer Person im Hintergrund, Board für Board; die Liste zeigt, bei wie vielen er noch fehlt. Unterbricht ein Neustart, holt der Server es nach. Was bis dahin überschrieben wird, fehlt im Stand.
  - **Notizen** zum Board und Sprechernotizen stehen in keiner Version. Wird eine Notiz mit einer Speicherung geleert oder auf weniger als die Hälfte gekürzt, bleibt die Fassung davor, sonst höchstens alle zehn Minuten eine.
  - Geändert in 4.51.0: Dieselbe Regel gilt für den Text von Dokumenten (REQ-ELEM-050).
  - Geändert in 4.56.2: Ersetzt jemand in einer Prüfung die eigene Entscheidung oder ein neuer Hinweis den bisherigen, bleibt der Stand davor ebenso zurück.
  - Geändert in 4.52.0: Boards, die eine Person nur über einen Arbeitsbereich benutzt, sind wie bei Teams nicht erfasst; der Dialog sagt das. Sonst hielte eine einzige Person den Bestand ganzer Abteilungen fest, und welche Boards es sind, änderte sich mit jeder Umordnung. Sollen sie erfasst sein, wird das einzelne Board unter Aufbewahrung gestellt.
  - Liste und Übersicht der Administration zeigen, wie viel Speicher Zurückgehaltenes je Aufbewahrung und insgesamt braucht. Ab 5 GB weisen beide und das Anwendungsprotokoll (höchstens einmal am Tag) darauf hin. Von selbst wird nichts verworfen.
  - Wer am Board arbeitet, wird nicht benachrichtigt. Damit niemand einer falschen Angabe glaubt, steht im Papierkorb statt der Restlaufzeit „bleibt bis auf Weiteres im Papierkorb“, und das endgültige Löschen verweist an die Administration, ohne den Grund zu nennen.
  - Nach dem Aufheben können Besitzer ihr Board sofort endgültig löschen, samt allem Zurückgehaltenen. Die Nachfrist von 7 Tagen schützt nur vor den automatischen Aufräumläufen. Die aufgehobene Aufbewahrung steht noch ein Jahr in der Liste.
  - **Nicht gesichert** sind: was vor dem Beginn gelöscht war; Zwischenstände geänderter Elemente, die weder im Stand zu Beginn noch in einer Version stehen; Zwischenstände von Notizen über die Regel oben hinaus; was weniger als etwa eine Sekunde bestand; nie gesendete Anhänge; der Aktivitätsverlauf, für den seine eigene Frist gilt; noch offene Einträge anderer, inzwischen gelöschter Konten in laufenden Prüfungen. Wer direkten Zugang zur Datenbank hat, kann alles ändern: Die Funktion ersetzt kein revisionssicheres Archiv.

### REQ-ADMIN-031 Export eines Boards unter Aufbewahrung
- **Seit:** 4.50.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Für eine Prüfung gibt die Administration den Inhalt eines Boards unter Aufbewahrung als Archiv aus.
- **Akzeptanzkriterien:**
  - Das geht nur für ein Board mit laufender Aufbewahrung. Das ZIP-Archiv enthält Angaben zum Board (seit 4.52.0 auch den Arbeitsbereich), Elemente, Kommentare, Chat, Notizen, Meldungen, Umfragen, Prüfungen, Dateien, Anhänge, Aufzeichnungen, Versionen, den Stand zu Beginn und alles Zurückgehaltene.
  - **Reichweite:** Der Export enthält auch private Beiträge einzelner Personen, verborgene Bereiche und Sprechernotizen, die sonst auch die Administration nicht sieht. Der Dialog sagt das, und ohne ausdrückliche Bestätigung lehnt der Server ab.
  - Beiträge aus anonymem Sammeln und aus dem Inkognito-Modus bleiben ohne Namen, auch in Versionen, im Stand zu Beginn und im Zurückgehaltenen, wenn sie erst später anonym wurden. Gibt es auf dem Board solche Beiträge, nennt auch keine private Kopie eine Person: Was vor dem Umstellen gelöscht wurde, lässt sich nicht mehr zuordnen. Wird während des Exports etwas anonym, das schon mit Namen im Archiv steht, bricht er ab. Einzelne Stimmen aus Abstimmungen und die löschende Person nennt der Export nicht.
  - Das Archiv nennt zu jeder Datei den SHA-256-Wert (`SHA256SUMS`, `manifest.json`). Der Eintrag zum Beginn steht im Sicherheitsprotokoll, bevor das erste Byte hinausgeht; lässt er sich nicht schreiben, gibt es keinen Export. Beginn und Ende, Vollständigkeit und der SHA-256-Wert des ganzen Archivs stehen im Sicherheitsprotokoll.
  - Der Abruf gilt einmal, zwei Minuten lang und nur für die Person, die ihn bestätigt hat. Bricht er ab, meldet der Browser einen Fehler, und das Protokoll vermerkt den Export als unvollständig. Es läuft immer nur ein Export zugleich.
  - Geändert in 4.55.7: Lassen sich offene Änderungen gerade nicht speichern, beginnt der Export nicht, statt sie wegzulassen. Was die Datenbank endgültig ablehnt, nennt das Manifest (`notSaved`).

### REQ-ADMIN-032 KI-Dienst eintragen
- **Seit:** 4.54.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Die Administration entscheidet, ob und mit welchem Dienst es KI-Funktionen gibt ([REQ-EDIT-043](03-bearbeiten.md)).
- **Akzeptanzkriterien:**
  - Unter „Anbindungen“ gibt es einen Schalter, standardmäßig aus. Weder Anbieter noch Modell sind vorbelegt; ohne Schnittstelle, Adresse und Modell lässt er sich nicht einschalten.
  - Zur Wahl stehen eine OpenAI-kompatible Chat-Schnittstelle, auch für selbst betriebene Modelle, und die Anthropic Messages API.
  - Private Adressen und http sind nur mit der Angabe „im internen Netz“ möglich.
  - Der gespeicherte Schlüssel wird nie wieder angezeigt. Ändern sich Schnittstelle, Adresse oder die Angabe zum Netz, muss er neu eingetragen oder entfernt werden.
  - Der Verbindungstest nutzt die gespeicherten Angaben, sendet keinen Boardinhalt und geht auch vor dem Einschalten.
  - Mit der Angabe „im internen Netz“ zeigt der Verbindungstest, ob unter einer privaten Adresse etwas antwortet, und nennt den HTTP-Status. Das ist hingenommen: Nur die Administration kann ihn auslösen, bei LDAP, SMTP und WebDAV gilt dasselbe, der eigene Rechner und Metadaten-Adressen bleiben gesperrt, und er ist auf 20 Versuche in zehn Minuten begrenzt.
  - Einstellbar sind Anfragen je Person und insgesamt je Stunde, Zeichen je Person und insgesamt je Tag, gleichzeitige Anfragen und die längste Wartezeit. Die Zähler beginnen nach einem Neustart von vorn; das steht dort.
  - Das Sicherheitsprotokoll vermerkt, dass die Einstellungen geändert wurden, ohne Adresse, Modell und Schlüssel. Einzelne Anfragen stehen nicht darin.

### REQ-ADMIN-033 Ankündigungen
- **Seit:** 4.66.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Die Administration informiert alle oder einzelne Teams direkt in der Anwendung, zum Beispiel über ein Wartungsfenster.
- **Akzeptanzkriterien:**
  - Eine Ankündigung hat einen Text (höchstens 1000 Zeichen und 10 Zeilen, ohne Formatierung), eine Wichtigkeit (Hinweis, Wichtig, Dringend), Beginn und Ende (höchstens ein Jahr) und auf Wunsch einen Knopf mit einer http- oder https-Adresse. Der Knopf öffnet sich wie jeder fremde Link, mit derselben Linkwarnung.
  - Sie gilt für alle, auch Gäste, oder für ausgewählte Teams. Wird das letzte dieser Teams gelöscht, gilt sie für niemanden mehr. Nur wer sie sehen soll, erfährt von ihr; das prüft der Server.
  - Sie erscheint auf der Übersicht und auf offenen Boards, ohne neu zu laden, höchstens fünf zugleich und die dringendsten zuerst. Geplante erscheinen spätestens fünf Minuten nach ihrem Beginn. Einbettungen und Displays zeigen keine.
  - Jede Person kann sie ausblenden, das gilt auf allen Geräten. Ändern sich Text, Wichtigkeit oder Knopf, erscheint sie wieder; bei neuem Zeitraum nicht. Wer noch den alten Text vor sich hat, blendet nur diesen aus.
  - Entwürfe sieht nur die Administration. Laufende lassen sich beenden, alle löschen. Die Liste nennt, wie viele Personen sie ausgeblendet haben, aber nicht wer. Beendete über die neuesten 200 Ankündigungen hinaus entfallen.
  - Anlegen, Ändern, Beenden und Löschen stehen im Sicherheitsprotokoll, ohne den Text.

### REQ-ADMIN-034 Regel zum Aufräumen unbenutzter Boards
- **Seit:** 4.69.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Die Administration legt fest, ob und wann unbenutzte Boards aufgeräumt werden ([REQ-BOARD-037](08-boards-teilen.md)).
- **Akzeptanzkriterien:**
  - Standardmäßig aus. Einstellbar sind die Tage ohne Nutzung (30 bis 3650), die Folge (Archiv als Vorgabe, oder Papierkorb), die Tage zwischen Ankündigung und Verschieben (7 bis 60, Vorgabe 14) und der Bereich: alle Boards, ausgewählte Teams oder ausgewählte Vertraulichkeitsstufen. Ohne Auswahl wird die Regel abgelehnt. Werden alle gewählten Teams oder Stufen gelöscht, trifft sie kein Board mehr.
  - Eine Vorschau zeigt auch vor dem Speichern, welche Boards die Regel heute träfe, und nennt bei Ausnahmen den Grund. Sie nennt Namen und Besitzer der Boards, wie die Liste der Boards in der Administration, aber keine Inhalte.
  - Vor dem Speichern einer eingeschalteten Regel nennt eine Rückfrage die Zahl der Boards und beim Papierkorb die endgültige Löschung nach dessen Frist.
  - Jede Änderung der Regel verwirft alle bisherigen Ankündigungen; Meldungen über schon verschobene Boards kommen trotzdem. Die Hinweisfrist beginnt dann neu.
  - Der Lauf findet einmal am Tag ab 7 Uhr statt und verschiebt höchstens 200 Boards am Tag.
  - Änderungen der Regel und Abrufe der Vorschau stehen im Sicherheitsprotokoll.
