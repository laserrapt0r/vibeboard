# 11 – Sicherheit

Die Anwendung soll dem Stand der Technik entsprechen. Orientierung: OWASP ASVS, OWASP Cheat Sheets, NIST SP 800-63B,
BSI IT-Grundschutz.

### REQ-SEC-001 Speicherung von Kennwörtern
- **Seit:** 2.0.0, verschärft in 3.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - scrypt mit N=2¹⁷, r=8, p=1, 16 Byte Salt, 64 Byte Schlüssel; Vergleich in konstanter Zeit.
  - Hashes mit schwächeren Parametern werden beim nächsten erfolgreichen Login erneuert.
  - Höchstens zwei Hash-Berechnungen gleichzeitig (Schutz vor Überlastung).
  - Für unbekannte Benutzernamen wird ebenfalls ein Hash berechnet (keine Ausforschung über Antwortzeiten).

### REQ-SEC-002 Sitzungen
- **Seit:** 2.0.0, verschärft in 3.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Zufälliges 256-Bit-Token im Cookie mit `HttpOnly`, `SameSite=Lax`, unter HTTPS `Secure` und `__Host-`-Präfix.
  - In der Datenbank wird nur der SHA-256-Hash gespeichert; bei jeder Anmeldung entsteht ein neues Token.
  - Geändert in 4.55.4: Auch die Cookies einer begonnenen externen Anmeldung und des zweiten Faktors tragen unter HTTPS das Präfix `__Host-`.

### REQ-SEC-003 Einmal-Links
- **Seit:** 2.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Bestätigungs-, Reset- und Einladungslinks: 256-Bit-Zufall, nur als Hash gespeichert, zeitlich begrenzt, einmal verwendbar.
  - Links in E-Mails werden nur aus der konfigurierten öffentlichen Adresse oder aus Adressen dieses Servers gebildet; ein gefälschter `Host`-Header kann sie nicht umlenken.
  - Geändert in 4.55.4: Der `Host`-Header wird als Ganzes geprüft und jede Adresse nur aus den geprüften Teilen gebildet. Unzulässige Werte lehnt der Server mit 400 ab.
  - Geändert in 4.55.4: Eine Mail geht immer an genau eine Adresse, auch wenn ein gespeicherter Wert mehrere enthält.

### REQ-SEC-004 Schutz vor Ausforschung und Brute Force
- **Seit:** 2.0.0, erweitert in 3.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Rate-Limits:
    - Anmeldung: 30 Fehlversuche pro IP in 10 min, 10 pro Konto in 15 min
    - Registrierung: 10 pro IP in 30 min
    - Kennwort vergessen und Bestätigungsmail: 5 pro IP in 15 min
    - Zwei-Faktor-Codes: 30 Fehlversuche pro IP in 10 min, 5 pro Anmeldeversuch
  - Kennwort vergessen, Bestätigungsmail erneut senden und Registrierung mit vorhandener E-Mail-Adresse geben keine Auskunft über bestehende Konten.
  - Geändert in 4.15.0: Die Meldung bei zu vielen Versuchen nennt die Wartezeit in Minuten. Anmeldung und Gastbeitritt zählen nur noch Fehlversuche, gleichzeitige Rateversuche werden trotzdem vorab gezählt.
  - Geändert in 4.55.3: Anmeldeversuche zählen zusätzlich je Netz, bei IPv6 also nicht nur je einzelner Adresse. Die Zahl begonnener Anmeldungen über andere Dienste ist begrenzt.
  - Geändert in 4.55.4: Das Bestätigen einer neuen E-Mail-Adresse mit Kennwort ist auf 10 Versuche je Konto in 15 Minuten begrenzt. Bei LDAP verrät auch die Dauer einer abgelehnten Anmeldung nicht, ob es den Namen gibt.
  - Geändert in 4.56.4: „Kennwort vergessen“ antwortet, ohne auf das Anlegen des Links zu warten. Die Dauer der Antwort verrät damit nicht, ob es das Konto gibt.

### REQ-SEC-005 CSRF-Schutz
- **Seit:** 2.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Alle ändernden API-Aufrufe erfordern den Header `X-Vibeboard: 1`; ohne ihn antwortet der Server mit 403.
  - Geändert in 4.21.0: `/api/v1` braucht den Header nicht. Dort zählt nur das Token, das ein Browser nie von selbst mitschickt (REQ-SEC-015).

