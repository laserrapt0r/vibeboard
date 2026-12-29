# 09 – Konten und Anmeldung

### REQ-AUTH-001 Registrierung
- **Seit:** 2.0.0, geändert in 3.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Pflichtangaben: Benutzername (3–32 Zeichen, Buchstaben, Ziffern, `.` `_` `-`), E-Mail-Adresse, Kennwort; optional Anzeigename.
  - Das erste Konto einer Installation wird Administrator und ist sofort aktiv.
  - Weitere Registrierungen sind nur möglich, wenn ein Mailserver eingerichtet ist.
  - Registrierungsmodus *offen*, *mit Freigabe* oder *geschlossen* ([REQ-ADMIN-004](10-administration.md)).
  - Bei bereits verwendeter E-Mail-Adresse sieht die Antwort aus wie bei einer erfolgreichen Registrierung; die Inhaberin bzw. der Inhaber der Adresse erhält stattdessen einen Hinweis per E-Mail.
  - Geändert in 4.0.0: Pflichtangaben sind Name, E-Mail-Adresse und Kennwort. Der Name ist ein Anzeigename (1–60 Zeichen, Leerzeichen erlaubt, Steuerzeichen werden entfernt) und muss nicht eindeutig sein; einen eigenen Benutzernamen gibt es nicht mehr.
  - Geändert in 4.55.4: Namen enthalten keine unsichtbaren Zeichen und keine Steuerzeichen für die Schreibrichtung. Das gilt auch für Gäste und für Namen aus einem Anmeldedienst. Vorhandene Namen bleiben, bis jemand sie ändert.
  - Geändert in 4.55.4: Die Kennung einer Einladung steht im Link hinter `#` und verschwindet sofort aus der Adresszeile. Früher verschickte Links gelten weiter.
  - Geändert in 4.55.5: Lässt sich eine Einladung gerade nicht prüfen, sagt die Seite das. Die Kennung geht trotzdem mit, und der Server entscheidet bei der Registrierung.

### REQ-AUTH-002 E-Mail-Bestätigung
- **Seit:** 3.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Nach der Registrierung wird ein Bestätigungslink verschickt (48 Stunden gültig, einmal verwendbar).
  - Eine Anmeldung ist erst nach Bestätigung möglich; die Anmeldeseite bietet dann „Bestätigungsmail erneut senden“ an.
  - Nie bestätigte Konten ohne Boards werden nach 14 Tagen gelöscht.
  - Der Token wird nach dem Öffnen aus der Adresszeile entfernt.
  - Geändert in 4.28.1: Die Bestätigung verlangt das Kennwort der Registrierung und gilt nur für die Adresse, an die der Link ging.
  - Geändert in 4.55.4: Die Bestätigungsmail nennt den gewählten Namen nicht, denn die Adresse kann jemand anderem gehören.

### REQ-AUTH-003 Keine Wegwerf-E-Mail-Adressen
- **Seit:** 3.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Adressen bekannter Wegwerf-Anbieter (Liste mit ca. 10.000 Domains, inklusive Subdomains) werden mit verständlicher Meldung abgelehnt.
  - Zusätzliche Sperrliste und optionale Erlaubnisliste (nur diese Domains) in der Administration.

### REQ-AUTH-004 Sichere Kennwörter
- **Seit:** 3.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Kennwortrichtlinie nach NIST SP 800-63B.
- **Akzeptanzkriterien:**
  - Mindestlänge 12 Zeichen (einstellbar 8–64), höchstens 256 Zeichen; keine erzwungenen Zeichenklassen.
  - Abgelehnt werden: die 10.000 häufigsten Kennwörter, bekannte Grundwörter mit angehängten Ziffern/Zeichen, Tastaturreihen und Folgen, Wiederholungen sowie Kennwörter, die Name oder E-Mail-Adresse enthalten (geändert in 4.0.0: Name statt Benutzername).
  - Optional: Abgleich mit der Pwned-Passwords-Datenbank per k-Anonymität (standardmäßig aus).
  - Eine Stärkeanzeige gibt beim Eintippen Rückmeldung; geprüft wird verbindlich auf dem Server.

