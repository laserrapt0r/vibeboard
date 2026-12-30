# 13 – Datenschutz und Rechtstexte

### REQ-LEGAL-001 Impressum und Datenschutzerklärung
- **Seit:** 3.1.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Beide Texte werden in der Administration („Rechtliches“) gepflegt, mit einfacher Formatierung (Überschriften, Absätze, Listen, fett, kursiv, Links) und Live-Vorschau.
  - Vorlagen zum Einfügen:
    - Impressum nach § 5 DDG
    - Datenschutzerklärung passend zur tatsächlichen Datenverarbeitung von vibeboard
    - Platzhalter in [eckigen Klammern], mit Hinweis, dass die Vorlagen keine Rechtsberatung ersetzen
  - Veröffentlichung unter `/impressum` und `/datenschutz`, ohne Anmeldung erreichbar, mit Stand-Datum.
  - Links auf der Anmelde- und Registrierungsseite, in der Übersicht, im Board-Menü und in der Administration – nur wenn ein Text hinterlegt ist.
  - Bei der Registrierung wird auf die Datenschutzerklärung hingewiesen.
  - Nur Administratoren können die Texte ändern.
  - Geändert in 3.3.0: Beim Öffnen von „Rechtliches“ erscheint der gespeicherte Text beider Dokumente im Editor. Bis 3.2.1 blieb das Impressum leer, und ein erneutes Speichern konnte es löschen.

  - Geändert in 3.7.0: Die Vorlage der Datenschutzerklärung enthält Abschnitte zu Aktivitätsverlauf, Kommentaren und Benachrichtigungen, Teams und Ordnern, Aufzeichnungen (mit Einwilligung für Tonaufnahmen) und Gastzugang.
  - Geändert in 4.55.0: Der Abschnitt zu Aufzeichnungen beschreibt auch Kamerabild und Kürzen.
  - Geändert in 4.56.1: Nummerierte Punkte zeigen ihre geschriebene Nummer, auch wenn Text dazwischen steht. Ein Absatz, der mit einem Datum beginnt, behält dessen Tag.
  - Geändert in 4.56.3: Die Vorlage der Datenschutzerklärung nennt auch die kurzlebigen Cookies während der Anmeldung sowie Sprache, zuletzt benutzte Vorlagen und Einstellungen im Profil.

### REQ-LEGAL-002 Datensparsamkeit
- **Seit:** 1.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Keine Tracking- oder Analysedienste, keine Ressourcen von Drittanbietern (Schriften, Skripte, CDNs).
  - Ausgehende Verbindungen nur zu Diensten, die die Administration einrichtet oder einschaltet: Mailserver, Virenscanner, Pwned-Passwords-API (nur 5 Zeichen eines Hashs), Anmeldedienste, Webhooks, Linkvorschau und Einfügen über Webadressen, Bildsuche, KI-Dienst, Nextcloud und WebDAV, Ticketsysteme, Office-Umwandlung.
  - Im Browser werden nur Ansichtseinstellungen im `localStorage` gespeichert. Cookies sind ausschließlich technisch notwendig: das der Sitzung und während der Anmeldung kurzlebige für den zweiten Faktor und den Anmeldedienst.
  - Geändert in 4.56.3: Verbindungen und Cookies sind vollständig aufgezählt.

### REQ-LEGAL-003 Speicherfristen
- **Seit:** 3.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Sicherheitsprotokoll: 12 Monate. Abgelaufene Sitzungen und Einmal-Links: werden stündlich gelöscht.
  - Nie bestätigte Registrierungen: 14 Tage.
  - Sicherungen vor Upgrades: die letzten 10 (einstellbar).
  - Geändert in 4.21.0: Nachrichten im Board-Chat bleiben, bis sie oder das Board endgültig gelöscht werden; die Vorlage der Datenschutzerklärung beschreibt Chat und Handzeichen.
  - Geändert in 4.21.0: Zugriffstokens: mit dem Widerruf, sonst 30 Tage nach Ablauf.
  - Geändert in 4.50.0: Solange eine Aufbewahrung gilt ([REQ-ADMIN-030](10-administration.md)), enden die Fristen für Papierkorb, gelöschte Elemente, Versionen und Aufzeichnungen auf den erfassten Boards nicht; Zurückgehaltenes wird 7 Tage nach dem Aufheben gelöscht. Einträge im Sicherheitsprotokoll zu einer Aufbewahrung bleiben, solange sie gilt. Die Vorlage der Datenschutzerklärung beschreibt Aufbewahrung und Export.
  - Geändert in 4.69.0: Je Board steht der Zeitpunkt der letzten Nutzung, ohne Bezug auf eine Person. Welche Besitzer eine Ankündigung zum Aufräumen bekamen ([REQ-BOARD-037](08-boards-teilen.md)), bleibt gespeichert, bis sie endet oder bis alle vom Verschieben erfahren haben. Die Vorlage der Datenschutzerklärung beschreibt beides.

### REQ-LEGAL-004 Rechte Dritter
- **Seit:** 2.0.0 · **Priorität:** Muss · **Status:** umgesetzt
- **Akzeptanzkriterien:**
  - Lizenzen aller enthaltenen Inhalte Dritter (Icons, Datenlisten, Vorlagen-Adaptionen) sind in `THIRD_PARTY_NOTICES.md` dokumentiert.
  - Keine fremden Marken als Produkt- oder Vorlagenname.