### REQ-SEC-006 Sicherheits-Header
- **Seit:** 2.0.0, verschärft in 3.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Content-Security-Policy: nur eigene Skripte, keine Inline-Skripte, Bilder nur von der eigenen Seite bzw. `data:`/`blob:`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'none'`.
  - Weitere Header:
    - `X-Frame-Options: DENY`
    - `X-Content-Type-Options: nosniff`
    - `Referrer-Policy: same-origin`
    - `Cross-Origin-Opener-Policy` und `Cross-Origin-Resource-Policy`: `same-origin`
    - `Permissions-Policy` ohne Kamera, Mikrofon, Standort und Zahlung
    - HSTS unter HTTPS
  - Kein Bestandteil der Anwendung verstößt gegen die Policy.
  - Geändert in 3.7.0: Für Aufzeichnungen erlaubt die Policy Medien von der eigenen Seite und `blob:` (`media-src 'self' blob:`), die `Permissions-Policy` das Mikrofon nur für die eigene Seite (`microphone=(self)`). Der Browser fragt vor jeder Tonaufnahme nach Erlaubnis.
  - Geändert in 4.32.0: Hat die Administration Hosts für eingebettete Inhalte erlaubt, nennt `frame-src` auf der Board-Seite genau diese, sonst und auf allen anderen Seiten bleibt es bei `'none'` (REQ-SEC-017).
  - Geändert in 4.55.0: Erlaubt die Administration Kamerabilder in Rundgängen ([REQ-COLLAB-035](04-zusammenarbeit.md)), gibt die `Permissions-Policy` auf der Board-Seite die Kamera für die eigene Seite frei (`camera=(self)`), nicht für eingebettete Inhalte. Auf allen anderen Seiten, in Einbettungen und auf Displays bleibt sie gesperrt.
  - Geändert in 4.35.0: Einzige Ausnahme bei `frame-ancestors` und `X-Frame-Options` ist die Seite für eingebettete Boards, wenn die Administration sie freigibt (REQ-SEC-019).

### REQ-SEC-007 Autorisierung
- **Seit:** 2.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Jede Schnittstelle prüft Anmeldung und Rolle auf dem Server, auch der Echtzeitkanal und das Long-Polling.
  - Operationen werden nur von der eigenen, aktiven Verbindung des angemeldeten Benutzers angenommen; fremde Verbindungskennungen werden abgelehnt.
  - `/api/info` (Netzwerkadressen) nur für angemeldete Nutzer.
  - Geändert in 3.7.0: Gastzugänge ([REQ-BOARD-006](08-boards-teilen.md)) werden von jeder Schnittstelle abgelehnt, die sie nicht ausdrücklich zulässt (nur das eigene Board: Inhalte, Echtzeitkanal, Kommentare, Personen, Aktivität, Aufzeichnungen). Kommentar-, Moderations- und Teamrechte prüft ausschließlich der Server.
  - Geändert in 4.28.1: Interne Netzadressen des Servers sieht nur die Administration.
  - Geändert in 4.55.1: Kommt der Inhalt einer Anfrage langsam an oder dauert ihre Verarbeitung, prüft der Server Sitzung, Konto und Rechte vor dem Schreiben noch einmal. Haben sie sich geändert, lehnt er die Anfrage ab. Inhalte liest er erst nach der Anmeldung.

### REQ-SEC-008 Header hinter Proxys
- **Seit:** 3.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - `X-Forwarded-For` und `X-Forwarded-Proto` werden nur ausgewertet, wenn `TRUST_PROXY=1` gesetzt ist.
  - Geändert in 4.0.0:
    - `TRUST_PROXY` akzeptiert die Anzahl der Proxys (`1`, `2` …) oder eine Liste vertrauenswürdiger Adressen/Netze (z. B. `127.0.0.1, 172.16.0.0/12`). Ausgewertet wird nur, wenn die Anfrage tatsächlich von einem vertrauenswürdigen Proxy kommt.
    - `X-Forwarded-For` wird von rechts gelesen (der linke Teil ist vom Aufrufer fälschbar); bei `X-Forwarded-Proto` zählt der letzte Eintrag.
    - Die Administration weist darauf hin, wenn Anfragen mit einer Docker-Gateway-Adresse oder mit `X-Forwarded-For` ohne `TRUST_PROXY` ankommen (im Protokoll stünden sonst nicht die echten Adressen).

### REQ-SEC-009 Robustheit des Servers
- **Seit:** 2.0.0, erweitert in 3.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Größenlimits für Anfragen (40 MB, Vorschaubilder 2 MB, Rundgänge mit Kamerabild 88 MB, Vorlagen seit 4.55.3 16 MB), Timeouts gegen langsame Verbindungen (Kopfzeilen 20 s, Anfrage 60 s).
  - Geändert in 4.47.0: Für Dateianhänge, Sprachnachrichten und Vorlagenpakete gilt statt der 60 s ein Mindesttempo von 64 KB je Sekunde, gemessen über die letzten 20 Sekunden. Große Dateien dürfen so länger brauchen, und niemand belegt mit einzelnen Bytes einen Platz. Bei gewöhnlichen Dateianhängen und Sprachnachrichten gilt das Mindesttempo erst nach 60 s, damit kleine Dateien auch über langsame Leitungen ankommen. Je Person nimmt der Server höchstens drei gewöhnliche Dateianhänge zugleich an, bei Ton und Video einen. Abgewiesene Versuche, für die gerade kein Platz frei war, zählen nicht zu den Uploads je Stunde.
  - Geändert in 4.55.2: Änderungen an einem Board (`/ops`) dürfen nach 60 s weiterlaufen, solange mindestens 16 KB je Sekunde ankommen. So gelangen auch große Bilder über langsame Leitungen auf das Board. Von Paketen über 4 MB nimmt der Server je Person höchstens vier zugleich an, weitere sendet der Browser später noch einmal; kleinere zählen nicht.
  - Fehlerhafte Eingaben (ungültige Cookies, URLs, IDs) führen zu 400/404, nie zu einem Absturz; unbehandelte Fehler werden protokolliert.
  - Fehlermeldungen an den Client enthalten keine internen Details.
  - Geändert in 4.28.1: Anfragen dürfen höchstens 1 MB groß sein, nur Board-Inhalte, Vorlagen, Bilder und Dateien mehr; angekündigte Übergröße wird vor dem Lesen abgelehnt. Wer empfangene Daten nicht abholt, wird getrennt. Stimmen, Schätzwerte und Signale sind je Person bzw. Verbindung begrenzt, mehrere Stimmen einer Anfrage gehen als ein Stand an alle.
  - Geändert in 4.55.0: Aufnahmen von Rundgängen liest, prüft und verpackt beim Speichern und Kürzen ein eigener Prozess, immer nur einer zugleich, mit Grenzen für Speicher und Zeit (30 s). Pakete, Abschnitte und Angaben je Spur sind an die Dauer gebunden (Ton höchstens eines je 2,5 ms, Bild höchstens 120 je Sekunde, dazu ein fester Sockel). Scheitert er, wird nichts gespeichert, und der Server läuft weiter.
  - Geändert in 4.55.4: Scheitert eine von mehreren Änderungen einer Anfrage an einem Board, gelten die übrigen trotzdem, werden verteilt und gespeichert. Wer sie gesendet hat, bekommt den gültigen Stand zurück und einen Hinweis.
  - Geändert in 4.55.4: Werte, die die Datenbank nicht annimmt, und zu tief verschachtelte Inhalte führen zu einer Ablehnung (400 oder 413) statt zu einem Serverfehler. Das Protokoll nennt sie als Warnung ohne den Wert.
  - Geändert in 4.55.5: Kann der Server etwas vorübergehend nicht (etwa speichern oder viele Kopien zugleich), nennt die Antwort den Grund samt der Kennung der Anfrage. Bei unerwarteten Fehlern bleibt es bei „Interner Serverfehler“ mit Kennung.

### REQ-SEC-010 Prüfung von Board-Inhalten
- **Seit:** 2.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Elemente werden auf dem Server bereinigt:
    - Farben nur aus einer Whitelist, Koordinaten und Größen nur als Zahlen
    - IDs nach festem Muster, reservierte Namen wie `__proto__` werden abgelehnt
    - Bilder nur eingebettet
    - Zeichen, die die Datenbank ablehnt, werden entfernt
  - Beim Darstellen wird jedes Element erneut geprüft (Schutz auch für Altdaten); Benutzertexte werden immer maskiert.
  - Rechtstexte werden ohne HTML dargestellt; Links nur http(s), mailto, tel.
  - Geändert in 4.28.1: Der Browser prüft auch Elemente aus Dateien und Zwischenablage, bevor er sie zeichnet.
  - Geändert in 4.55.4: „Bild herunterladen“ bildet die Dateiendung aus dem Typ des Bildes, nicht aus seinem Namen, und bereinigt den Namen.
  - Geändert in 4.55.4: Zeichen, die die Datenbank ablehnt, entfallen schon beim Lesen einer Anfrage. Stehen sie in einem Feldnamen, lehnt der Server die Anfrage mit 400 ab. Bildprüfung, Virenscan, Sperren und verborgene Bereiche beurteilen damit genau das, was gespeichert wird. Kennwörter und Zugangsdaten bleiben unverändert. Beim gemeinsamen Tippen wird eine solche Eingabe abgelehnt, statt den Text der Beteiligten auseinanderlaufen zu lassen; der Browser bietet das Getippte zum Kopieren an.
  - Geändert in 4.55.4: Listen und Objekte stehen nur in den Feldern, die dafür vorgesehen sind. An anderer Stelle entfallen sie, auch beim Laden bestehender Boards. Lässt sich ein Element nicht zeichnen, fehlt es in Export und Einbettung, das Übrige erscheint. Der Export nennt die Zahl der fehlenden Elemente.

### REQ-SEC-011 Betrieb im Container
- **Seit:** 3.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Anwendung als nicht privilegierter Benutzer, schreibgeschütztes Dateisystem (außer Sicherungsverzeichnis und `/tmp`), keine Linux-Capabilities, `no-new-privileges`.
  - docker-compose startet nicht ohne gesetztes Datenbank-Kennwort.
  - Abhängigkeiten ohne bekannte Sicherheitslücken (`npm audit`).

### REQ-SEC-012 Schutz bei ausgehenden Webhooks (SSRF)
- **Seit:** 4.1.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Nur https; http nur, wenn interne Ziele erlaubt sind. Keine Zugangsdaten in der Adresse.
  - Die Zieladresse wird aufgelöst; Loopback, private Netze, Link-Local, CGNAT, Multicast, reservierte und IPv4-gemappte IPv6-Adressen sind gesperrt, solange die Administration interne Ziele nicht freigibt.
  - Die Verbindung geht genau an die geprüfte IP (kein erneutes Auflösen, kein DNS-Rebinding); keine Weiterleitungen, 5 s Zeitlimit, die Antwort wird verworfen.
  - Protokolliert werden nur Hostname, Ereignis und Ergebnis.
  - Geändert in 4.28.1: Höchstens zehn Sekunden je Zustellung, der Inhalt der Antwort wird nicht gelesen. Fehlertexte nennen keine Einzelheiten zum Netz des Servers.
  - Geändert in 4.32.0: Die Prüfung der Adressen steht in `lib/net-guard.js` und gilt auch für die Linkvorschau, dort strenger (REQ-SEC-017).
  - Geändert in 4.55.3: Wie viele Aufrufe zugleich laufen und warten, ist begrenzt ([REQ-COLLAB-017](04-zusammenarbeit.md)).
  - Geändert in 4.55.4: Ohne Freigabe sind nur öffentliche Adressen erreichbar, `BLOCKED_NETWORKS` gilt auch hier. Die Freigabe interner Ziele öffnet private Netze, auch die eigenen Adressen des Servers darin, aber nie Loopback, Link-Local, Metadaten-Dienste, Multicast und Reserviertes. Adressen über NAT64 (`64:ff9b::/96`) gelten hier und beim Abruf von Webadressen wie die IPv4-Adresse, zu der sie führen. Bestehende Webhooks dorthin scheitern mit einer Meldung, die den Grund nennt.

### REQ-SEC-013 Auslieferung von Dateianhängen
- **Seit:** 4.1.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Dateien werden immer als Download (Content-Disposition: attachment, RFC 6266) mit `Content-Security-Policy: sandbox` ausgeliefert, nie im Kontext der Anwendung angezeigt.
  - Vorschauen (PDF) rendert der Browser mit pdf.js (ohne eval) und lädt sie als PNG hoch; sie werden wie Bilder geprüft.
  - Geändert in 4.22.0: Für die Anzeige im Browser gibt es `…/files/:fid/view` für PDF- und Textdateien, ebenfalls als `attachment` mit `sandbox`. Der Download selbst folgt der Einschränkung aus [REQ-BOARD-019](08-boards-teilen.md).
  - Geändert in 4.28.1: Dateien, Vorschaubilder, Kommentarbilder und Tonspuren darf der Browser zwischenspeichern, fragt aber jedes Mal nach. Nach Abmelden oder Entzug der Rechte liefert er nichts mehr daraus.
  - Geändert in 4.47.0: Ton und Video liefert `…/files/:fid/media` in Teilbereichen (HTTP Range) von höchstens 2 MB, Sprachnachrichten `…/comment-voice/:iid`. Rechte und Sichtbarkeit gelten für jede Anfrage neu, der Typ stammt aus einer festen Liste. Im Speicher des Servers liegt je Anfrage höchstens ein Stück von 128 KB. Je Person laufen höchstens zwölf Auslieferungen zugleich, auf dem Server 200; weitere warten bis zu 35 s. Damit wenige Personen nicht alle Plätze halten, sind es ab 100 laufenden Auslieferungen höchstens drei je Person, für die Gäste eines Boards zusammen immer höchstens 50, und ein freier Platz geht an die Person mit den wenigsten laufenden. Dateien aus älteren Versionen, die gepackt in der Datenbank liegen, legt sie beim ersten Herunterladen ungepackt ab.
  - Geändert in 4.55.1: Während der Auslieferung prüft der Server die Rechte regelmäßig neu und bricht sie nach einem Entzug ab.
  - Geändert in 4.70.0: `…/files/:fid/view` liefert auch PNG, JPEG, GIF und WebP, mit dem vom Server erkannten Typ, weiterhin als `attachment` mit `sandbox`. Über Zugriff auf Anhänge einer Karte ([REQ-PROJ-017](16-projektarbeit.md)) entscheidet, ob die Person die Karte sieht.

### REQ-SEC-014 Automatische Prüfung der Zugriffsrechte
- **Seit:** 4.5.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Bei jedem Push auf `main` und jedem Pull Request wird jede Route aus dem Router gelesen und mit echten Gegenständen aufgerufen: ohne Anmeldung, als fremde Person, mit den Rollen Ansehen, Kommentieren und Gast; Bearbeiten für die Rechte des Besitzers und die Administration. Neue Routen sind ohne Zutun erfasst.
  - Geändert in 4.16.0: Auch die Gaststufe „Beiträge“ läuft mit. Die Gegenprobe führt aus, was Bearbeitende dürfen, und zeigt, dass dieselben Operationen von dieser Stufe nichts bewirken.
  - Geändert in 4.21.0: Auch die öffentliche API läuft mit: ohne Token, mit falschem, abgelaufenem, widerrufenem und nur lesendem Token, Token einer fremden Person, Token auf jeder internen Route, Sitzung auf `/api/v1`, abgeschaltete API.
  - Eine Gegenprobe stellt für jede Leseroute sicher, dass Berechtigte sie erreichen. Abbrüche gelten als Fehler, Ablehnen zählt nur mit 401, 403, 404, 405, 409 oder 410.
  - Kopien (Board duplizieren, Version kopieren) dürfen keine verborgenen Inhalte und Dateien mitnehmen.
  - Öffentliche Routen stehen mit Begründung in einer Liste; alles andere muss ohne Anmeldung scheitern. Die Administration ist nur für Administratoren erreichbar.
  - Testmarken in privaten Elementen, verborgenen Bereichen, Dateien und Geheimnissen dürfen in keiner Antwort an Unberechtigte stehen. Gegenproben stellen sicher, dass Berechtigte sie sehen.
  - Neuer Code entscheidet die Sichtbarkeit von Elementen mit `boards.canSeeElement`; Prüfungen auf das Feld `hidden`, das nur geschwärzte Kopien haben, lassen den Test fehlschlagen.
  - Grenze: Der Test prüft HTTP-Antworten. Regeln innerhalb einzelner Board-Operationen brauchen eigene Prüfungen.
  - Geändert in 4.22.0: Geprüft werden auch Kennwörter für Links (Übersicht, Aufgaben, Benachrichtigungen, API, offene Verbindungen, Drosselung), die Verwaltung durch Bearbeitende und das eingeschränkte Kopieren.
  - Geändert in 4.55.1: Der Test entzieht Rechte, während der Inhalt einer Anfrage noch unterwegs ist (alle ändernden Routen), ruft Gegenstände eines Boards unter der Adresse eines anderen auf und prüft auch `/api/info`, `/healthz` und `/scim`.

### REQ-SEC-015 Trennung und Rechte der öffentlichen API
- **Seit:** 4.21.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - `/api/v1` nimmt nur `Authorization: Bearer` an, Sitzungs-Cookies zählen dort nicht. Zugriffstokens gelten umgekehrt für keine andere Route, auch nicht für Konto, Administration und SCIM.
  - Token, Kontostatus und Rolle am Board werden bei jeder Anfrage in der Datenbank geprüft, beim Schreiben erneut unmittelbar vor der Änderung.
  - Ein Token darf höchstens, was seine Person im Browser darf. Es gelten dieselben Regeln für private und verborgene Inhalte, Sperren und Moderation; geändert wird nur über `boards.applyOps`, Bilder durchlaufen die Upload-Prüfung.
  - Unbekannte und nicht zugängliche Boards und Elemente antworten gleich mit 404.
  - Höchstens 120 Anfragen je Token und Minute, 60 mit ungültigem Token je IP-Adresse und Minute; danach 429 mit `Retry-After`.
  - Es gibt keine CORS-Freigabe. Tokens stehen in keiner Protokollzeile.
  - Geändert in 4.22.0: Schränkt der Besitzer das Kopieren und Exportieren ein, liest die API von diesem Board keine Elemente und Kommentare mehr ([REQ-BOARD-019](08-boards-teilen.md)).
  - Geändert in 4.55.3: Neben der Grenze je Token gelten 360 Anfragen je Minute und Person über alle ihre Tokens.

### REQ-SEC-016 Schutz geschützter Links
- **Seit:** 4.22.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Ob die Link-Freigabe für eine Person gilt, entscheidet eine einzige Bedingung (`boards.linkOpen`), die jede Abfrage nutzt, die Boards über ihre Link-Freigabe findet.
  - Versuche werden gezählt, bevor das Kennwort geprüft wird. Freischalten und Ändern sind über eine Zeilensperre geordnet: Eine Eingabe des alten Kennworts wirkt nach der Änderung nicht mehr.
  - Eine Verbindung, die während einer Rechteänderung entsteht, prüft den Zugriff unmittelbar vor dem Beitritt erneut.

### REQ-SEC-017 Schutz bei Linkvorschau und eingebetteten Inhalten
- **Seit:** 4.32.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Eine Vorschau fordert nur an, wer das Board bearbeiten darf, keine Gäste, höchstens 60-mal in zehn Minuten.
  - Der Server ruft nur öffentliche Adressen auf den Ports 80 und 443 auf. Interne und reservierte Adressen sind immer gesperrt, auch wenn interne Webhook-Ziele erlaubt sind.
  - Höchstens drei Weiterleitungen, jede wird neu aufgelöst und geprüft. Die Verbindung geht genau an die geprüfte IP.
  - Grenzen: 512 KB je Seite, 3 MB je Bild, 8 s insgesamt, zehn Abrufe gleichzeitig. Es gehen keine Cookies, keine Herkunft und keine Angaben zu Person, Board oder Installation mit.
  - Bilder werden am Inhalt erkannt (nur PNG, JPEG, GIF, WebP) und wie Uploads geprüft.
  - Scheitert ein Abruf, ist die Meldung immer dieselbe und kommt frühestens nach 1,5 s, auch wenn nur das Bild scheitert. Das Protokoll nennt keine Adressen.
  - Gesperrt sind auch die Adressen des Servers selbst und die Netze aus `BLOCKED_NETWORKS`. Ein ungültiger Eintrag dort verhindert den Start.
  - Karten zeigen immer den echten Host der Adresse. Adressen mit Zugangsdaten, Steuer- oder Richtungszeichen verwirft der Server.
  - Eingebettete Inhalte laufen in einem Rahmen mit `sandbox` ohne `allow-top-navigation` und mit `Referrer-Policy: no-referrer`. Der Browser prüft die Liste beim Anzeigen erneut; die eigene Adresse der Installation wird nie eingebettet.
  - Geprüft durch `npm run test:link` und `npm run test:access` in der CI.
  - Geändert in 4.55.3: Je Person laufen höchstens zwei Abrufe von Vorschauen zugleich, vier weitere warten.

### REQ-SEC-018 Begrenzter Umfang der Verteilung
- **Seit:** 4.33.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Eine kleine Anfrage darf weder den Server noch die Verbundenen mit einem Vielfachen an Daten belasten.
- **Akzeptanzkriterien:**
  - Zustände des Boards (etwa Timer, Abstimmung, Besprechung, Kartenfelder, Ebenen, Gruppenarbeit) gehen je Anfrage und Art höchstens einmal an jede Person, mit dem Endstand. Dasselbe gilt für die Antwort an den Absender, auch bei Ablehnung.
  - Je Anfrage nimmt der Server höchstens 200 solcher Änderungen an. Weitere lehnt er ab und sagt das; der Absender erhält den gültigen Stand.
  - Mehrere Stimmen, Daumen und Reaktionen einer Anfrage verteilt er gemeinsam.
  - `npm run test:ops` misst den Umfang bei jedem Pull Request.
  - Geändert in 4.37.0: Ändert sich an einem großen Element (Bild, Linkkarte, Skizze, langer Text, Tabelle) nur Lage oder Gestaltung, gehen nur die geänderten Felder an die Verbundenen, nicht die Bilddaten. Das gilt auch für Reaktionen. Wer das Element vorher nicht sah, erhält es ganz, ebenso Seiten, die von vor dem Update noch offen sind. Geänderter Text und geänderte Zellen gehen weiter mit dem ganzen Element. `npm run test:ops` misst die Größe je Person, `npm run test:sync` prüft den Abgleich mit überholenden und verlorenen Nachrichten.
  - Geändert in 4.38.0: Gilt auch für die Hintergrundfarbe. „Reaktionen leeren“ nimmt höchstens 1000 Elemente je Auftrag und verteilt nur das geänderte Feld.

### REQ-SEC-019 Trennung eingebetteter Boards
- **Seit:** 4.35.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Eine Einbettung darf weder Rechte eines Kontos noch Nichtöffentliches nach außen tragen.
- **Akzeptanzkriterien:**
  - Nur `/embed` lässt sich in einen Rahmen setzen, und nur von den Seiten der Liste (`frame-ancestors`). Alle übrigen Antworten behalten `frame-ancestors 'none'` und `X-Frame-Options: DENY`. Ist das Einbetten aus oder die Liste leer, gilt das auch für `/embed`.
  - Seite und Datenweg lesen keine Sitzung und setzen keine Cookies. Eine Anmeldung im selben Browser ändert nichts. Die Kennung (192 Bit) öffnet nichts außer ihrer Einbettung.
  - Die Kennung steht im Fragment der Adresse und in einer eigenen Kopfzeile, nie in Pfad oder Protokoll. Gespeichert ist nur ihr Hash.
  - Der Inhalt entsteht aus einer Positivliste je Elementart. Neue Felder gehen nicht von selbst hinaus.
  - Gültigkeit und Vorgaben prüft der Server bei jedem Abruf. Der Inhalt selbst darf bis zu fünf Sekunden alt sein.
  - Ungültig, abgelaufen, widerrufen, verborgen oder im Papierkorb: überall dieselbe Antwort.
  - Links gehen nur als Webadresse hinaus, Bilder nur als eingebettete Bilddaten bekannter Art, Tabellen nur mit den sichtbaren Zeilen und Spalten. Das prüft der Server beim Ausliefern noch einmal.
  - Ganze Antworten sind je zehn Minuten begrenzt: 1500 und 8 GB je Herkunft, 3000 je Einbettung. Ebenso begrenzt ist die Menge der Bilddaten je Antwort. Gezählt wird, bevor der Inhalt entsteht. Unverändertes kommt nicht noch einmal und zählt nicht.
  - Einbettungen desselben Bereichs und gleichzeitige Abrufe teilen sich einen Aufbau. Dafür, dass sich nichts geändert hat, braucht der Server den Inhalt nicht.
  - Geprüft durch `npm run test:access`, `npm run test:ops` und die Browsertests in der CI.

### REQ-SEC-020 Schutz beim Einfügen über Webadressen
- **Seit:** 4.37.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Der Abruf fremder Adressen darf weder interne Netze erreichen noch über sie Auskunft geben.
- **Akzeptanzkriterien:**
  - Es gelten alle Regeln von [REQ-SEC-017](#req-sec-017-schutz-bei-linkvorschau-und-eingebetteten-inhalten) zum Abruf, mit demselben Code: nur http und https auf den üblichen Ports, nur öffentliche Adressen, auch wenn Webhooks interne Ziele erreichen dürfen, jede Weiterleitung neu geprüft, Verbindung genau zur geprüften IP-Adresse.
  - Hinaus gehen keine Cookies, keine Angaben zu Person, Board oder Installation.
  - Jeder gescheiterte Abruf erhält dieselbe Antwort und dauert mindestens 1,5 Sekunden. Gesperrte Adressen sind nicht von unerreichbaren oder ungeeigneten zu unterscheiden.
  - Ein Abruf dauert höchstens 20 Sekunden und endet an der Größengrenze, auch ohne Längenangabe.
  - Je Konto läuft ein Abruf zur selben Zeit, auf dem ganzen Server vier. Weitere warten bis zu acht Sekunden, höchstens 20 zugleich. Je Konto sind es höchstens 30 in zehn Minuten.
  - Abrufe eines Kontos belegen in zehn Minuten zusammen etwa eine Minute; ist sie verbraucht, muss es warten. So halten wenige Konten mit langsamen eigenen Servern die Funktion nicht für alle besetzt.
  - Das Protokoll nennt nie die Adresse.
  - Geprüft durch `npm run test:link` und `npm run test:access`.

### REQ-SEC-021 Warnung vor fremden Links
- **Seit:** 4.40.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Der Text eines Links kann ein anderes Ziel vortäuschen. Ein Hinweis zeigt vor dem Öffnen, wohin er wirklich führt.
- **Akzeptanzkriterien:**
  - Die Administration wählt unter „Sicherheit“: nicht warnen (Standard), warnen mit Ausnahmen je Person oder immer warnen.
  - Der Hinweis zeigt den Namen der Seite und die Adresse. Namen mit Sonderzeichen stehen in der technischen Schreibweise (`xn--…`) da, mit einer Erklärung. Auf Anmeldedaten vor dem Namen und auf unverschlüsselte Verbindungen weist er hin.
  - Er gilt für Links an Elementen, in Texten, Karten, Chat und Kommentaren sowie für Einbettungen, die in einem neuen Tab öffnen. Links auf die eigene Installation öffnen ohne Hinweis.
  - „Für diese Seite nicht mehr fragen“ gilt für genau diesen Namen, je Person und Browser. Der Server erfährt davon nichts. Bei „immer warnen“ und bei Adressen mit Anmeldedaten gibt es die Ausnahme nicht.
  - Nicht erfasst ist das Öffnen über das Kontextmenü des Browsers.

### REQ-SEC-022 Schutz der Displays
- **Seit:** 4.48.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Ein Display ohne Konto liest ein Board nur, solange die Kopplung und das Recht dahinter gelten ([REQ-BOARD-034](08-boards-teilen.md)).
- **Akzeptanzkriterien:**
  - Der Code hat 8 zufällige Zeichen aus 31 möglichen, gilt 5 Minuten und nur einmal. Je Person sind 10 Eingaben in 10 Minuten möglich, richtige eingeschlossen.
  - Das Geheimnis des Geräts (192 Bit) ist vom Code unabhängig und wird nie angezeigt. Wer den Code abliest, kann das Board nicht abrufen. In der Datenbank stehen beide nur als Hash.
  - Neue Codes sind je Adresse und je IPv6-Netz (/48) begrenzt, damit wenige Herkünfte nicht alle Plätze für wartende Geräte belegen.
  - Der Server prüft bei jedem Abruf Frist, Board, Vorgaben der Administration und ob das Konto der koppelnden Person aktiv ist und noch Besitzerrechte hat. Fehlt etwas, endet die Kopplung endgültig, auch wenn das Recht später zurückkommt.
  - Dieselbe Prüfung läuft zusätzlich alle 20 Sekunden ohne Abruf, je Durchgang für höchstens 500 Kopplungen. So endet eine Kopplung auch, wenn das Gerät gerade aus ist.
  - Archivieren, Löschen und eine strengere Vertraulichkeitsstufe beenden Kopplungen in der Datenbank selbst.
  - Die Seite `/display` und ihre Routen lesen keine Sitzung, laden nichts Fremdes und lassen sich nicht in Rahmen einbetten.
  - Beendete Kopplungen löscht der Server nach 7 Tagen.

### REQ-SEC-023 Schutz der Zugangsdaten und Abrufe bei Nextcloud und WebDAV
- **Seit:** 4.49.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Zugangsdaten zu fremden Servern und die Abrufe damit ([REQ-UPL-010](12-uploads-virenschutz.md)) eröffnen weder anderen Personen noch über den Server neue Wege.
- **Akzeptanzkriterien:**
  - Zugangsdaten liegen nur verschlüsselt in der Datenbank (AES-256-GCM), gebunden an Person, Server und dessen Adresse: In einer anderen Zeile oder mit einer anderen Adresse lassen sie sich nicht öffnen. Der Schlüssel kommt aus `CREDENTIALS_KEY` und steht nicht in der Datenbank. Ohne Schlüssel lässt sich die Funktion nicht einschalten.
  - Zugangsdaten stehen in keiner Antwort und in keinem Protokoll. Andere Personen, auch die Administration, sehen nur die Zahl der verbundenen Konten je Server.
  - Sie werden gelöscht mit dem Konto, beim Sperren des Kontos (Administration und SCIM), beim Trennen, beim Entfernen des Servers und beim Abschalten der Funktion. Ist sie beim Start aus, wird noch Vorhandenes gelöscht. Ein fehlender Schlüssel gilt nicht als abgeschaltet und löscht nichts.
  - App-Kennwörter, die vibeboard bei der Anmeldung im Browser selbst erhalten hat, widerruft der Server in all diesen Fällen, außerdem beim erneuten Verbinden und wenn eine bestätigte Anmeldung nicht mehr gespeichert wird. Das läuft im Hintergrund und begrenzt. Selbst eingegebene Kennwörter widerruft er nie.
  - Abrufe gehen nur an den eingetragenen Server, an genau die geprüfte IP-Adresse. Weiterleitungen folgt der Server nicht. Private Netze sind nur erlaubt, wenn die Administration den Server so eingetragen hat; der eigene Rechner (Loopback und seine eigenen Adressen), Link-Local- und Metadaten-Adressen bleiben auch dann gesperrt, ebenso ihre Schreibweisen in IPv6. Namen interner Server löst er höchstens zweimal zugleich auf und merkt sich das Ergebnis 30 Sekunden; geprüft wird die Adresse bei jeder Verbindung.
  - Die Adressen der Anmeldung im Browser müssen zum eingetragenen Server gehören. Das Einmal-Token dieser Anmeldung erfährt der Browser nicht, es gilt 20 Minuten und nur für die Person, die sie begonnen hat. Vorübergehende Störungen der Nextcloud (keine Antwort, 429, 5xx) beenden die Anmeldung nicht.
  - Pfade kommen als Liste einzelner Namen; „.“, „..“, Schrägstriche und ihre verschlüsselten Formen werden abgelehnt. Von den Antworten zählt nur, was unmittelbar im angefragten Ordner liegt.
  - Antworten sind begrenzt: Ordner auf 4 MB und 15 Sekunden, Dateien auf die Größe für Uploads und 60 Sekunden. XML wird ohne DTD und Entitäten gelesen, der Aufwand wächst nur mit der Länge. Eine Ordnerliste hält den Server auch bei feindlicher Antwort nicht länger als etwa 50 ms am Stück auf (`npm run test:link` misst es).
  - Verbindungsversuche sind auf 10 in zehn Minuten je Person begrenzt, Fehlversuche zusätzlich auf 10 in 15 Minuten je Server und Anmeldename. Abgelehnte Versuche stehen im Sicherheitsprotokoll, ohne Anmeldenamen. Gleichzeitige Abrufe sind je Person und insgesamt begrenzt.
  - Geändert in 4.55.2: Der Widerruf wird wiederholt, wenn die Nextcloud nicht antwortet oder der Server neu startet: etwa stündlich, höchstens sieben Tage lang. So lange bleibt das App-Kennwort verschlüsselt gespeichert, ohne Bezug zur Person. Danach oder ohne passenden Schlüssel bleibt es in der Nextcloud bestehen.
  - Geändert in 4.55.4: Die Anmeldung im Browser nennt der Nextcloud den Namen des Kontos in vibeboard (im User-Agent, nur ASCII), damit sichtbar ist, für wen sie gilt.

### REQ-SEC-024 Zugangsdaten zu anderen Diensten verschlüsseln
- **Seit:** 4.50.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Wer nur die Datenbank oder eine Sicherung davon in die Hände bekommt, kann mit den gespeicherten Zugangsdaten nichts anfangen.
- **Akzeptanzkriterien:**
  - Mit `CREDENTIALS_KEY` (mindestens 32 Zeichen) liegen verschlüsselt (AES-256-GCM): SMTP-Kennwort, Kennwort des LDAP-Dienstkontos, Client-Secret für Keycloak, Schlüssel der Bildsuche, seit 4.54.0 Schlüssel des KI-Dienstes, Token für Jira und Azure DevOps und die Adressen der Webhooks. Zugangsdaten zu Nextcloud und WebDAV sind es immer ([REQ-SEC-023](#req-sec-023-schutz-der-zugangsdaten-und-abrufe-bei-nextcloud-und-webdav)).
  - Neue Werte werden sofort verschlüsselt, vorhandene beim Start. Das ist wiederholbar und verträgt zwei Server, die gleichzeitig starten. Jeder Wert ist an seinen Zweck und seine Zeile gebunden, Token auch an die Adresse des Dienstes: An anderer Stelle lässt er sich nicht öffnen.
  - Ohne Schlüssel läuft alles weiter wie bisher. Übersicht der Administration und Startprotokoll weisen auf Zugangsdaten im Klartext hin.
  - Fehlt der Schlüssel später, ist er zu kurz oder ein anderer, startet der Server trotzdem, und die Anmeldung mit Kennwort geht weiter. Betroffene Funktionen melden, dass die Zugangsdaten neu einzutragen sind; die Administration sieht, welche. Verschlüsseltes bleibt unverändert, bis jemand es neu einträgt oder entfernt: Mit dem richtigen Schlüssel geht nach einem Neustart alles wieder. Ist das Kennwort des LDAP-Dienstkontos nicht lesbar, unterbleibt die Anmeldung am Verzeichnis, statt es mit leerem Kennwort zu versuchen.
  - Für Jira und Azure DevOps lässt sich das Token einer Verbindung ersetzen. Adresse, Benutzer und verbundene Boards bleiben. Das kann nur die Administration, und es steht im Sicherheitsprotokoll.
  - Für einen Wechsel nennt `CREDENTIALS_KEY_OLD` den bisherigen Schlüssel. Beim Start wird alles mit dem neuen verschlüsselt, danach kann der alte entfallen.
  - **Bewusst nicht verschlüsselt** sind die Geheimnisse der Zwei-Faktor-Anmeldung: Ein verlorener Schlüssel sperrte sonst alle damit aus, auch die Administration. Ebenso der interne Schlüssel in `server_secrets`: Daraus entstehen Kennungen von Beiträgen, ohne ihn ließe sich kein Board öffnen, und Zugang zu einem anderen Dienst gibt er nicht. Kennwörter und Tokens der Konten liegen ohnehin nur als Hash vor.
  - Sicherungen von vorher, auch die automatische vor dem Upgrade auf 4.50.0, enthalten die Zugangsdaten weiter im Klartext. Die Dokumentation empfiehlt, sie nach der Umstellung zu wechseln.

### REQ-SEC-025 Entzug von Rechten beim Verbinden mit einem Board
- **Seit:** 4.52.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Eine Verbindung zu einem Board trägt nie eine Rolle, die inzwischen entzogen ist.
- **Akzeptanzkriterien:**
  - Baut ein Fenster die Verbindung auf, während der Zugriff, die Rolle oder die Sitzung endet, prüft der Server Sitzung und Rolle erneut aus der Datenbank. Mit entzogenem Zugriff kommt keine Verbindung zustande, mit geänderter Rolle muss sich das Fenster neu verbinden.
  - Das gilt für Server-Sent Events und für den Rückfall auf Long-Polling.
  - Läuft beim Entzug schon eine Anfrage mit Änderungen, übernimmt der Server daraus nichts mehr, was noch nicht angewendet ist.
  - Geändert in 4.55.2: Das gilt auch, wenn die Person das Board inzwischen verlassen hat, solange die Anfrage dauert, etwa während der Virenprüfung eines Bildes, und ebenso für Kommentare und das Heben der Hand.
  - `npm run test:ops` legt den Entzug genau dazwischen.

### REQ-SEC-026 Weitergabe von Inhalten an einen KI-Dienst
- **Seit:** 4.54.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** An den eingetragenen Dienst geht nur, was eine berechtigte Person bewusst sendet, und seine Antwort kann keinen Schaden anrichten.
- **Akzeptanzkriterien:**
  - Nötig sind ein Konto, „Bearbeiten“ und das Recht zu kopieren. Gäste, archivierte Boards und der Inkognito-Modus sind ausgeschlossen, ebenso Boards, deren Besitzer oder Vertraulichkeitsstufe KI abschaltet. Der Server prüft das vor dem Senden und nach der Antwort noch einmal aus der Datenbank. Ist ein Recht inzwischen entzogen, der eingetragene Dienst ein anderer oder ein gesendeter Text privat oder verborgen, wird die Antwort verworfen.
  - Der Browser nennt nur Kennungen. Der Server liest die Texte selbst und nimmt nur, was die Person sieht und was alle mit Zugriff sehen. Private und verborgene Inhalte bleiben auch dann hier, wenn die Person sie sehen darf; die Antwort verrät nicht, ob es sie gibt.
  - Hinaus gehen Texte und laufende Nummern, keine Kennungen, keine Namen aus Feldern für Personen, kein Name des Boards oder der sendenden Person. Dokumente, Code, Dateien, Bilder, Kommentare und synchronisierte Kopien sind nicht dabei.
  - Nur der Server spricht mit dem Dienst, und nur unter der eingetragenen Adresse. Weiterleitungen folgt er nicht. Der eigene Rechner und Metadaten-Adressen von Cloud-Anbietern bleiben gesperrt. Antworten sind auf 1 MB und die eingestellte Zeit begrenzt.
  - Der Schlüssel erscheint in keiner Antwort und keinem Protokoll. Fehlertexte des Dienstes werden weder angezeigt noch protokolliert, weil sie Inhalte wiederholen können. Das Anwendungsprotokoll nennt nur Art, Länge und Dauer einer Anfrage.
  - Boardinhalt steht in der Anfrage als Daten zwischen zufälligen Marken, getrennt von den Anweisungen. Der Dienst erhält keine Werkzeuge.
  - Antworten gelten als nicht vertrauenswürdig: festes Format, begrenzte Größe, nur reiner Text, nur Nummern aus der Anfrage. Was nicht passt, wird abgelehnt statt gekürzt. Damit niemand benachrichtigt wird, bleibt in Zusammenfassungen, Titeln, Diagrammen und Mindmaps kein „@“ stehen; in E-Mail-Adressen wird es zum breiten „＠“. Übersetzungen behalten nur Erwähnungen, die schon im Original stehen. Klick-Anweisungen in Diagrammen entfallen an jeder Stelle.
  - Eingefügt wird nur über die gewöhnlichen Operationen mit den Rechten der Person.
  - Bricht die Person ab, endet auch der Abruf beim Dienst.

### REQ-SEC-027 Grenzen für Eingaben vor der Verarbeitung
- **Seit:** 4.54.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Die Länge einer Eingabe wird geprüft, bevor der Server sie verarbeitet. Seine Rechenzeit wächst höchstens gleichmäßig mit ihr.
- **Akzeptanzkriterien:**
  - Routen, die ohne Anmeldung Angaben wie Name, Adresse, Kennwort oder Token annehmen, lesen höchstens 16 KB. Ausgenommen ist die Antwort des SAML-Dienstes, die größer sein darf.
  - Namen, Adressen, Dateinamen und einzeiliger Freitext werden auf eine einheitliche Unicode-Schreibweise gebracht. Für gewöhnliche Texte aller Sprachen ist das Ergebnis dasselbe wie ohne Grenze.
    - Geändert in 4.55.4: Das gilt auch für Namen von Boards, Teams und Ordnern sowie für Texte in Umfragen und Zufallsauswahl. Unsichtbare und die Schreibrichtung ändernde Zeichen entfallen. Bestehende Namen bleiben, bis sie jemand ändert. Einen Boardnamen ohne lesbares Zeichen lehnt der Server mit 400 ab.
  - Kennwörter werden weder gekürzt noch verändert. Jedes gültige Kennwort gilt weiter, auch wenn ein Gerät Umlaute anders zusammensetzt. Ein zu langes Kennwort wird wie ein falsches behandelt, mit derselben Meldung.
  - Geändert in 4.55.3: Aufwendige Abrufe laufen nur begrenzt oft und begrenzt viele zugleich. Weitere warten kurz, danach antwortet der Server mit 429 und nennt, wann es wieder geht. Warten sie, halten sie keine Verbindung zur Datenbank belegt.
