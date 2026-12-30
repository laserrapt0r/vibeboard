// Formulierungshilfen für Impressum und Datenschutzerklärung (keine Rechtsberatung).
// Platzhalter stehen in [eckigen Klammern].

export const IMPRINT_TEMPLATE = `# Angaben gemäß § 5 DDG

[Vor- und Nachname bzw. Name des Unternehmens/Vereins]
[Straße Hausnummer]
[PLZ Ort]

**Vertreten durch:** [Name der vertretungsberechtigten Person – nur bei Unternehmen und Vereinen]

# Kontakt

E-Mail: [kontakt@example.de]
Telefon: [+49 …]

# Registereintrag

[Nur falls vorhanden: Registergericht und Registernummer (Handels-, Vereins- oder Partnerschaftsregister)]

# Umsatzsteuer-ID

[Nur falls vorhanden: Umsatzsteuer-Identifikationsnummer gemäß § 27a Umsatzsteuergesetz]

# Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV

[Name und Anschrift – nur bei journalistisch-redaktionellen Inhalten erforderlich, sonst Abschnitt löschen]`;

export const PRIVACY_TEMPLATE = `# Verantwortlicher

Verantwortlich für die Datenverarbeitung in dieser Anwendung ist:

[Name bzw. Unternehmen]
[Anschrift]
E-Mail: [datenschutz@example.de]

[Falls bestellt: Kontaktdaten der oder des Datenschutzbeauftragten]

# Überblick

Diese Anwendung ist ein kollaboratives Online-Whiteboard (vibeboard). Sie wird von uns selbst betrieben [auf eigenen Servern / bei folgendem Hosting-Anbieter: …]. Es werden keine Tracking- oder Analysedienste eingesetzt und keine Inhalte von Drittanbietern wie Schriften oder Skripte geladen.

# Hosting und Server-Protokolle

[Angaben zum Hosting-Anbieter einschließlich Auftragsverarbeitungsvertrag nach Art. 28 DSGVO. Falls ein vorgeschalteter Webserver oder Reverse-Proxy Zugriffsprotokolle mit IP-Adressen führt: Umfang, Zweck und Speicherdauer angeben.]

# Benutzerkonto

Für die Nutzung ist ein Benutzerkonto erforderlich. Dabei verarbeiten wir:

- Name (Anzeigename) und E-Mail-Adresse (für die Anmeldung)
- Kennwort (ausschließlich als nicht umkehrbarer Hashwert gespeichert)
- optional: Schlüssel für die Zwei-Faktor-Anmeldung und gehashte Wiederherstellungscodes
- Zeitpunkte der Registrierung, der Bestätigung der E-Mail-Adresse und der letzten Anmeldung
- die gewählte Farbe für Mauszeiger und Avatar, das Erscheinungsbild (hell, dunkel oder automatisch) sowie Darstellung und Sortierung deiner Board-Übersicht
- deine Sprache, deine zuletzt benutzten Vorlagen und deine Einstellungen im Profil (z. B. zu Benachrichtigungen per E-Mail und zu ausgeblendeten Formen)
- optional: ein Profilbild und eine Kurzbeschreibung. Beides sehen Personen mit Konto, die ein Board mit dir teilen und dort mindestens kommentieren dürfen. Du kannst es jederzeit im Profil entfernen; mit dem Konto wird es gelöscht.

Zweck ist die Bereitstellung des Kontos und der Funktionen der Anwendung. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO (Nutzungsverhältnis). Die Daten werden gespeichert, bis das Konto gelöscht wird. Registrierungen, deren E-Mail-Adresse nicht bestätigt wurde, werden nach 14 Tagen automatisch gelöscht.

# Inhalte auf Boards

Inhalte, die du auf Boards erstellst (z. B. Notizen, Texte, Zeichnungen, Bilder, Kommentare), werden gespeichert und sind für alle Personen sichtbar, mit denen das jeweilige Board geteilt ist. Sprechernotizen zu Frames sehen nur Personen, die das Board bearbeiten dürfen. Die Notizen zum Board im Seitenpanel lesen alle, die es sehen dürfen; wer sie geschrieben hat, speichern wir dort nicht. Während der Zusammenarbeit sehen andere Teilnehmende deinen Anzeigenamen, deinen Mauszeiger und deine Auswahl in Echtzeit. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO. Die Inhalte bleiben gespeichert, bis sie oder das Board gelöscht werden. Gelöschte Boards liegen zunächst im Papierkorb ihrer Besitzerin bzw. ihres Besitzers und werden nach der dort angegebenen Frist endgültig gelöscht. Fügt jemand einen Ausschnitt eines Boards als synchronisierte Kopie auf einem anderen Board ein, sehen ihn dort nur Personen, die auch das Original öffnen dürfen. Wir speichern dazu, welcher Ausschnitt gemeint ist und welches Konto ihn zuerst bereitgestellt hat.

Reaktionen (Emojis) auf Elemente speichern wir mit deinem Anzeigenamen; sie sind für alle mit Zugriff auf das Board sichtbar. Dateianhänge (z. B. PDF- oder Office-Dateien, Ton und Video) werden mit Dateiname, Größe und hochladender Person gespeichert, auf Schadsoftware geprüft und mit dem Board gelöscht; nicht mehr verwendete Dateien entfernen wir nach sieben Tagen. Das gilt auch für Dateien und Bilder, die an Karten hängen. Aus angehängten Bildern entfernen wir Aufnahmeort, Gerät und ähnliche Angaben; in anderen Dateien bleiben Angaben, die sie selbst enthalten, erhalten. Eigene Vorlagen, auch solche aus mehreren Boards, speichern wir ohne Autorennamen, Kommentare und Dateien, bis sie gelöscht werden; bei Vorlagen eines Teams sehen dessen Mitglieder, wer sie angelegt hat. Vorlagen lassen sich als Datei ausgeben; sie enthält keine Angaben zu Personen außer solchen, die jemand in einen Text oder ein Bild geschrieben hat. [Nur aufnehmen, wenn Vorlagenlinks eingeschaltet sind:] Über einen Vorlagenlink können andere Personen mit Konto eine eigene Kopie eines Boards anlegen, ohne Kommentare, Namen, private und verborgene Inhalte; Dateianhänge werden mitkopiert. Vor der Kopie sehen sie den Namen der Person, die den Link erstellt hat. Diese erfährt nicht, wer kopiert; im Sicherheitsprotokoll steht es. Die Links löschen wir 30 Tage nach ihrem Ende. [Ende des Zusatzes]

Beim anonymen Sammeln (z. B. in Retrospektiven) speichern wir zu den Beiträgen keinen Namen – auch nicht nach dem Aufdecken. Hängt an einem solchen Beitrag eine Datei, speichert der Server weiter, wer sie hochgeladen hat; die Dateiliste nennt es anderen nicht. Solange der Inkognito-Modus läuft, erfahren andere Teilnehmende in den Grenzen, die sein Dialog nennt, nicht, wer da ist und von wem neue Beiträge und Änderungen stammen; am Beitrag und im Aktivitätsverlauf steht kein Name. Gegenüber dem Betreiber ist er keine Anonymisierung: Wer den Modus gestartet hat, Stimmen, der Zeitpunkt deiner Besuche, bei Gästen die Zuordnung eigener Notizen, das Sicherheitsprotokoll, Server-Protokolle und technische Zugriffsdaten werden wie sonst gespeichert. Bei Abstimmungen speichert der Server, wer wofür gestimmt hat, bis das Ergebnis gelöscht oder durch eine neue Abstimmung ersetzt wird; anderen Personen zeigt er nur Summen. Bei Schnellumfragen (z. B. Stimmungsabfrage) kennt der Server deine Stimme nur, solange die Umfrage läuft, damit du sie ändern kannst; mit dem Auflösen werden die Einzelstimmen verworfen und nur das Gesamtergebnis gespeichert (Anzahl je Antwort, mittlere Bewertung oder Reihenfolge, bei Wortwolken die genannten Begriffe mit ihrer Häufigkeit, ohne Namen). Ebenso ist es bei Zustimmungsskalen: Bis zum Ergebnis speichert der Server deine Stimme mit deiner Kennung und zeigt anderen nur die Zahl der Stimmen; wer den Server betreibt, könnte sie bis dahin einsehen. Mit dem Ergebnis werden die Einzelstimmen gelöscht, danach bleibt nur die Verteilung.

Lädst du eigene Formen hoch, speichern wir die bereinigten Zeichnungen mit deinem Konto oder dem gewählten Team, bis du sie löschst oder das Team bzw. dein Konto gelöscht wird. Voreinstellungen von Werkzeugen, die du dir merkst, speichern wir mit deinem Konto; andere Personen sehen sie nicht.

Zum Schutz vor Datenverlust speichern wir frühere Stände eines Boards als Versionen (automatisch höchstens alle 30 Minuten während der Bearbeitung sowie auf Wunsch). Versionen enthalten die Inhalte des Boards zum jeweiligen Zeitpunkt und den Namen der Person, die sie angelegt hat. Ältere Versionen werden automatisch gelöscht (es bleiben höchstens 20 automatische, 30 gesicherte und 5 vor einer Wiederherstellung angelegte Versionen je Board); alle Versionen werden mit dem Board gelöscht. Nachrichten im Cursor-Chat sowie deine Abwesenheit (Wechsel in einen anderen Tab) werden nur in Echtzeit an die Teilnehmenden übertragen und nicht gespeichert.

Zu jedem Board führen wir einen Aktivitätsverlauf: Er zeigt allen mit Zugriff auf das Board, wer wann Elemente erstellt, geändert, gelöscht oder kommentiert hat (Anzeigename, Zeitpunkt, Art des Elements und ein kurzer Ausschnitt seines Textes). Außerdem speichern wir den Zeitpunkt deines letzten Besuchs, damit wir dir Änderungen seither zeigen können. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO. Einträge werden nach 90 Tagen gelöscht, spätestens mit dem Board. Gelöschte Elemente bewahren wir mit ihrem Inhalt und der Angabe, wer sie gelöscht hat, für begrenzte Zeit auf, damit Personen mit Bearbeitungsrecht sie wiederherstellen können (dieselbe Frist wie für gelöschte Boards im Papierkorb, höchstens 500 Elemente je Board); Kommentare kann nur wiederherstellen, wer sie gelöscht hat, oder der Besitzer. Danach werden sie endgültig gelöscht, spätestens mit dem Board.

Lädt dich jemand per E-Mail zu einem Board oder Team ein, ohne dass du ein Konto hast, speichern wir deine E-Mail-Adresse, die einladende Person, das Board bzw. Team und die Rolle höchstens 30 Tage lang und schicken dir einmalig eine Einladung. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse an der Zusammenarbeit). Die Einladung wird gelöscht, sobald sie eingelöst, zurückgezogen oder abgelaufen ist.

Öffnest du angemeldet ein Board, auf das du keinen (ausreichenden) Zugriff hast, kannst du den Besitzer um Zugriff bitten. Dann speichern wir die Anfrage (Board, deine Person, gewünschte Rolle, deine optionale Nachricht, Zeitpunkt) und benachrichtigen den Besitzer in der Glocke und – sofern nicht abgeschaltet – per E-Mail; er sieht dabei deinen Anzeigenamen und deine E-Mail-Adresse. Die Anfrage wird gelöscht, sobald sie angenommen, abgelehnt oder zurückgezogen ist, spätestens nach 30 Tagen; über die Entscheidung erhältst du eine Benachrichtigung. Überträgt der Besitzer ein Board an dich, wirst du ebenso benachrichtigt, und der Wechsel erscheint im Aktivitätsverlauf. Anfragen, Entscheidungen und Besitzwechsel sowie das Archivieren und Zurückholen von Boards halten wir zur Nachvollziehbarkeit im Sicherheitsprotokoll fest. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO. Hat der Besitzer die Verwaltung von Teilnehmenden an Bearbeitende abgegeben, sehen auch sie deinen Namen und deine Nachricht.

Zu jedem Board speichern wir, wann es zuletzt benutzt wurde, aber nicht von wem. [Nur aufnehmen, wenn das Aufräumen unbenutzter Boards in der Administration eingeschaltet ist:] Boards, die [Anzahl] Tage niemand benutzt hat, kommen ins Archiv [bzw. in den Papierkorb, wo sie nach Ablauf der Frist endgültig gelöscht werden]. Besitzer und Mitbesitzer benachrichtigen wir vorher in der Glocke und – sofern nicht abgeschaltet – per E-Mail und speichern bis zum Ende der Ankündigung oder bis alle vom Verschieben erfahren haben, wer sie bekommen hat. Ankündigungen und Verschiebungen halten wir im Sicherheitsprotokoll fest. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse an einem übersichtlichen Datenbestand).

Ist ein Board-Link mit einem Kennwort geschützt, speichern wir nach der richtigen Eingabe, dass und wann du dieses Board freigeschaltet hast. Der Eintrag wird gelöscht, sobald sich das Kennwort ändert, das Board gelöscht wird oder dein Konto bzw. Gastzugang endet. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO.

# Kommentare, Erwähnungen und Benachrichtigungen

Kommentare speichern wir mit deinem Anzeigenamen und dem Zeitpunkt. Angehängte Bilder speichern wir mit der hochladenden Person, prüfen sie auf Schadsoftware und löschen sie mit dem Board; nicht mehr verwendete Bilder entfernen wir frühestens nach sieben Tagen. Erwähnst du jemanden mit @Name, antwortet jemand in einem Kommentar-Thread, an dem du beteiligt bist, oder wird dir ein Kommentar als Aufgabe zugewiesen, legen wir eine Benachrichtigung an (Board, auslösende Person, Ausschnitt des Kommentars). Sie erscheint in der Glocke und – sofern du das nicht im Profil abgeschaltet hast – per E-Mail. Benachrichtigungen werden nach 90 Tagen gelöscht. Abonnierst du die Änderungen an einem Board, speichern wir diese Angabe sowie die Zeitpunkte der letzten Meldung und E-Mail dazu. Die Meldung nennt das Board und die Anzeigenamen der Personen, die es geändert haben, aber keine Inhalte; wie oft du dazu E-Mails bekommst, bestimmst du im Profil. Das Abo endet, wenn du es abschaltest oder deine Mitgliedschaft endet, spätestens mit dem Board oder deinem Konto. Folgst du einem Kommentar-Thread oder allen Kommentaren eines Boards oder schaltest das ab, speichern wir diese Auswahl mit deinem Konto; andere sehen sie nicht. Dasselbe gilt für Kommentare, die du anheftest oder als ungelesen merkst. Reaktionen auf Kommentare und die Kennzeichnung als Entscheidung speichern wir mit deinem Anzeigenamen; sie sind für alle mit Zugriff auf das Board sichtbar. Steht dein Name mit @ in einem Element, erwähnt jemand alle oder trägt dich jemand auf einer Karte oder in der Personenspalte einer Tabelle als zuständig ein, benachrichtigen wir dich ebenso (letzteres im Profil abschaltbar). Vor der Fälligkeit solcher Aufgaben erinnern wir dich, sofern du das nicht im Profil abgeschaltet hast. Damit das nur einmal geschieht, vermerken wir Element, bei Tabellen eine Prüfsumme der Zeile, und Datum; den Vermerk löschen wir spätestens 30 Tage nach der Fälligkeit. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO.

# Board-Chat und Handzeichen

[Nur aufnehmen, wenn der Board-Chat in der Administration eingeschaltet ist:] Nachrichten im Board-Chat speichern wir mit deinem Anzeigenamen, dem Zeitpunkt, erwähnten Personen, dem Bezug auf beantwortete Nachrichten und den Reaktionen anderer. Sie sind für alle Personen sichtbar, die das Board ansehen können. Außerdem speichern wir, bis zu welcher Nachricht du gelesen hast; das sehen andere nicht. Bei Erwähnungen und Antworten legen wir eine Benachrichtigung mit einem Ausschnitt der Nachricht an. Löschst du eine Nachricht, entfernen wir Text, Name, Reaktionen und Benachrichtigungen dazu; sichtbar bleibt nur, dass dort eine Nachricht stand. Alle Nachrichten werden mit dem Board endgültig gelöscht. Löschst du dein Konto, bleiben deine Nachrichten mit dem angegebenen Namen erhalten, deine Reaktionen und dein Lesestand werden gelöscht. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO.

Hebst du die Hand, sehen das alle, die gerade auf dem Board sind, zusammen mit deinem Anzeigenamen. Das Handzeichen wird nicht gespeichert und entfällt, wenn du es zurücknimmst oder das Board verlässt.

Verteilt jemand die Anwesenden für eine Gruppenarbeit auf Frames, speichern wir bis zu deren Ende, welchem Frame du zugeteilt bist. Das sehen du selbst und die Personen, die sie leiten.

[Nur aufnehmen, wenn Jira oder Azure DevOps angebunden sind:] # Anbindung an Ticketsysteme

Boards können mit [Jira/Azure DevOps] verbunden sein. Dann gleichen wir Titel, Beschreibung, Status, Termine, Priorität und Schlagwörter von Karten mit dem jeweiligen Ticket ab und zeigen die dort eingetragene zuständige Person an. Anbieter des Dienstes ist [Anbieter].

# Prüfungen

Legst du Inhalte zur Prüfung vor oder entscheidest darüber, speichern wir die beteiligten Personen, ihre Entscheidungen, Begründungen und den Zeitpunkt, bis die Prüfung entfernt oder das Board gelöscht wird. Wird dein Konto gelöscht, bleiben getroffene Entscheidungen mit deinem Namen stehen, damit das Ergebnis nachvollziehbar bleibt; offene Einträge entfallen.

[Nur aufnehmen, wenn Keycloak, SAML, LDAP, Kerberos oder SCIM in der Administration eingeschaltet sind:] # Anmeldung über den Anmeldedienst der Organisation

Melden Sie sich über den Anmeldedienst Ihrer Organisation an, erhalten wir von ihm eine dauerhafte Kennung, Ihren Namen, Ihre E-Mail-Adresse und gegebenenfalls Rollen oder Gruppen, die den Zugang und Administrationsrechte steuern. Wir verwenden diese Angaben nur für die Anmeldung und halten Ihr Konto damit aktuell. Kennwörter erreichen uns bei Keycloak, SAML und Kerberos nicht; bei LDAP werden sie nur zur Prüfung an das Verzeichnis weitergegeben und nicht gespeichert. Rechtsgrundlage ist [Art. 6 Abs. 1 lit. b oder f DSGVO, § 26 BDSG]. Verantwortlich für den Anmeldedienst ist [Organisation].

[Nur aufnehmen, wenn Webhooks in der Administration eingeschaltet sind:] # Chat-Anbindung (Webhooks)

Auf eigenen Wunsch kannst du Benachrichtigungen an einen Chat-Kanal schicken lassen; Team-Verwaltende können neue Team-Boards und Retro-Zusammenfassungen an den Kanal des Teams senden. Dabei übertragen wir die Benachrichtigung (z. B. Name der auslösenden Person, Board-Name, Ausschnitt des Kommentars bzw. die Zusammenfassung) an den von dir angegebenen Dienst (z. B. Microsoft Teams, Slack, Matrix). Für die Verarbeitung dort gilt die Datenschutzerklärung dieses Dienstes. Die Webhook-Adresse speichern wir, bis du den Webhook löschst. Rechtsgrundlage ist Art. 6 Abs. 1 lit. a bzw. b DSGVO.

[Nur aufnehmen, wenn die Linkvorschau in der Administration eingeschaltet ist:] # Vorschau von Webadressen

Fügst du auf einem Board eine Webadresse ein, ruft unser Server diese Seite auf und übernimmt Titel, Beschreibung, Seitenname und Vorschaubild auf das Board. Der Betreiber der Seite sieht dabei die IP-Adresse unseres Servers, nicht deine, und erhält keine Angaben zu dir oder zum Board. Enthält die Adresse selbst persönliche Angaben, werden diese mit übertragen. Die Karte bleibt gespeichert, bis sie oder das Board gelöscht wird. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO.

[Nur aufnehmen, wenn das Einfügen über Webadressen in der Administration eingeschaltet ist:] # Einfügen über Webadressen

Fügst du ein Bild oder Dokument über seine Webadresse ein, lädt unser Server es von dort und legt es auf dem Board ab. Der Betreiber der Adresse sieht dabei die IP-Adresse unseres Servers, nicht deine, und erhält keine Angaben zu dir oder zum Board. Enthält die Adresse selbst persönliche Angaben, werden diese mit übertragen. Die Adresse speichern wir nicht. Endet sie auf einen Dateinamen, der zum Inhalt passt (z. B. „bericht.pdf“), übernehmen wir diesen Namen; er ist auf dem Board zu sehen. Der Inhalt bleibt gespeichert, bis er oder das Board gelöscht wird. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO.

[Nur aufnehmen, wenn die Bildsuche in der Administration eingeschaltet ist:] # Bildsuche

Suchst du auf einem Board nach Bildern, fragt unser Server beim Anbieter Pixabay nach. Dieser erhält dein Suchwort, die Sprache und die IP-Adresse unseres Servers, nicht deine, und keine Angaben zu dir oder zum Board. Enthält das Suchwort selbst persönliche Angaben, werden diese mit übertragen. Suchwörter und Treffer halten wir rund 24 Stunden im Arbeitsspeicher vor, ohne Bezug zu deiner Person. Damit nur du deine Treffer abrufen kannst, merken wir uns ebenso lange die Nummern der gefundenen Bilder zu deinem Konto. Ein gewähltes Bild legen wir als Kopie auf dem Board ab. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO.

[Nur aufnehmen, wenn Dateien aus Nextcloud und WebDAV in der Administration eingeschaltet sind:] # Dateien aus Nextcloud und WebDAV

Auf eigenen Wunsch kannst du dein Konto bei [Name des Dienstes] verbinden, um Dateien daraus auf ein Board zu legen. Dafür speichern wir deinen Benutzernamen dort, die Kennung deines Kontos und ein Kennwort für Anwendungen verschlüsselt und verwenden sie nur, um in deinem Auftrag Ordner anzuzeigen und gewählte Dateien zu laden. Andere Personen sehen weder deine Verbindung noch deine Ordner. Namen von Ordnern und Dateien speichern wir nicht, solange du nichts einfügst. Eine eingefügte Datei liegt mit ihrem Namen als Kopie auf dem Board und ist für alle sichtbar, die es ansehen können. Der Betreiber des Dienstes sieht die Abrufe unseres Servers unter deinem Konto. Meldest du dich dort über deinen Browser an, erhält er außerdem deinen Anzeigenamen bei uns, damit du die Anmeldung zuordnen kannst. Im Sicherheitsprotokoll halten wir fest, wann du dein Konto verbunden und getrennt hast und wann der Dienst Zugangsdaten abgelehnt hat. Die Zugangsdaten löschen wir, wenn du die Verbindung trennst, dein Konto gesperrt oder gelöscht wird oder wir die Anbindung beenden. Hat unser Server das Kennwort für Anwendungen selbst erhalten, macht er es dann beim Dienst ungültig; antwortet der Dienst nicht, bleiben Benutzername und Kennwort dafür noch höchstens sieben Tage verschlüsselt und ohne Verweis auf dein Konto gespeichert. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO.

[Nur aufnehmen, wenn KI-Funktionen in der Administration eingeschaltet sind:] # KI-Funktionen

Auf eigenen Wunsch kannst du ausgewählte Inhalte eines Boards von einem KI-Dienst zusammenfassen, ordnen oder übersetzen lassen oder aus einer Beschreibung ein Diagramm erzeugen. Dafür übermittelt unser Server die Texte, die dir der Dialog vorher anzeigt, bzw. deine Beschreibung an [Name und Anschrift des Anbieters bzw. „einen von uns selbst betriebenen Dienst“]. Nicht übermittelt werden dein Name, deine IP-Adresse, Angaben zum Board, private und verborgene Inhalte, Dateien, Bilder und Kommentare. Namen und andere persönliche Angaben, die jemand in die ausgewählten Texte geschrieben hat, werden mit übermittelt. Der Anbieter verarbeitet die Texte [in unserem Auftrag nach Art. 28 DSGVO; Ort der Verarbeitung, Speicherdauer beim Anbieter, Verwendung zum Training ausgeschlossen; bei Übermittlung in Länder außerhalb der EU: Grundlage nennen]. Wir selbst speichern die Anfrage und das Ergebnis nicht, solange du es nicht auf dem Board einfügst; für unsere Grenzen zählen wir im Arbeitsspeicher, wie viele Anfragen und Zeichen auf dein Konto entfallen. Rechtsgrundlage ist [Art. 6 Abs. 1 lit. b oder f DSGVO]. Automatisierte Entscheidungen über Personen treffen wir damit nicht.

[Nur aufnehmen, wenn in der Administration Hosts für eingebettete Inhalte eingetragen sind:] # Eingebettete Inhalte anderer Anbieter

Auf Boards können Inhalte von [Anbieter, z. B. Videoplattform] eingebettet sein. Sie werden erst geladen, wenn du sie anklickst. Dann verbindet sich dein Browser direkt mit dem Anbieter; dieser erhält deine IP-Adresse und Angaben zu deinem Browser, kann Cookies setzen und die Daten auch außerhalb der EU verarbeiten. Die Adresse des Boards übermitteln wir nicht. Für die Verarbeitung dort gilt die Datenschutzerklärung des Anbieters: [Link]. Rechtsgrundlage ist deine Einwilligung durch das Anklicken (Art. 6 Abs. 1 lit. a DSGVO, § 25 Abs. 1 TDDDG).

[Nur aufnehmen, wenn das Einbetten von Boards in der Administration eingeschaltet ist:] # Boards auf anderen Seiten

Besitzer eines Boards können es oder einen Ausschnitt davon auf anderen Seiten zeigen: [Seiten nennen]. Wer eine solche Seite aufruft, verbindet sich dabei auch mit unserem Server; wir verarbeiten die IP-Adresse und Angaben zum Browser, um den Inhalt auszuliefern und Missbrauch zu begrenzen. Cookies setzen wir dabei nicht. Gezeigt werden die Inhalte des Boards ohne Kommentare, Autoren und Zuständige; Namen, die jemand in einen Text schreibt, sind jedoch zu sehen. Zu jeder Einbettung speichern wir, wer sie wann angelegt hat, ihre Bezeichnung, ihren Ablauf und auf eine Stunde genau die letzte Nutzung, nicht aber, wer sie ansieht. Diese Angaben löschen wir spätestens 30 Tage nach Ablauf oder Widerruf und mit dem Board. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO.

[Nur aufnehmen, wenn Displays in der Administration eingeschaltet sind:] # Boards auf Displays

Besitzer eines Boards können es befristet auf einem Display zeigen, das nicht angemeldet ist, etwa in einem Besprechungsraum. Das Gerät verbindet sich dafür mit unserem Server; wir verarbeiten seine IP-Adresse, um den Inhalt auszuliefern und Missbrauch zu begrenzen. Cookies setzen wir dabei nicht, das Gerät merkt sich nur bis zum Schließen des Tabs eine zufällige Kennung. Gezeigt werden die Inhalte des Boards ohne Kommentare, Autoren und Zuständige; Namen, die jemand in einen Text schreibt, sind jedoch zu sehen, und zwar für alle, die auf das Display blicken. Zu jeder Kopplung speichern wir, wer sie wann hergestellt hat, ihre Bezeichnung und ihren Ablauf. Diese Angaben löschen wir spätestens 7 Tage nach dem Ende und mit dem Board; im Sicherheitsprotokoll bleiben Beginn und Ende der Kopplung ein Jahr. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO.

[Nur aufnehmen, wenn Konferenzen in der Administration eingeschaltet sind:] # Video- und Audiokonferenzen

Zu einem Board kann ein Link zu einer Konferenz bei [Anbieter bzw. eigener Server] hinterlegt sein. Erst wenn du ihn anklickst, öffnet dein Browser die Konferenz in einem neuen Tab und verbindet sich direkt mit dem Anbieter; dieser erhält deine IP-Adresse und Angaben zu deinem Browser sowie alles, was du dort eingibst oder überträgst (Bild, Ton, Name). Wir übergeben weder deinen Namen noch Angaben zum Board und zeichnen nichts auf. Für die Verarbeitung dort gilt die Datenschutzerklärung des Anbieters: [Link]. [Bei externen Anbietern: Vertrag zur Auftragsverarbeitung und Übermittlung in Drittländer prüfen.] Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO.

[Nur aufnehmen, wenn die öffentliche API in der Administration eingeschaltet ist:] # Zugriffstokens und Programmierschnittstelle (API)

Auf eigenen Wunsch kannst du Zugriffstokens anlegen, mit denen Programme in deinem Namen und mit höchstens deinen Rechten auf Boards zugreifen. Dazu speichern wir die von dir gewählte Bezeichnung, einen nicht umkehrbaren Hashwert und die ersten Zeichen des Tokens, den Umfang (nur lesen oder lesen und schreiben) sowie die Zeitpunkte von Anlage, Ablauf und letzter Benutzung (auf einige Minuten genau). Die Administration sieht diese Angaben, nicht aber das Token selbst. Tokens werden mit dem Widerruf, bei einer Änderung deines Kennworts, mit deinem Konto und spätestens 30 Tage nach ihrem Ablauf gelöscht. Anlegen und Widerruf halten wir im Sicherheitsprotokoll fest. Kennzeichnet ein Programm Anfragen, damit bei Wiederholungen nichts doppelt entsteht, speichern wir dazu rund 24 Stunden lang Prüfsummen und die Kennung des angelegten Boards oder Elements. Über die API lassen sich auch Inhalte abrufen, die andere Personen auf einem gemeinsamen Board erstellt haben (z. B. Notizen, Kommentare und Anzeigenamen); für die weitere Verarbeitung in dem angebundenen Programm ist verantwortlich, wer es betreibt. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO, für das Sicherheitsprotokoll Art. 6 Abs. 1 lit. f DSGVO.

# Neuigkeiten und Aktivitätsfeed

Blendest du eine Ankündigung der Administration aus, speichern wir das mit deinem Konto, bis sich die Ankündigung ändert, sie gelöscht wird oder dein Konto gelöscht wird. Die Administration sieht nur, wie viele Personen sie ausgeblendet haben.

Statusmeldungen zu einem Board speichern wir mit deinem Konto und dem Zeitpunkt, bis du oder der Besitzer sie löscht, das Board gelöscht wird oder neuere sie verdrängen. Löschst du dein Konto, bleiben sie ohne deinen Namen stehen. Alle Konten mit Zugriff auf das Board können sie lesen, Gäste nicht; wer das Board abonniert hat, erhält sie als Benachrichtigung. Neben ihnen zeigt die Zeitleiste, wer wann Mitglied wurde, sowie Prüfungen und einzelne Ereignisse, die ohnehin gespeichert sind.

[Nur aufnehmen, wenn der Aktivitätsfeed eingeschaltet ist:] Die Startseite zeigt Personen, die zu denselben Boards gehören, neue Boards, Statusmeldungen und auf welchen Boards gerade gearbeitet wird, mit der Zahl der Anwesenden [falls eingeschaltet: und ihren Namen]. Wann und wie lange jemand arbeitet, zeigen und speichern wir dafür nicht. Im Profil kannst du dich davon ausnehmen. [Ende des Zusatzes]

Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse an der Zusammenarbeit).

# Teams und Ordner

Teams bestehen aus ihren Mitgliedern (Name, Rolle im Team). Mitglied wird man, wenn man eine Einladung annimmt oder den Beitritt über einen Einladungslink bestätigt. [Nur aufnehmen, wenn einem Team in der Administration E-Mail-Domains zugeordnet sind:] Hast du eine bestätigte E-Mail-Adresse einer Domain, die einem Team zugeordnet ist, nehmen wir dich bei der Anmeldung automatisch in dieses Team auf; du kannst jederzeit austreten. [Ende des Zusatzes] Scheidest du aus einem Team aus, vermerken wir das (Team, Person, Zeitpunkt, ob durch dich oder andere), damit du nicht ungewollt wieder aufgenommen wirst; der Vermerk entfällt mit einer neu angenommenen Einladung, mit dem Team oder mit deinem Konto. Zu Einladungslinks speichern wir, wer sie wann angelegt hat, ihren Ablauf und die Zahl der Beitritte; 30 Tage nach Ablauf oder Widerruf löschen wir diese Angaben. Beitritte stehen im Sicherheitsprotokoll. Bis zur Annahme einer Einladung speichern wir die offene Einladung (Team, eingeladene und einladende Person, Rolle, Zeitpunkt), und die eingeladene Person erhält eine Benachrichtigung. Mitglieder eines Teams sehen einander und erhalten Zugriff auf die Boards, die dem Team zugeordnet sind. Externe Mitglieder sehen andere Externe nicht in Listen und Vorschlägen; arbeiten sie gleichzeitig auf einem Board oder tragen dort etwas bei, sind Name und Beitrag für alle auf dem Board sichtbar; die Team-Verwaltung sieht zusätzlich die E-Mail-Adressen der Mitglieder und Eingeladenen. Arbeitsbereiche fassen Boards zusammen: Wir speichern, welche Personen und Teams dazugehören, mit Rolle und Zeitpunkt der Aufnahme, sowie wer den Arbeitsbereich angelegt und wer welches Board wann hineingelegt hat. Mitglieder eines Arbeitsbereichs sehen einander mit Name und Rolle und erhalten Zugriff auf alle enthaltenen Boards. Wem ein Board darin gehört, der erhält eine Benachrichtigung, wenn jemand dazukommt oder mehr Rechte erhält. Änderungen an Mitgliedern und Boards stehen im Sicherheitsprotokoll; die Mitgliedschaft löschen wir mit dem Entfernen, mit dem Arbeitsbereich oder mit deinem Konto. Ordner dienen nur der Ordnung; persönliche Ordner sind nur für dich sichtbar. Markierst du Boards als Favoriten, speichern wir das Board und den Zeitpunkt; auch das ist nur für dich sichtbar und wird gelöscht, wenn du die Markierung entfernst, das Board verlässt oder das Board bzw. dein Konto gelöscht wird. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO.

# Sprachnachrichten

[Nur aufnehmen, wenn Sprachnachrichten in Kommentaren erlaubt sind:] In Kommentaren kannst du eine Sprachnachricht aufnehmen. Das Mikrofon wird erst eingeschaltet, wenn du die Aufnahme startest, und danach wieder ausgeschaltet. Wir speichern die Aufnahme mit Dauer, Zeitpunkt und deinem Namen am Kommentar und prüfen sie auf Schadsoftware; alle mit Zugriff auf das Board können sie abspielen. In Text umgewandelt oder ausgewertet wird sie nicht. Löschst du den Kommentar, kann sie niemand mehr abrufen. Endgültig gelöscht wird sie, sobald sieben Tage lang weder ein Kommentar noch ein wiederherstellbarer Stand oder eine Version darauf verweist, spätestens mit dem Board. Rechtsgrundlage ist deine Einwilligung durch das Starten der Aufnahme (Art. 6 Abs. 1 lit. a DSGVO), die du durch Löschen des Kommentars jederzeit widerrufen kannst.

# Aufzeichnungen (Rundgänge)

[Nur aufnehmen, wenn Aufzeichnungen in der Administration erlaubt sind:] Wer einen Rundgang aufzeichnet, speichert die Bewegung der eigenen Ansicht, des Mauszeigers und des Laserpointers sowie – nur bei ausdrücklicher Wahl – eine Tonaufnahme über das Mikrofon. [Nur aufnehmen, wenn Kamerabilder in Aufzeichnungen erlaubt sind:] Ebenfalls nur bei ausdrücklicher Wahl für die einzelne Aufnahme speichern wir das Bild der Kamera; während der Aufnahme ist das deutlich zu sehen, danach wird die Kamera ausgeschaltet. Gesichter werden nicht erkannt oder ausgewertet, und wir halten nicht fest, wer eine Aufzeichnung ansieht. [Ende des Einschubs] Die Aufzeichnung ist für alle mit Zugriff auf das Board abspielbar und bleibt gespeichert, bis sie von der aufzeichnenden Person oder der Besitzerin bzw. dem Besitzer des Boards gelöscht wird, spätestens mit dem Board. Anfang und Ende lassen sich kürzen; der entfernte Teil ist danach nicht mehr abrufbar. Ton- und Bildaufnahmen werden vor dem Speichern auf Schadsoftware geprüft. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO, für Ton- und Bildaufnahmen deine Einwilligung durch das bewusste Einschalten von Mikrofon und Kamera (Art. 6 Abs. 1 lit. a DSGVO), die du durch Löschen der Aufzeichnung jederzeit widerrufen kannst.

# Gastzugang

[Nur aufnehmen, wenn der Gastzugang in der Administration eingeschaltet ist:] Über einen Gastlink können Personen ohne Benutzerkonto ein einzelnes Board ansehen, kommentieren oder, falls eingeschaltet, eigene Notizen beitragen. Dabei verarbeiten wir den angegebenen Namen, die Inhalte, die der Gast erstellt (z. B. Kommentare und, falls eingeschaltet, daran angehängte Bilder, Nachrichten im Board-Chat und Notizen), die Zuordnung eigener Notizen zum Gastzugang sowie die technisch notwendigen Sitzungsdaten (Cookie, IP-Adresse, Browser-Kennung, Zeitpunkt der letzten Aktivität). Der Gastzugang und seine Sitzung werden gelöscht, sobald der Link abläuft oder gesperrt wird; die Zuordnung entfällt damit. Erstellte Kommentare, Chat-Nachrichten und Notizen bleiben mit dem angegebenen Namen auf dem Board, bis sie gelöscht werden. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b bzw. f DSGVO (Durchführung der Zusammenarbeit, zu der eingeladen wurde).

# Anmeldesitzungen und Cookies

Nach der Anmeldung setzen wir ein technisch notwendiges Cookie, das deine Sitzung kennzeichnet. Während der Anmeldung kommen kurzlebige, ebenfalls technisch notwendige Cookies hinzu: eines, wenn ein zweiter Faktor abgefragt wird, und eines, wenn du dich über einen Anmeldedienst deiner Organisation anmeldest. Sie enthalten nur eine zufällige Kennung und laufen nach wenigen Minuten ab. Zu jeder Sitzung speichern wir die IP-Adresse, die Browser-Kennung und den Zeitpunkt der letzten Aktivität, damit du deine angemeldeten Geräte einsehen und abmelden kannst. Sitzungen enden nach 30 Tagen bzw. nach 14 Tagen ohne Aktivität. [Nur aufnehmen, wenn die Abmeldung nach Untätigkeit in der Administration eingeschaltet ist:] Zusätzlich meldet dein Browser unserem Server, wann du zuletzt etwas eingegeben hast (nur den Zeitpunkt, nicht den Inhalt), damit wir dich nach [Dauer] ohne Eingabe abmelden können. [Ende des Zusatzes] Rechtsgrundlage sind Art. 6 Abs. 1 lit. b und f DSGVO sowie § 25 Abs. 2 Nr. 2 TDDDG.

Im lokalen Speicher deines Browsers (localStorage) legen wir nur Ansichtseinstellungen wie Zoomstufe oder Werkzeugoptionen und eine Kopie deines gewählten Erscheinungsbilds (hell, dunkel oder automatisch) ab sowie, ob die Echtzeit-Verbindung in deinem Netz das Ersatzverfahren braucht (7 Tage), und eine Prüfsumme des Willkommenstextes, den du ausgeblendet hast. Diese Daten werden nicht an uns übertragen. Öffnest du einen Einladungslink für ein Team, merkt sich der Browser dessen Kennung im Speicher dieses Tabs (sessionStorage), damit sie die Anmeldung übersteht. Sie wird beim Prüfen und Beitreten an uns gesendet und mit dem Beitritt, spätestens mit dem Schließen des Tabs gelöscht. Dasselbe gilt für Vorlagenlinks bis zum Anlegen der Kopie. Muss ein Board neu laden, etwa weil sich deine Rolle geändert hat, merkt sich der Speicher dieses Tabs außerdem deine Kennung und Text, den du gerade eingegeben, aber noch nicht gespeichert hast (an Elementen, in Kommentaren, im Chat und in den Board-Notizen), damit du ihn danach kopieren kannst. Er wird dabei nicht an uns gesendet und beim nächsten Öffnen eines Boards, beim Abmelden, spätestens mit dem Schließen des Tabs gelöscht; im Inkognito-Modus wird er nicht gemerkt. [Nur aufnehmen, wenn die Warnung vor fremden Links eingeschaltet ist und Ausnahmen zulässt:] Seiten, für die du die Warnung vor fremden Links abgeschaltet hast, merkt sich nur dein Browser. [Ende des Zusatzes]

# Sicherheitsprotokoll

Zum Schutz vor Missbrauch protokollieren wir sicherheitsrelevante Ereignisse (z. B. Anmeldungen, fehlgeschlagene Anmeldeversuche, Änderungen von Kennwort, E-Mail-Adresse oder Zwei-Faktor-Anmeldung sowie Verwaltungsaktionen) mit Zeitpunkt, IP-Adresse und Browser-Kennung. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO; unser berechtigtes Interesse ist die Sicherheit des Dienstes. Die Einträge werden nach 12 Monaten gelöscht.

# Aufbewahrung für Verfahren und Prüfungen

[Nur aufnehmen, wenn ihr die Aufbewahrung in der Administration nutzt:] Sind wir verpflichtet oder berechtigt, Unterlagen für ein Verfahren oder eine Prüfung zu erhalten, können wir einzelne Boards oder die Boards einzelner Personen unter Aufbewahrung stellen. Solange sie gilt, bleiben dort der Stand zu Beginn und auch gelöschte Inhalte (z. B. Elemente, Kommentare, Chatnachrichten, Notizen, Dateien, Aufzeichnungen, Versionen) gespeichert, und die sonst genannten Löschfristen gelten nicht. Berechtigte Personen der Administration können den Inhalt eines solchen Boards ausgeben, auch private Beiträge, verborgene Bereiche und Sprechernotizen. Beiträge aus anonymem Sammeln und aus dem Inkognito-Modus enthalten dabei keinen Namen. Jede Aufbewahrung und jede Ausgabe wird protokolliert. Nach dem Ende der Aufbewahrung löschen wir zurückgehaltene Inhalte nach 7 Tagen, früher, wenn das Board vorher endgültig gelöscht wird. Rechtsgrundlage ist Art. 6 Abs. 1 lit. c DSGVO, soweit wir gesetzlich verpflichtet sind, sonst Art. 6 Abs. 1 lit. f DSGVO; unser berechtigtes Interesse ist die Klärung und Durchsetzung von Ansprüchen. Über eine Aufbewahrung informieren wir die Betroffenen [Zeitpunkt und Weg angeben, ggf. Mitbestimmung beachten].

# E-Mails

Wir senden E-Mails zur Bestätigung deiner E-Mail-Adresse, zum Zurücksetzen des Kennworts, zu Einladungen und Freigaben von Boards, bei Erwähnungen, Antworten, zugewiesenen Aufgaben und deren Fälligkeit sowie Änderungen an abonnierten Boards (abschaltbar im Profil) sowie bei sicherheitsrelevanten Änderungen an deinem Konto. Der Versand erfolgt über [Mailserver bzw. E-Mail-Anbieter, ggf. mit Auftragsverarbeitungsvertrag].

# Prüfung auf kompromittierte Kennwörter

[Nur aufnehmen, wenn in der Administration unter „Sicherheit“ aktiviert:] Beim Festlegen eines Kennworts prüfen wir, ob es in bekannten Datenlecks vorkommt. Dazu werden die ersten fünf Zeichen eines SHA-1-Hashwerts des Kennworts an den Dienst „Pwned Passwords“ von Have I Been Pwned übermittelt. Das Kennwort selbst, dein Name oder deine E-Mail-Adresse werden nicht übertragen. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO.

# Empfänger

Eine Weitergabe deiner Daten an Dritte findet nicht statt, soweit sie nicht für den Betrieb erforderlich ist (Hosting, E-Mail-Versand) oder wir gesetzlich dazu verpflichtet sind.

# Deine Rechte

Du hast das Recht auf Auskunft (Art. 15 DSGVO), Berichtigung (Art. 16 DSGVO), Löschung (Art. 17 DSGVO), Einschränkung der Verarbeitung (Art. 18 DSGVO) und Datenübertragbarkeit (Art. 20 DSGVO). Verarbeitungen auf Grundlage von Art. 6 Abs. 1 lit. f DSGVO kannst du aus Gründen, die sich aus deiner besonderen Situation ergeben, widersprechen (Art. 21 DSGVO). Wende dich dazu an die oben genannte Kontaktadresse.

Außerdem hast du das Recht, dich bei einer Datenschutz-Aufsichtsbehörde zu beschweren, insbesondere bei der Behörde [deines Bundeslandes bzw. am Sitz des Verantwortlichen].`;