### REQ-AUTH-005 Anmeldung
- **Seit:** 2.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Mit Benutzername oder E-Mail-Adresse und Kennwort.
  - Geändert in 4.0.0: Anmeldung nur noch mit E-Mail-Adresse und Kennwort. Übergang für ältere Konten ohne E-Mail-Adresse: Anmeldung mit dem bisherigen Namen, sofern genau ein Konto ohne Adresse diesen Namen trägt; die Startseite und die Administration weisen auf fehlende Adressen hin. „Kennwort vergessen“ und „Bestätigungsmail erneut senden“ arbeiten nur mit der E-Mail-Adresse.
  - Geändert in 4.0.1: Scheitert eine Anmeldung mit einer Eingabe ohne „@“, erklärt die Meldung, dass die Anmeldung mit der E-Mail-Adresse erfolgt (für alle solchen Eingaben gleich, unabhängig davon, ob ein Konto existiert). Das Formular weist unter dem Feld darauf hin.
  - Fehlermeldungen unterscheiden nicht zwischen unbekanntem Konto und falschem Kennwort.
  - Deaktivierte, unbestätigte und noch nicht freigeschaltete Konten erhalten eine passende Meldung (erst nach korrektem Kennwort).
  - Nach der Anmeldung wird zur ursprünglich aufgerufenen Seite weitergeleitet – nur innerhalb der Anwendung.
  - Geändert in 4.15.0: Bei der Anmeldung zählen nur Fehlversuche: 10 je Konto in 15 Minuten, 30 je Adresse in 10 Minuten; beim zweiten Faktor ebenso. Viele Personen hinter einer Adresse sperren sich damit nicht aus.
  - Geändert in 4.28.1: Fehlversuche zählen je Konto und Adresse (10 in 15 Minuten) und je Konto insgesamt (60 in 15 Minuten). IPv6-Adressen eines /64-Netzes zählen als eine. Fremde Fehlversuche sperren damit niemanden sofort aus.
  - Geändert in 4.55.2: Ändern sich Kennwort, Rolle oder Status während einer Anmeldung mit Kennwort, entsteht keine Sitzung. Die Person meldet sich neu an.
  - Geändert in 4.55.3: Viele Personen hinter einer gemeinsamen Adresse können sich nacheinander anmelden: Kennwörter werden höchstens zwei zugleich geprüft, weitere Anmeldungen warten bis zu 40 Sekunden. Kämen auf einem langsamen Server nicht alle in dieser Zeit an die Reihe, erfahren die Überzähligen es sofort und können es gleich noch einmal versuchen. Fehlversuche zählen je Konto und je Adresse, erfolgreiche Anmeldungen verbrauchen davon nichts.
  - Geändert in 4.56.5: Zur aufgerufenen Seite gehört auch der Teil hinter „#“, zum Beispiel der Kommentar aus einer E-Mail. Bei Einladungs- und Vorlagenlinks steht dort die Kennung, sie wird nicht übernommen.

### REQ-AUTH-006 Zwei-Faktor-Anmeldung (TOTP)
- **Seit:** 3.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Einrichtung per QR-Code oder manuell eingegebenem Schlüssel; Aktivierung erst nach Eingabe eines gültigen Codes.
  - 10 Wiederherstellungscodes, jeweils einmal verwendbar, neu erzeugbar (mit Kennwortbestätigung).
  - Bei aktivierter Zwei-Faktor-Anmeldung wird nach dem Kennwort ein Code verlangt; ein Code kann nicht zweimal verwendet werden.
  - Ausschalten nur mit Kennwort; Hinweis-Mail bei Aktivierung und Deaktivierung.
  - Für Administratoren kann sie verpflichtend gemacht werden ([REQ-ADMIN-005](10-administration.md)).
  - Geändert in 4.28.1: Die Einrichtung verlangt das Kennwort, ohne nutzbares lokales Kennwort eine frische Anmeldung.
  - Geändert in 4.55.1: Ist der zweite Faktor für die Administration vorgeschrieben, ruhen ohne ihn alle Vorrechte ([REQ-ADMIN-005](10-administration.md)). Wer ihn ausschaltet oder zurückgesetzt bekommt, verbindet sich auf offenen Boards mit den verbleibenden Rechten neu.
  - Geändert in 4.55.2: Nach einem Kennwortwechsel gilt eine begonnene Anmeldung mit zweitem Faktor nicht mehr. Wird die Einrichtung doppelt abgeschickt, gilt nur die erste.
  - Geändert in 4.55.4: Nach einer Anmeldung über einen anderen Dienst liegt die begonnene Anmeldung bis zum Code in einem `HttpOnly`-Cookie und nicht mehr in der Adresse.
  - Geändert in 4.55.4: Die frische Anmeldung bei Konten ohne nutzbares lokales Kennwort regelt REQ-AUTH-016.
  - Geändert in 4.56.5: Der Dialog mit den Wiederherstellungscodes schließt nicht durch einen Klick daneben und fragt nach, wenn die Codes nicht kopiert wurden.

