# 14 – Betrieb, Versionierung und Upgrades

### REQ-OPS-001 Versionsnummern
- **Seit:** 1.0.0, verbindlich seit 3.1.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Jede Auslieferung trägt eine eindeutige, stets steigende Versionsnummer nach [Semantic Versioning](https://semver.org/lang/de/).
- **Akzeptanzkriterien:**
  - Einzige Quelle ist das Feld `version` in `package.json`. Format `MAJOR.MINOR.PATCH`.
  - Eine Version wird nie wiederverwendet und nie verringert.
  - MAJOR steigt bei inkompatiblen Änderungen (z. B. geänderte Schnittstellen, Pflicht-Konfiguration), MINOR bei neuen Funktionen, PATCH bei Fehlerbehebungen.
  - Jede Version hat einen Eintrag im `CHANGELOG.md`.
  - Die laufende Version ist in der Administration sichtbar und wird mit `/api/config` ausgeliefert.

### REQ-OPS-002 Automatisches Upgrade beim Start
- **Seit:** 2.0.0, erweitert in 3.1.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Startet eine neue Version auf einer bestehenden Datenbank, aktualisiert sie diese selbstständig – ohne manuelle Schritte und ohne Datenverlust.
- **Akzeptanzkriterien:**
  - Beim Start werden alle ausstehenden Migrationen in fester Reihenfolge angewendet, jede in einer eigenen Transaktion. Schlägt eine fehl, wird sie vollständig zurückgerollt und der Start abgebrochen; die Datenbank bleibt im letzten konsistenten Zustand.
  - Eine Datenbanksperre (Advisory Lock) verhindert, dass mehrere gleichzeitig startende Instanzen dieselben Migrationen ausführen.
  - Ein Upgrade über mehrere Versionen hinweg (z. B. 2.0.0 → 3.1.0) ist in einem Schritt möglich.
  - Auch ältere Datenhaltungen werden übernommen (Import der dateibasierten Boards aus Version 1).
  - Geändert in 4.55.3: Migration 46 legt fehlende Indizes an. Bei sehr großen Datenbanken kann der erste Start dadurch einige Minuten länger dauern. Welche Dateien ältere Versionen zeigen, erfasst der Server danach im laufenden Betrieb.

### REQ-OPS-003 Sicherung vor dem Upgrade und Versionshistorie
- **Seit:** 3.1.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Stehen Migrationen an und enthält die Datenbank bereits Daten, wird vorher automatisch eine Sicherung mit `pg_dump` erstellt (im Docker-Setup unter `/backups`, die letzten 10 bleiben erhalten).
  - Schlägt die Sicherung fehl, wird das Upgrade nicht durchgeführt (bewusst abschaltbar mit `BACKUP_BEFORE_UPGRADE=0`).
  - Jeder Start mit einer neuen Version wird in `app_versions` festgehalten (Version, Vorgänger, Schemaversion, Sicherungsdatei) und im Sicherheitsprotokoll vermerkt.
  - Geändert in 4.55.2: Welche Sicherungen älter sind, entscheidet ihr Zeitpunkt, nicht der Name. Die eben erstellte bleibt immer erhalten, ebenso Dateien, die nicht von vibeboard stammen. Eine abgebrochene Sicherung zählt nicht mit. Die Versionshistorie nennt die Sicherung auch, wenn der erste Start nach der Migration abbricht.
  - Geändert in 4.55.5: `BACKUP_KEEP` zählt Upgrades, nicht Dateien. Sichern mehrere Starts vor demselben Upgrade, weil eine Migration scheitert, auch mit verschiedenen neuen Versionen, bleiben davon die erste, die letzte vor der ersten gelungenen Migration und die neueste. Der Stand vor dem Upgrade geht so nie durch Wiederholungen verloren, und die Versionshistorie nennt ihn.
  - Geändert in 4.56.2: `node lib/restore.js` im App-Image spielt Sicherungen zurück, in beiden Formaten von `pg_dump`, aus `/backups` oder über die Standardeingabe. Es leert die Datenbank vorher, auch von Tabellen, die es beim Sichern noch nicht gab. Alles läuft in einer Transaktion: Ist die Datei unvollständig, keine Sicherung von vibeboard, ohne Daten oder scheitert ein Schritt, bleibt die Datenbank unverändert. Solange vibeboard läuft, lehnt es ab; dafür beobachtet es die Datenbank 25 Sekunden lang. README und die Anleitungen für Kubernetes und Helm (`restore.file`) beschreiben den Weg, `npm run test:restore` prüft ihn in der CI mit denselben Images wie im Docker-Setup.
  - Geändert in 4.56.4: Nach dem Zurückspielen melden sich alle Konten neu an, und zugeschickte Links entfallen. Sonst gälten Sitzungen wieder, die seit der Sicherung beendet wurden. Meldung und Anleitungen nennen, was danach zu prüfen ist.

### REQ-OPS-004 Regeln für Migrationen
- **Seit:** 3.1.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Schemaänderungen erfolgen ausschließlich über neue Migrationen am Ende der Liste in `lib/db.js`; bestehende Migrationen werden nach der Auslieferung nie verändert.
  - Migrationen sind vorwärtsgerichtet und erhalten vorhandene Daten (neue Spalten mit Standardwert oder nachträglichem Befüllen; kein Löschen von Daten ohne Übernahme).
  - Der Upgrade-Test `npm run test:upgrade` prüft, dass ein schrittweises Upgrade über alle Schemaversionen – mit Beispieldaten nach jedem Schritt – zur selben Struktur führt wie eine Neuinstallation, dass die Daten erhalten bleiben und ein erneuter Lauf nichts ändert. Er muss vor jeder Auslieferung bestehen.
  - Geändert in 4.55.3: Der Upgrade-Test prüft, dass jeder Fremdschlüssel einen Index hat.

### REQ-OPS-005 Schutz vor Downgrades
- **Seit:** 3.1.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Kennt die gestartete Version eine in der Datenbank vorhandene Schemaversion nicht, bricht der Start mit verständlicher Meldung ab.
  - Wurde die Datenbank zuletzt mit einer neueren Version betrieben, bricht der Start ab (überschreibbar mit `ALLOW_DOWNGRADE=1`).
  - Geändert in 4.50.0: Versionen vor 4.50.0 können verschlüsselte Zugangsdaten ([REQ-SEC-024](11-sicherheit.md)) nicht lesen. Zurück geht es nur mit der Sicherung von vor dem Upgrade.

### REQ-OPS-006 Hinweis an offene Sitzungen
- **Seit:** 3.1.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Siehe [REQ-COLLAB-007](04-zusammenarbeit.md).

### REQ-OPS-007 Bereitstellung mit Docker
- **Seit:** 1.0.0, erweitert in 2.0.0, 3.0.0 und 3.1.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - `docker compose up -d --build` startet PostgreSQL, ClamAV und vibeboard; Daten, Sicherungen und Signaturen liegen in Volumes.
  - Healthchecks für Datenbank und Anwendung (`/healthz`); die Anwendung startet erst, wenn die Datenbank bereit ist.
  - Optionaler Test-Mailserver über das Profil `mailtest`.
  - Konfiguration über `.env` (Vorlage `.env.example`).
  - Geändert in 4.55.1: Gotenberg läuft in einem eigenen Netz ohne Zugang nach außen, der Test-Mailserver ist nur auf dem Rechner selbst erreichbar. Vorhandene Installationen laufen nach dem Aktualisieren ohne Zutun weiter.
  - Geändert in 4.55.3: Die mitgelieferte `docker-compose.yml` begrenzt die Prozesse aller Dienste und den Arbeitsspeicher von ClamAV (4 GB) und Gotenberg (3 GB). Alle Grenzen sind einstellbar, für den Arbeitsspeicher der Datenbank gilt ohne Angabe keine. Für Protokolle gibt sie nichts vor: Was für Docker eingestellt ist, bleibt in Kraft; ein Beispiel zum Begrenzen steht in der Datei.
  - Geändert in 4.55.5: `BACKUP_BEFORE_UPGRADE`, `ALLOW_DOWNGRADE` und `CLAMAV_PORT` wirken auch in der `.env` mit Docker Compose. Die Dateien für Kubernetes und das Helm-Chart nennen die aktuelle Version. `npm run check:names` prüft beides.

### REQ-OPS-008 Betrieb ohne Docker
- **Seit:** 2.0.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Node.js ≥ 20.15 und PostgreSQL ≥ 13; Verbindung über `DATABASE_URL` oder `PG*`-Variablen; Virenscanner über `CLAMAV_HOST`/`CLAMAV_PORT`; Sicherungen über `BACKUP_DIR`.
  - Geändert in 4.55.3: Eine Anweisung an die Datenbank darf höchstens 10 Minuten dauern (`DB_STATEMENT_TIMEOUT`, 0 = ohne Grenze). Migrationen, Sicherungen und Aufräumläufe sind ausgenommen. Beendet die Datenbank eine Verbindung, scheitert nur der Vorgang, der sie gerade nutzt.
  - Geändert in 4.55.3: Dauert ein Schritt beim Aufräumen länger als 30 Minuten, laufen die übrigen ohne ihn weiter, und das Protokoll nennt ihn.
  - Geändert in 4.56.3: Ist `DB_STATEMENT_TIMEOUT` keine Zahl, gilt der Standardwert, und das Protokoll weist darauf hin. Bisher entfiel die Grenze still.
  - Geändert in 4.56.3: `CLAMAV_TIMEOUT` ist beschrieben und wirkt auch mit Docker Compose. Die README kennzeichnet Variablen, die im Container fest vorgegeben sind.

### REQ-OPS-009 Geordnetes Beenden
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Bei SIGTERM/SIGINT werden Verbindungen geschlossen und ausstehende Änderungen gespeichert, bevor der Prozess endet.
  - Geändert in 4.55.2: Nach dem Signal beantwortet der Server neue Anfragen mit 503 (Code `restarting`), wartet bis zu 8 Sekunden auf laufende und speichert wiederholt, bis keine bestätigte Änderung mehr offen ist. Nach spätestens 25 Sekunden endet der Prozess in jedem Fall, unter der Frist von 30 Sekunden in `docker-compose.yml`, Kubernetes und Helm-Chart. Was dann noch ungespeichert ist, steht als Fehler mit Anzahl der Boards im Protokoll.
  - Geändert in 4.55.3: Wartende E-Mails und Webhook-Aufrufe schickt der Server noch bis zu vier Sekunden lang hinaus. Was dann noch wartet, entfällt; das Protokoll nennt die Anzahl, und die Meldungen in der Glocke bleiben. Nach einem Absturz fehlen alle wartenden.

### REQ-OPS-011 Protokollierung
- **Seit:** 3.3.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Nachvollziehbares, datensparsames Server-Protokoll mit üblichen Stufen.
- **Akzeptanzkriterien:**
  - Stufen `trace`, `debug`, `info`, `warn`, `error`, `fatal` sowie `silent`.
    - Die Vorgabe kommt aus `LOG_LEVEL` (Standard `info`).
    - Administratoren können die Stufe zur Laufzeit ohne Neustart ändern; die Einstellung bleibt erhalten, und die Änderung wird protokolliert.
  - Format `text` (Zeitstempel ISO 8601 in UTC, Stufe, Komponente, Meldung, Felder) oder `json` (eine Zeile je Eintrag); `warn` und höher nach stderr, sonst nach stdout.
  - Jede HTTP-Anfrage erhält eine Request-ID:
    - Sie wird als `X-Request-Id` zurückgegeben und automatisch an alle Einträge dieser Anfrage gehängt.
    - Eine gültige ID eines vorgeschalteten Proxys wird übernommen.
    - Antworten auf Serverfehler enthalten die ID.
  - Zugriffsprotokoll auf `debug` (Methode, Pfad ohne Query, Status, Dauer). Erwartete Fehler (4xx) auf `debug`; unerwartete Fehler (5xx) auf `error` mit Stacktrace. Anfragen über 2 s – außer Echtzeit-Verbindungen – auf `warn`.
  - Felder mit Kennwörtern, Tokens, Cookies, Sitzungen oder Schlüsseln werden geschwärzt. IP- und E-Mail-Adressen, Query-Parameter und Board-Inhalte werden nicht protokolliert.
  - Unbehandelte Ausnahmen werden als `fatal` protokolliert und beenden den Prozess (der Container startet neu). Unbehandelte Promise-Ablehnungen werden als `error` protokolliert.
  - Im Servercode wird ausschließlich der zentrale Logger verwendet.
  - Geändert in 4.55.4: Im Format `text` sind Umbrüche und Steuerzeichen in Meldungen, Fehlertexten und Feldern maskiert (`\n`, `\u001b`). Mehrzeilig ist nur der Aufrufstapel eines Fehlers, seine Zeilen sind eingerückt.

### REQ-OPS-010 Dokumentation
- **Seit:** 3.1.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Jede neue oder geänderte Funktion wird in diesen Anforderungsdokumenten ergänzt (Vorgehen siehe [README](README.md#pflege-bei-neuen-funktionen)), zusammen mit Versionsnummer, CHANGELOG und README.

### REQ-OPS-015 Betrieb auf Kubernetes
- **Seit:** 4.3.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - `deploy/kubernetes/` enthält mit Kustomize anwendbare Manifeste für Anwendung, PostgreSQL, ClamAV, Ingress und NetworkPolicies, optional HTTPRoute und Kerberos.
  - Genau eine Instanz der Anwendung (Strategie `Recreate`), weil der Live-Zustand im Speicher liegt.
  - Anwendung und Datenbank laufen ohne Root-Rechte mit schreibgeschütztem Dateisystem; Kennwörter liegen nicht im Repository.
  - Die Manifeste bestehen `kustomize build` und die Schemaprüfung mit `kubeconform`.
  - Geändert in 4.56.3: Diese Anforderung hieß bis 4.56.2 ebenfalls REQ-OPS-011 (so auch im CHANGELOG zu 4.3.0). Jede Kennung gibt es jetzt nur einmal, `npm run check:names` prüft es.

### REQ-OPS-012 Automatische Updates der Abhängigkeiten
- **Seit:** 4.3.2 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Dependabot überwacht npm, GitHub Actions und das Basis-Image; Warnungen und Sicherheitsupdates sind eingeschaltet.
  - Normale Updates warten mindestens sieben Tage, Major-Updates bei npm 30 Tage; Sicherheitsupdates warten nicht.
  - Patch- und Minor-Updates werden automatisch übernommen, Major-Updates nie.
  - `main` nimmt Pull Requests nur mit grüner Prüfung an (Tests und Docker-Image).
  - Die Prüfung installiert npm-Pakete ohne Installationsskripte und prüft ihre Registry-Signaturen.
  - GitHub Actions und Basis-Image sind über Hashes fest eingebunden.

### REQ-OPS-013 Helm-Chart
- **Seit:** 4.5.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - `deploy/helm/vibeboard` installiert Anwendung, PostgreSQL und ClamAV; Gotenberg, Kerberos, eigene Datenbank, eigener Scanner, Ingress und HTTPRoute sind wählbar.
  - Das Chart bietet keine Anzahl von Instanzen an und lehnt mehr als eine ab. `publicUrl` ist Pflicht.
  - Kennwörter können aus einem vorhandenen Secret kommen; ein erzeugtes Datenbank-Kennwort bleibt bei Upgrades erhalten.
  - Datenbank- und Sicherungsvolumes sowie das Secret überstehen das Entfernen des Release.
  - Chart und Kustomize-Manifeste bestehen in der automatischen Prüfung `helm lint` und die Schemaprüfung; die Variante mit HTTPRoute wird mit gerendert, ihr Schema aber nicht geprüft.
  - Geändert in 4.55.1: Die Netzregeln geben Gotenberg keinen Zugang nach außen und ClamAV nur den für Namen und Signaturen. Mit `networkPolicy.appFrom` lässt sich einschränken, wer die Anwendung erreicht, mit `networkPolicy.clamavPorts`, über welche Ports ClamAV Signaturen holt (z. B. ein Proxy).
  - Geändert in 4.56.3: Ein geänderter Schlüssel für Zugangsdaten (`auth.credentialsKey`, `auth.credentialsKeyOld`) startet die Anwendung neu, vorher wirkte er erst beim nächsten Neustart. Für ein eigenes Secret nennt die Anleitung den Befehl.

### REQ-OPS-014 Fehler treffen nur die Verbindung
- **Seit:** 4.17.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Fehler auf einer Verbindung (abgerissen, schon beendet) lassen den Server für alle anderen weiterlaufen.
  - Bei jedem anderen unerwarteten Fehler speichert der Server offene Änderungen, bevor er sich beendet.
  - Ein geplanter Neustart (Update) speichert ebenfalls alles und verliert keine Änderungen.
  - Geprüft durch `npm run test:robust` in der CI.