### REQ-AUTH-007 Kennwort vergessen
- **Seit:** 2.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Link per E-Mail, eine Stunde gültig, einmal verwendbar; die Antwort verrät nicht, ob ein Konto existiert.
  - Nach dem Zurücksetzen werden alle Sitzungen beendet; die E-Mail-Adresse gilt dadurch als bestätigt.
  - Bei ungültigem neuem Kennwort bleibt der Link gültig.
  - Geändert in 4.21.0: Das Zurücksetzen widerruft auch alle Zugriffstokens (REQ-AUTH-016).
  - Geändert in 4.28.1: Nach dem Zurücksetzen geht ein Hinweis per E-Mail an das Konto. Neues Kennwort und neue Adresse entwerten alle offenen Links.
  - Geändert in 4.55.4: Nach einem ungültigen neuen Kennwort gilt der Link weiter, aber nicht länger als zuvor. Er lässt sich auch bei gleichzeitigen Anfragen nur einmal einlösen.
  - Geändert in 4.55.7: Der Link gilt erst als eingelöst, wenn das neue Kennwort gespeichert ist. Ist der Server gerade ausgelastet, lässt er sich noch einmal verwenden.
  - Geändert in 4.56.6: Bestätigt der Link zugleich die Adresse eines Kontos, das auf die Freigabe wartet, erfährt es die Administration, und die Seite sagt, dass die Freigabe noch fehlt. Offene Einladungen gelten dann sofort.

### REQ-AUTH-008 Profil
- **Seit:** 2.0.0, geändert in 3.0.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Anzeigename und Farbe sind direkt änderbar.
  - Geändert in 4.0.0: Der Name ist Pflicht und für alle Funktionen der angezeigte Name (Board, Kommentare, Teams, Aktivität, Administration). Konten ohne E-Mail-Adresse werden auf der Startseite gebeten, eine Adresse zu ergänzen.
  - Eine neue E-Mail-Adresse wird erst nach Bestätigung über einen Link an die neue Adresse übernommen; die alte Adresse erhält einen Hinweis.
  - Kennwort ändern erfordert das aktuelle Kennwort, meldet andere Geräte ab und verschickt einen Hinweis.
  - Geändert in 4.21.0: Der Kennwortwechsel widerruft auch alle Zugriffstokens (REQ-AUTH-016).
  - Geändert in 4.28.1: Eine neue E-Mail-Adresse verlangt das Kennwort, ohne nutzbares lokales Kennwort eine frische Anmeldung. Der Hinweis an die bisherige Adresse geht schon beim Antrag hinaus, nach dem Wechsel enden die anderen Sitzungen. Ob eine Adresse bereits vergeben ist, verrät die Oberfläche nicht.
  - Geändert in 4.41.0: Profilbild und Kurzbeschreibung (bis 160 Zeichen) lassen sich freiwillig angeben (REQ-AUTH-019).
  - Geändert in 4.55.4: Der Link an die neue Adresse genügt nicht mehr allein. Die Seite zeigt das Konto und die neue Adresse; bestätigen kann nur, wer dort mit diesem Konto angemeldet ist oder dessen Kennwort eingibt. Ohne nutzbares lokales Kennwort geht es nur angemeldet. Ein falsches Kennwort verbraucht den Link nicht, Versuche sind begrenzt.
  - Geändert in 4.55.5: Eine offene Änderung der Adresse bleibt beim Speichern des Profils stehen. Zurückgezogen wird sie nur mit „Änderung zurückziehen“, in der Schnittstelle mit `cancelEmailChange: true`. Ist ihr Link abgelaufen, räumt das nächste Speichern sie auf.
  - Geändert in 4.56.5: Ohne Mailserver ist das Feld für die E-Mail-Adresse gesperrt und nennt den Grund.

### REQ-AUTH-009 Sitzungen und Geräte
- **Seit:** 2.0.0, geändert in 3.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Sitzungen gelten 30 Tage und enden nach 14 Tagen ohne Aktivität.
  - Unter „Sicherheit & Geräte“ sind alle Sitzungen mit Browser, Betriebssystem, IP-Adresse und letzter Aktivität sichtbar; einzelne oder alle anderen lassen sich beenden.
  - Abmelden, Kennwortwechsel und Deaktivierung beenden auch offene Live-Verbindungen der betroffenen Sitzungen.
  - Geändert in 4.21.0: „Alle anderen Geräte abmelden“ lässt Zugriffstokens bestehen, der Dialog sagt das und bietet daneben den Widerruf an (REQ-AUTH-016).
  - Geändert in 4.36.0: Zusätzlich lässt sich eine kurze Leerlaufzeit einstellen (REQ-AUTH-017). Die Fristen von 30 und 14 Tagen gelten daneben weiter.
  - Geändert in 4.55.1: Mit dem Ablauf einer Sitzung enden auch ihre offenen Verbindungen zu Boards.
  - Geändert in 4.55.3: Je Konto bleiben die 200 neuesten Sitzungen bestehen, ältere enden.
  - Geändert in 4.56.3: Sitzungen ohne Aktivität seit 14 Tagen werden stündlich gelöscht und erscheinen weder in der Geräteliste noch in den Zahlen der Administration. Ein offenes Board zählt als Aktivität.

### REQ-AUTH-010 Anmeldung über Keycloak
- **Seit:** 4.3.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Authorization Code Flow mit PKCE (S256), `state` und `nonce`; `state` ist einmalig und an den Browser gebunden.
  - ID-Token: nur asymmetrische Signaturen, Prüfung von Aussteller, Empfänger, Ablauf und `nonce`.
  - Unbestätigte Adressen werden abgelehnt, außer die Administration vertraut ihnen ausdrücklich.
  - Eine nötige Rolle oder Gruppe begrenzt den Zugang; eine Rolle oder Gruppe kann Adminrechte vergeben.
  - Abmelden führt zur Abmeldung beim Dienst. Das Ziel nach der Anmeldung bleibt erhalten und muss innerhalb der Anwendung liegen.
  - Geändert in 4.55.4: Mehrere Anmeldungen in verschiedenen Tabs stören sich nicht mehr. Höchstens fünf begonnene bleiben je Browser offen, ältere verfallen. Das Cookie dafür trägt unter HTTPS das Präfix `__Host-`.
  - Geändert in 4.55.7: Eine andere Aussteller-Adresse oder Client-ID verlangt das Client-Geheimnis neu, oder das gespeicherte wird entfernt.

### REQ-AUTH-011 Anmeldung über LDAP und Active Directory
- **Seit:** 4.3.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Die Zuordnung ist für Active Directory vorbelegt (`objectGUID`, `sAMAccountName`, `mail`, `displayName`, `memberOf`, Filter ohne deaktivierte Konten) und änderbar.
  - Anmeldung im normalen Formular mit Anmeldename, UPN oder E-Mail-Adresse: Suche mit Dienstkonto, dann Bind als gefundene Person.
  - Nur `ldaps://` oder StartTLS, außer auf localhost. Serverzertifikate werden geprüft; eine eigene Zertifizierungsstelle ist möglich.
  - Eingaben werden im Filter maskiert, leere Kennwörter abgelehnt, mehrdeutige Treffer nicht angemeldet.
  - Fehlversuche sind auch je Verzeichniseintrag begrenzt, damit keine Kontosperre im AD entsteht.
  - Gruppen begrenzen den Zugang und vergeben Adminrechte, auf Wunsch mit verschachtelten Gruppen.
  - Fällt das Verzeichnis aus, erscheint eine klare Meldung; lokale Konten melden sich weiter an.
  - Geändert in 4.55.4: Eine abgelehnte Anmeldung dauert ungefähr gleich lange, ob es den Namen im Verzeichnis gibt oder nicht. Das Verzeichnis bekommt dadurch keine zusätzlichen Anfragen.
  - Geändert in 4.55.5: Gelungene Anmeldungen zählen nicht mehr zur Grenze je Verzeichniseintrag.
  - Geändert in 4.55.7: Ein anderer Server, ein anderes Dienstkonto und eine geänderte Verschlüsselung, Zertifikatsprüfung oder Zertifizierungsstelle verlangen das Kennwort des Dienstkontos neu, oder das gespeicherte wird entfernt.

### REQ-AUTH-012 Einmalanmeldung per Kerberos
- **Seit:** 4.3.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - HTTP Negotiate (SPNEGO) mit Keytab, ohne vorgeschalteten Proxy-Dienst; die Antwort bestätigt den Dienst gegenüber dem Browser.
  - Nur Prinzipale des eingetragenen Realms; Dienstprinzipale werden abgelehnt.
  - Mit LDAP kommen Adresse, Name und Gruppen aus dem Verzeichnis und es entsteht dieselbe Identität wie bei LDAP; ohne LDAP ist die E-Mail-Domain Pflicht und es gilt Kurzname@Domain.
  - Browser ohne Kerberos landen ohne Fehlerseite wieder bei der Anmeldung; NTLM wird nicht akzeptiert.
  - Geändert in 4.55.4: Mit LDAP zählt nur der Eintrag, dessen Feld „Anmeldename“ dem Kontonamen des Kerberos-Prinzipals gleicht. Eine gleich lautende E-Mail-Adresse genügt nicht. Eigene Suchfilter gelten zusätzlich weiter. Enthält das Feld den UPN (Attributname endet auf `PrincipalName`), wird mit dem ganzen Prinzipal verglichen.

### REQ-AUTH-013 Mehrere Anmeldemethoden und Verknüpfung
- **Seit:** 4.3.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Lokal, Keycloak, LDAP und Kerberos können gleichzeitig aktiv sein; die Anmeldeseite zeigt, was eingeschaltet ist. Standard: nur lokal.
  - Die lokale Anmeldung lässt sich auf Administratoren begrenzen, aber nie ganz abschalten (Notzugang). Das setzt eine eingeschaltete externe Methode und ein aktives Admin-Konto mit Kennwort voraus; auch das Abschalten der letzten Methode wird dann abgelehnt.
  - Die erste externe Anmeldung verknüpft ein Konto mit derselben Adresse. Admin-Konten nur nach Freigabe je Konto.
  - Neue Konten: automatisch aktiv, mit Freigabe oder gar nicht. Offene Einladungen werden eingelöst.
  - Name und Adresse folgen dem Verzeichnis. Die Rolle folgt ihm nur bei Konten ohne lokales Kennwort; die letzte Administration wird nie entzogen.
  - Rein externe Konten haben kein Kennwort: Kennwortwechsel, Zurücksetzen und Adressänderung sind gesperrt. Sie können die Zwei-Faktor-Anmeldung einrichten; zurücksetzen kann sie nur die Administration.
  - Ein eingerichteter zweiter Faktor gilt bei jeder Methode. „Administration nur mit Zwei-Faktor-Anmeldung“ gilt auch für LDAP; nur rein externe Konten mit Keycloak oder Kerberos sind ausgenommen.
  - Wird ein unbestätigtes Konto verknüpft, verliert es sein Kennwort, seine Sitzungen und offene Links (Schutz vor vorab angelegten Konten).
  - Solange eine externe Methode aktiv ist, lässt sich das letzte aktive Admin-Konto mit lokalem Kennwort weder deaktivieren noch herabstufen oder löschen.
  - Extern angemeldete Sitzungen gelten einstellbar kürzer (Standard: 7 Tage), damit im Verzeichnis gesperrte Personen herausfallen.
  - Geändert in 4.55.1: Ändert sich die Rolle durch eine Gruppe des Anmeldedienstes oder wird ein unbestätigtes Konto übernommen, enden offene Verbindungen zu Boards sofort.
  - Geändert in 4.55.4: Eine E-Mail-Adresse des Anmeldedienstes zählt nur, wenn sie genau eine Adresse ist. Sonst gilt sie als nicht angegeben: Verknüpfte Konten melden sich weiter an und behalten ihre bisherige Adresse, neue entstehen nicht.
  - Geändert in 4.56.4: Die Adresse eines Administrator-Kontos mit lokalem Kennwort folgt dem Verzeichnis nicht. Sonst ließe sich das Konto über eine dort geänderte Adresse und „Kennwort vergessen“ übernehmen.
  - Geändert in 4.56.4: Nennen Keycloak oder LDAP zu einer Adresse eine andere gleichbleibende Kennung als die schon verknüpfte, wird die Anmeldung mit einer Meldung abgelehnt: Die Adresse kann neu vergeben sein. Die Administration lässt eine neue Kennung je Konto zu, nach einem Umzug des Dienstes für alle verknüpften Konten zugleich (Administrator-Konten nur einzeln). Mit der neuen endet die bisherige. LDAP-Einträge ohne eigenes Merkmal, Kerberos ohne LDAP und SAML sind ausgenommen, weil ihre Kennungen wechseln können. Trägt die Administration später ein Merkmal ein, gehen über den Pfad verknüpfte Konten bei der nächsten Anmeldung dazu über. Wird eine Kennung ersetzt, enden Sitzungen und Zugriffstokens des Kontos. Offene Freigaben nennt die Übersicht der Administration.
  - Geändert in 4.56.4: „Externe Verknüpfung lösen“ beendet alle Sitzungen und widerruft die Zugriffstokens des Kontos. Ein Dialog nennt, dass sich das Konto über dieselbe Adresse wieder verknüpft.
  - Geändert in 4.56.4: Wird ein verknüpftes Konto mit lokalem Kennwort zur Administration ernannt, entscheidet die ernennende Person, ob die Verknüpfung bleibt. Ohne diese Angabe lehnt der Server ab. Eine offene Freigabe für neue Kennungen erlischt beim Ernennen.

### REQ-AUTH-014 Anmeldung über SAML
- **Seit:** 4.4.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - SAML 2.0 mit signierten Assertions, `InResponseTo`-Prüfung und Bindung an den Browser. Unsignierte oder wiederholte Antworten werden abgelehnt.
  - Attribute für Adresse, Name und Gruppen sind einstellbar; Gruppen begrenzen den Zugang und vergeben Adminrechte. Metadaten sind abrufbar.
  - Für Verknüpfung und Notzugang gilt REQ-AUTH-013.
  - Geändert in 4.55.3: Antworten des Anmeldedienstes sind in Größe und Umfang begrenzt und werden in einem eigenen Prozess mit Grenzen für Zeit und Speicher geprüft. An den Prüfungen selbst (Signatur, Zuordnung zur Anfrage, Frist, Wiederholung) ändert das nichts. Eine Antwort gilt nur in dem Browser, der die Anmeldung begonnen hat.
  - Geändert in 4.55.3: Antworten prüft ein eigener Prozess, eine nach der anderen; er bleibt für die nächsten bereit und wird bei Zeitüberschreitung ersetzt. Melden sich zu viele zugleich an, zeigt der Server das an, ohne einen Fehlversuch zu vermerken. Die begonnene Anmeldung bleibt dabei gültig, Neuladen genügt.
  - Geändert in 4.55.4: Die Einstellung „Adressen dieses Anbieters sind bestätigt“ entscheidet, ob über eine Adresse aus SAML Konten verknüpft oder angelegt und Einladungen eingelöst werden. Neu eingerichtet ist sie aus. War SAML beim Aktualisieren schon eingeschaltet, bleibt es beim bisherigen Verhalten; die Administration sieht einen Hinweis, bis sie die Einstellung ausschaltet oder ausdrücklich bestätigt.
  - Geändert in 4.55.5: Kennzeichnet der Anbieter seine Kennung als nur für eine Anmeldung gültig (NameID-Format `transient`), gilt zuerst eine schon bestehende Verknüpfung mit genau dieser Kennung. Sonst erkennt vibeboard das Konto jedes Mal an der bestätigten Adresse und legt keine Verknüpfung an. Administrator-Konten werden dann mit einer Meldung abgelehnt, die den Weg über das lokale Kennwort nennt; die Freigabe bleibt erhalten, und die Administratorgruppe vergibt die Rolle nicht. Wechselnde Kennungen ohne diese Kennzeichnung verdrängen je Konto und Anbieter alle bis auf die zehn zuletzt benutzten.
  - Geändert in 4.55.5: Auch zum Bestätigen verlangt vibeboard die für die Anmeldung nötige Gruppe.

### REQ-AUTH-015 Konten über SCIM verwalten
- **Seit:** 4.4.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - SCIM 2.0 für Benutzer: anlegen, lesen, suchen (`userName eq`), ändern (PUT, PATCH), sperren. Standardmäßig aus.
  - Zugriff nur mit Token aus der Administration; gespeichert wird nur sein Hash, angezeigt wird es einmal.
  - DELETE sperrt, statt zu löschen: Boards bleiben, Sitzungen enden sofort. Das letzte lokale Admin-Konto lässt sich nicht sperren, die Adresse lokaler Admins nicht ändern. Gruppen werden nicht übertragen.
  - Geändert in 4.28.1: Übernimmt SCIM ein noch unbestätigtes Konto, verliert es Kennwort, Sitzungen und offene Links.
  - Geändert in 4.55.1: SCIM hebt nur Sperren auf, die über SCIM entstanden sind, nie eine der Administration. Schon vorher gesperrte Konten gelten als von der Administration gesperrt, soweit das Sicherheitsprotokoll nichts anderes belegt. Das Entsperren steht im Sicherheitsprotokoll.
  - Geändert in 4.55.2: Das letzte lokale und das letzte aktive Administrator-Konto bleiben auch bei gleichzeitigen Änderungen aktiv. Angaben, die eine Anfrage nicht nennt, bleiben unverändert.
  - Geändert in 4.55.4: Nur `userName` und die Haupt- oder dienstliche Adresse ändern die Anmeldeadresse; `userName` hat Vorrang. Private und andere Nebenadressen werden ignoriert.
  - Geändert in 4.55.5: Ein einzelner geänderter Namensteil ändert den Anzeigenamen nicht, dazu braucht es Vor- und Nachnamen oder einen vollständigen Namen. `null` gilt als nicht angegeben, und `name` darf verschachtelt sein.
  - Geändert in 4.56.3: Startet der Server neu, erhält der Anbieter eine Antwort im Format von SCIM (503 mit `Retry-After`).

### REQ-AUTH-016 Persönliche Zugriffstokens
- **Seit:** 4.21.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Eigene Programme und Skripte greifen im Namen einer Person auf die öffentliche API zu ([REQ-IO-010](07-export-import.md)), ohne deren Kennwort zu kennen.
- **Akzeptanzkriterien:**
  - Unter „Sicherheit & Geräte“ lassen sich Tokens anlegen (Bezeichnung, Umfang „nur lesen“ oder „lesen und schreiben“, Gültigkeit), auflisten und widerrufen. Der Abschnitt erscheint nur bei eingeschalteter API oder vorhandenen Tokens.
  - Vorbelegt sind „nur lesen“ und 30 Tage, höchstens 365. Unbegrenzt gültige Tokens gibt es nicht. Für extern verwaltete Konten sind es höchstens 30 Tage, weil im Verzeichnis gesperrte Personen nur über den Ablauf herausfallen.
  - Der Klartext erscheint genau einmal nach dem Anlegen. Gespeichert wird nur der SHA-256-Hash eines 256-Bit-Zufallswerts. Die Liste zeigt den Anfang (`vbp_` und sechs Zeichen), Umfang, Ablauf und letzte Verwendung (höchstens alle fünf Minuten geschrieben).
  - Anlegen erfordert das Kennwort, bei Konten ohne nutzbares lokales Kennwort eine höchstens 15 Minuten alte Anmeldung. Widerrufen geht ohne erneute Bestätigung und auch bei abgeschalteter API.
  - Höchstens 10 gültige Tokens je Person. Gäste können keine anlegen.
  - Alle Tokens werden widerrufen bei Kennwortwechsel, Zurücksetzen, neuem Kennwort durch die Administration, Sperren des Kontos (auch über SCIM) und wenn die Administration alle Sitzungen beendet. Mit dem Konto werden sie gelöscht. Entsperren belebt sie nicht wieder.
  - Anlegen und Widerrufen stehen im Sicherheitsprotokoll, ohne Klartext und Hash. Über ein neues Token informiert eine E-Mail.
  - Abgelaufene Tokens werden 30 Tage nach Ablauf gelöscht.
  - Geändert in 4.55.1: Wird ein Konto extern verwaltet oder die lokale Anmeldung auf die Administration beschränkt, gelten vorhandene Tokens höchstens noch 30 Tage.
  - Geändert in 4.55.1: Zugriffstokens von Administratoren ohne vorgeschriebenen zweiten Faktor haben nur die Rechte eines gewöhnlichen Kontos.
  - Geändert in 4.55.4: Bei Konten ohne nutzbares lokales Kennwort zählt nicht mehr, wann die Sitzung entstand, sondern wann die Person sich zuletzt selbst ausgewiesen hat. Wer über Keycloak oder SAML angemeldet ist, bestätigt das beim Anmeldedienst; nennt Keycloak schon bei der Anmeldung eine frische Eingabe, entfällt das. Nennt ein Anbieter nie, wann sich jemand ausgewiesen hat, ist das Bestätigen nicht möglich; die Administration sieht dann einen Hinweis. Bei Kerberos mit LDAP meldet man sich dafür mit Kennwort an, ohne LDAP zählt weiter die neue Anmeldung. Dasselbe gilt für neue E-Mail-Adresse und Zwei-Faktor-Anmeldung.
  - Geändert in 4.56.5: Das neue Token bleibt bei einem Klick daneben stehen; wer schließt, ohne es kopiert zu haben, wird gefragt.

### REQ-AUTH-017 Abmeldung nach Untätigkeit
- **Seit:** 4.36.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** An einem verlassenen Gerät bleibt niemand lange angemeldet.
- **Akzeptanzkriterien:**
  - Die Administration legt unter „Sicherheit“ eine Leerlaufzeit fest. Standard: 0 = aus, dann verhält sich alles wie vorher. Beim Einschalten beginnt die Frist für bestehende Sitzungen neu. Beim Verkürzen bleibt jeder Person ihre restliche Zeit, höchstens die neue Leerlaufzeit; offene Seiten erfahren davon binnen zwei Minuten und warnen rechtzeitig.
  - Der Server beendet die Sitzung und trennt ihre Live-Verbindungen. Es zählen nur eine neue Anmeldung und gemeldete Eingaben (Maus, Tastatur, Berührung, auch über Bildschirmleser), nicht aber eine gehaltene Taste, ein von der Seite gesetzter Fokus, Live-Verbindung, Abrufe, Zeiger anderer oder der Abgleich im Hintergrund.
  - Vor dem Ende erscheint eine Warnung mit Restzeit, höchstens fünf Minuten und höchstens die halbe Leerlaufzeit vorher. Während der Warnung verlängert nur die Schaltfläche (oder das Schließen des Dialogs).
  - Tätigkeit in einem Tab gilt für alle Tabs derselben Sitzung.
  - Liegt Ungespeichertes vor, wird der Inhalt verdeckt statt verworfen. Meldet sich dieselbe Person in einem anderen Tab wieder an, geht es weiter und die Änderungen werden gespeichert. Bei einer anderen Person gilt REQ-AUTH-018.
  - Für Gäste gilt die Regel nur, wenn die Administration das zusätzlich einschaltet (Standard: aus), weil ein Gast mit der Sitzung auch die Zuordnung eigener Beiträge verliert.
  - Zugriffstokens der API und SCIM sind nicht betroffen, sie haben eigene Fristen. „Angemeldet bleiben“ als dauerhafte Ausnahme gibt es nicht.
  - Nach der Abmeldung wird nicht automatisch zum SSO-Anbieter weitergeleitet. Dazu kennzeichnet der Server das Ende wegen Untätigkeit, bis zu eine Stunde lang und nur gegenüber der beendeten Sitzung selbst; das gilt auch im Long-Polling. Dessen eigene Sitzung beendet vibeboard nicht.
  - Eingaben in eingebetteten fremden Inhalten erkennt der Browser nicht; sie zählen nicht als Tätigkeit. Die Regel schützt verlassene Geräte, nicht vor einem veränderten Programm, das Tätigkeit vortäuscht.
  - Geändert in 4.55.7: Wer einen Einladungs- oder Vorlagenlink öffnet, nachdem die Sitzung endete, kommt nach der Anmeldung dorthin zurück.

### REQ-AUTH-018 Wechsel der Person im selben Browser
- **Seit:** 4.36.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Beschreibung:** Änderungen erscheinen nie unter dem Namen einer anderen Person, auch wenn sich mehrere einen Browser teilen.
- **Akzeptanzkriterien:**
  - Ein offenes Board nennt bei jeder Anfrage, für wen es geladen wurde. Ist inzwischen jemand anderes angemeldet, lehnt der Server Lesen und Schreiben ab, auch wenn diese Person das Board bearbeiten darf. Das gilt für Live-Stream und Long-Polling.
  - Der Tab hält den Abgleich an, bevor er irgendetwas anderes tut, auch vor dem Verlassen der Seite.
  - Warten noch Änderungen, wird der Inhalt verdeckt und erklärt. Meldet sich die erste Person wieder an, werden sie gespeichert. Verworfen werden sie nur auf ausdrücklichen Wunsch.
  - Wartet nichts, öffnet sich die Übersicht der neuen Person.
  - Ein Konto gilt gegenüber einem Gastzugang als andere Person. Änderungen des Gasts lassen sich danach in diesem Browser nicht mehr speichern, weil sein Zugang endet; die Seite sagt das.
  - Geändert in 4.55.1: Beim Abmelden entfernt der Browser auch gemerkte Ansichten einzelner Boards, ebenso nach Untätigkeit, Sperre oder Ablauf der Sitzung.

### REQ-AUTH-019 Profilbild und Kurzbeschreibung
- **Seit:** 4.41.0 · **Priorität:** Kann · **Status:** umgesetzt
- **Beschreibung:** Andere erkennen, mit wem sie arbeiten.
- **Akzeptanzkriterien:**
  - Beides ist freiwillig. Der Browser schneidet das Bild quadratisch zu und kodiert es auf 192 × 192 Pixel neu, Aufnahmedaten gehen nicht mit. Der Server nimmt nur unbewegte PNG und JPEG bis 100 KB und 512 × 512 Pixel an, entfernt Aufnahmedaten und andere Begleitdaten auch selbst und prüft Dateityp und Schadsoftware ([REQ-UPL-004](12-uploads-virenschutz.md)).
  - Zu sehen bekommen es nur angemeldete Konten, die auf einem gemeinsamen Board mindestens kommentieren dürfen, und nur von Personen, die zu diesem Board gehören oder gerade dort sind. Gäste, bloße Betrachter, Einbettungen und der Inkognito-Modus zeigen Initialen.
  - Ohne Bild und wenn es nicht lädt, bleiben die Initialen zu sehen.
  - Beides lässt sich jederzeit entfernen und wird mit dem Konto gelöscht. Die Administration kann Unpassendes entfernen; das steht im Protokoll.

### REQ-AUTH-020 Zwei-Faktor-Anmeldung für alle Konten vorschreiben
- **Seit:** 4.66.0 · **Priorität:** Soll · **Status:** umgesetzt
- **Beschreibung:** Die Administration verlangt den zweiten Faktor ([REQ-AUTH-006](#req-auth-006-zwei-faktor-anmeldung-totp)) von allen, die sich mit einem Kennwort von vibeboard anmelden.
- **Akzeptanzkriterien:**
  - Standardmäßig aus. Einschalten lässt es sich nur, wenn das eigene Konto den zweiten Faktor nutzt oder über einen Dienst angemeldet ist.
  - Wem er fehlt, der kommt nach der Anmeldung und beim Öffnen jeder Seite zum Einrichten und danach dorthin, wohin er wollte. Bis dahin lehnt der Server alles andere ab, auch Anfragen mit Zugriffstokens; möglich sind nur das Einrichten, die eigenen Angaben dafür und das Abmelden.
  - Beim Einschalten enden offene Verbindungen betroffener Konten sofort. Wer den zweiten Faktor ausschaltet oder zurückgesetzt bekommt, richtet ihn wieder ein.
  - Nicht betroffen sind Anmeldungen über Keycloak, SAML, Kerberos oder LDAP, denn dort gilt die Regel des Dienstes, sowie Gäste.
  - Für Zugriffstokens zählt, ob sich das Konto hier mit einem Kennwort anmelden darf, auch wenn die Person sonst einen Dienst nutzt: Das Token könnte aus einer solchen Anmeldung stammen. Ist die lokale Anmeldung auf die Administration beschränkt, sind Tokens anderer Konten nicht betroffen.
  - Die Benutzerliste zeigt mit einem Klick die betroffenen Konten, denen der zweite Faktor fehlt.
