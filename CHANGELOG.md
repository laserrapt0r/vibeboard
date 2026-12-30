# Änderungsprotokoll

Alle nennenswerten Änderungen an vibeboard. Das Format folgt [Keep a Changelog](https://keepachangelog.com/de/1.1.0/),
die Versionsnummern folgen [Semantic Versioning](https://semver.org/lang/de/) (siehe
[REQ-OPS-001](docs/anforderungen/14-betrieb-versionierung.md)).

## [4.71.7] – 2026-12-30

### Behoben
- **Tabellen:** Löschten zwei Personen gleichzeitig dieselbe Zeile oder Spalte und nahmen es beide zurück, stand sie doppelt da. Jetzt kommt sie einmal zurück, mit dem zuletzt gültigen Inhalt. Haben beide inzwischen Verschiedenes hineingeschrieben, bleiben beide Zeilen, damit nichts verloren geht.
- **Tabellen:** Startete der Server neu, während jemand eine Tabelle löschte und zurückholte oder Umbauten zurücknahm, landete ein Eintrag in seltenen Fällen in der falschen Zeile, oder eine neuere Änderung verschwand.

## [4.71.6] – 2026-12-30

### Behoben
- **Speichern:** Ließen sich nur die Namen aus dem Verlauf anonymer Beiträge nicht entfernen, blieben auch die Beiträge selbst ungespeichert. Jetzt sind sie gespeichert, und der Server holt das Entfernen nach, auch nach einem Neustart. Bis dahin zeigen Verlauf und Benachrichtigungen „Anonym“.
- **Tabellen:** Löschte jemand die Tabelle, während eine eben beendete Eingabe noch unterwegs war, ging der Text verloren. Jetzt wird längerer Text zum Kopieren angeboten, ebenso bei Notizen, Formen und Karten.
- **Privater Modus:** Wer eine eigene Tabelle aufdeckte und sofort weitertippte, bekam die Eingabe erst nach einigen Sekunden bestätigt.
- **Dateien an Karten:** War ein Bereich zwischendurch verborgen, holt Rückgängig einen vorher entfernten Anhang wieder zurück.
- **Zuständige:** Wurde jemand in einer neuen, eben benannten Zeile wieder ausgetragen, kam manchmal ein Hinweis zu einer alten Aufgabe.
- **Bedienung:** Nach dem Schließen eines Fensters, das aus dem Kontextmenü kam, wirken die Tasten wieder auf dem Board.
- **Unbenutzte Boards:** Holt jemand ein aufgeräumtes Board zurück, nennt die Benachrichtigung es nicht mehr. Die E-Mail an Mitbesitzer nennt den Besitzer und die Frist bis zum endgültigen Löschen. Endet der Server vor dem Versand, folgt die E-Mail beim nächsten Lauf.
- **Übersicht:** „Zurück“ im Browser führt von der Liste unbenutzter Boards, vom Archiv und vom Papierkorb wieder zur Ansicht davor.

### Sicherheit
- **Anonyme Beiträge:** Wer den Verlauf oder die Benachrichtigungen genau in dem Augenblick abrief, in dem jemand eine Version wiederherstellte, konnte einmal noch Namen anonym gewordener Beiträge sehen.

## [4.71.5] – 2026-12-30

### Sicherheit
- **Anonyme Beiträge:** Wer eine leere Notiz mit Namen anlegte und sie erst im anonymen privaten Modus beschrieb, stand mit dem Anlegen weiter im Aktivitätsverlauf. Beschrieb sie jemand anderes, deutete der Eintrag auf die falsche Person. Jetzt steht dort „Anonym“, sobald ein Beitrag anonym wird, bei allen seinen bisherigen Einträgen und in gespeicherten Benachrichtigungen dazu. Die Namen fehlen dann dauerhaft und lassen sich nicht wiederherstellen. Beiträge, die schon vor diesem Update anonym waren, behalten ihre bisherigen Einträge, bis der Verlauf sie nach 90 Tagen löscht.

## [4.71.4] – 2026-12-30

### Behoben
- **Privater Modus:** Wer direkt nach dem Aufdecken in eine leere Notiz tippte, schrieb manchmal weiter verdeckt, obwohl der Modus schon beendet war. Jetzt sehen es gleich alle.
- **Privater Modus:** Entstand ein Beitrag direkt vor dem Aufdecken, blieb er im eigenen Browser manchmal als privat gekennzeichnet, bis die Seite neu geladen wurde.

### Sicherheit
- **Privater Modus:** Kamen der Start und ein Beitrag zusammen beim Server an, war der Beitrag für alle sichtbar, im anonymen Modus auch mit Namen. Das betraf das Tippen in eine leere Notiz direkt nach dem Start oder nach einer Unterbrechung der Verbindung. Jetzt gilt für jeden Beitrag der Modus in dem Augenblick, in dem er entstand, auch beim Wechsel zwischen „mit Namen“ und „anonym“.

## [4.71.3] – 2026-12-30

### Sicherheit
- **Verborgene und private Inhalte:** Wurde ein verborgener oder privater Inhalt geändert, der Text danach ersetzt und dann aufgedeckt, und kam das alles zusammen beim Server an, etwa nach einer Unterbrechung der Verbindung, erhielten andere auch den ersetzten Text. Jetzt erhalten sie nur, was am Ende zu sehen ist. Das gilt auch, wenn etwas Sichtbares zwischendurch verborgen war, und für den Titel einer Schätzrunde oder eines Themas der Besprechung.

## [4.71.2] – 2026-12-30

### Behoben
- **Gleichzeitiges Arbeiten:** Kamen Tippen und Löschen desselben Elements zusammen beim Server an, etwa nach einer Unterbrechung der Verbindung, konnte es bei anderen wieder auftauchen, bis sie das Board neu luden. Jetzt verschwindet es bei allen.

### Sicherheit
- **Schätzrunde und Besprechung:** Kam das Anlegen, Verschieben oder Verbergen einer Karte zusammen mit dem Start beim Server an, etwa nach einer Unterbrechung der Verbindung, erfuhren alle den Titel der verborgenen Karte, auch beim Weitergehen zur nächsten. Jetzt bleibt er leer, und verborgene Themen kommen nicht in die Besprechung. Dasselbe gilt für Themen, die zusammen mit dem Start gelöscht werden.
- **Dateien an anonymen Beiträgen:** Der Name bleibt für andere jetzt auch dann dauerhaft verborgen, wenn der Beitrag nie zu sehen war: weil er vor dem Aufdecken gelöscht oder die Datei wieder entfernt wurde, oder weil sie im anonymen privaten Modus nur hochgeladen wurde, auch wenn er während der Übertragung endete. Bisher nannte die Dateiliste ihn, sobald jemand die Datei an etwas anderes hängte.
- **Gelöschte Inhalte:** Kam das Anlegen oder Ändern eines verborgenen Inhalts oder das Aufdecken eines privaten zusammen mit dem Löschen beim Server an, erhielten andere ihn noch vollständig. Jetzt erfahren sie nur vom Löschen.

## [4.71.1] – 2026-12-30

### Geändert
- **Datenschutz-Vorlage:** Sie nennt jetzt, dass der Server bei Dateien an anonymen Beiträgen speichert, wer sie hochgeladen hat.

### Behoben
- **Touch:** Ein Kontextmenü, das nach langem Drücken unter dem Finger erschien, löste beim Loslassen den Eintrag darunter aus. Jetzt bleibt es offen, und erst der nächste Tipp wählt aus.

### Sicherheit
- **Dateien an anonymen Beiträgen:** Wurde ein anonymer Beitrag mit Datei kopiert und das Original gelöscht, nannte die Dateiliste, wer die Datei hochgeladen hatte. Jetzt bleibt der Name für andere dauerhaft verborgen, sobald die Datei an einem anonymen Beitrag zu sehen war. Auf bestehenden Boards mit gelöschten anonymen Beiträgen fehlt er nach dem Update bei allen vorhandenen Dateien, denn welche davon betroffen sind, ist nicht mehr bekannt.
- **Verborgene Bereiche:** Kam das Verbergen zusammen mit dem Löschen von Inhalten beim Server an, etwa nach einer Unterbrechung der Verbindung, konnten auch Bearbeitende das Gelöschte zurückholen. Jetzt kann das nur, wer moderiert. Dasselbe gilt für Inhalte, die zusammen mit dem Aufdecken gelöscht werden: Was andere nie gesehen haben, bleibt für sie verborgen.

## [4.71.0] – 2026-12-30

### Hinzugefügt
- **Dateien an Karten:** Dokumente, Bilder, Ton und Video lassen sich direkt an Karten hängen, im Kartendialog oder durch Ablegen auf der Karte, höchstens 20 je Karte. Eine Büroklammer zeigt die Anzahl, ein Klick darauf die Liste zum Ansehen und Herunterladen, auch für Betrachter und Gäste. Hängen mehrere Personen gleichzeitig etwas an, bleibt alles erhalten.
- **Öffentliche Schnittstelle:** Karten nennen unter `attachments` Name, Typ und Größe ihrer Dateien, nur zum Lesen.

### Geändert
- **Dateien eines Boards:** Die Liste nennt auch Karten als Fundstelle. Wird eine Datei dort gelöscht, bleibt die Karte ohne den Anhang stehen. Von wem eine Datei stammt, die nirgends mehr auf dem Board liegt, sieht nur noch, wer sie hochgeladen hat: Der Beitrag dazu kann anonym gewesen sein.

### Sicherheit
- **Bilder an Karten:** Der Server entfernt Aufnahmeort, Gerät und andere Begleitdaten und prüft die gespeicherte Fassung auf Schadsoftware. SVG ist nicht erlaubt.
- **Profilbilder und Vorlagenpakete:** Bilddateien aus Millionen winziger Abschnitte lehnt der Server ab, statt damit seinen Arbeitsspeicher zu füllen. Aus animierten WebP-Bildern entfernt er Begleitdaten auch innerhalb der Einzelbilder.

### Hinweis zum Zurückwechseln
- Ältere Versionen kennen Anhänge an Karten nicht. Läuft nach dem Update wieder eine ältere Version, entfernt sie diese Dateien nach sieben Tagen. Spiele in diesem Fall die Sicherung von vor dem Update ein oder kehre vorher zu 4.71.0 zurück.

## [4.70.0] – 2026-12-30

### Hinzugefügt
- **Tabellenzeilen ordnen:** Das Spaltenmenü ordnet die Zeilen auf- oder absteigend, „Zeilen ordnen …“ nach bis zu drei Spalten. Zahlen und Auswahlwerte ordnen sich nach ihrem Wert, Daten in Spalten vom Typ „Datum“. Kopf- und Ergebniszeilen bleiben stehen. Wer gleichzeitig tippt, schreibt weiter in seiner Zeile, und Rückgängig lässt stehen, was andere inzwischen eingetragen haben.
- **Tabellenansicht:** Jede Person kann eine Tabelle für sich filtern, gruppieren und ordnen, ohne dass sich auf dem Board etwas ändert. Das geht auch mit der Rolle „Ansehen“ und als Gast, dort per Doppelklick auf die Tabelle oder im Kontextmenü.

### Behoben
- **Tabellen:** Lehnte der Server das Einfügen oder Löschen von Zeilen und Spalten ab oder übernahm er nur einen Teil einer Übertragung, konnten Eingaben in seltenen Fällen in einer falschen Zeile landen. Dasselbe galt, wenn jemand eine Tabelle löschte, die eine andere Person gerade zurückholte.
- **Tabellen:** Rückgängig verwirft keinen Zelltext mehr, der kurz vor dem Zurücknehmen einer Zeile oder Spalte getippt wurde und noch nicht gespeichert war. Nach einer Unterbrechung der Verbindung steht eben Getipptes auch neben eigenen, noch offenen Zeilen und Spalten in der richtigen Zeile.

## [4.69.0] – 2026-12-30

### Hinzugefügt
- **Unbenutzte Boards aufräumen:** Auf Wunsch kommen Boards, die lange niemand geöffnet oder geändert hat, ins Archiv oder in den Papierkorb. Standardmäßig aus. Die Regel gilt für alle Boards, für einzelne Teams oder für einzelne Vertraulichkeitsstufen. Eine Vorschau zeigt vorher, welche Boards betroffen wären.
- **Ankündigung vor dem Aufräumen:** Besitzer und Mitbesitzer erfahren mindestens sieben Tage vorher in der Glocke und per E-Mail davon. In der Übersicht stehen die Boards unter „Unbenutzte Boards“ und lassen sich dort einzeln oder alle zusammen behalten. In den Papierkorb kommt ein Board nur, wenn sein Besitzer die Ankündigung nachweislich bekommen hat, sonst ins Archiv.

### Geändert
- **Letzte Nutzung:** vibeboard speichert je Board, wann es zuletzt benutzt wurde, nicht von wem. Für bestehende Boards beginnt die Zählung mit diesem Update.

## [4.68.0] – 2026-12-29

### Hinzugefügt
- **Hinweis bei Zuständigkeit:** Wer auf einer Karte oder in der Personenspalte einer Tabelle als zuständig eingetragen wird, erfährt es in der Glocke und per E-Mail, gesammelt je Board. Abschaltbar im Profil und je Spalte.
- **Erinnerung vor Fälligkeit:** Einmal am Tag erinnert vibeboard an bald fällige Karten, zugewiesene Kommentare und Tabellenzeilen, mit höchstens einer E-Mail. Im Profil steht, wie lange vorher: am selben Tag, einen, drei oder sieben Tage vorher oder nie. Vorgabe ist ein Tag. In Tabellen wird die Erinnerung an der Datumsspalte eingeschaltet.
- **Befehlspalette:** Strg+K findet auch andere Boards, nach Namen und nach Inhalt.
- **Privater Modus:** Eigene Beiträge lassen sich einzeln für alle aufdecken, während der Modus weiterläuft.

### Behoben
- **Tabellen:** Fügt jemand Zeilen oder Spalten ein oder löscht sie, während andere tippen, geht keine Eingabe mehr verloren und keine landet in einer falschen Zelle. Das gilt auch nach einer kurzen Unterbrechung der Verbindung.
- **Rückgängig in Tabellen:** Wer eingefügte oder gelöschte Zeilen und Spalten zurücknimmt, überschreibt nicht mehr, was andere im selben Augenblick an der Tabelle ändern.

## [4.67.0] – 2026-12-29

### Hinzugefügt
- **Öffentliche Schnittstelle:** Programme können beim Ändern eines Textes mit `basedOn` angeben, von welchem Text sie ausgingen. Was andere inzwischen geschrieben haben, bleibt dann erhalten.

### Behoben
- **Rückgängig und Wiederholen:** Beides überschreibt nicht mehr, was andere im selben Augenblick in denselben Text schreiben oder darin fett setzen. Dasselbe gilt beim Speichern im Kartendialog.
- **Formatierte Wörter:** Ändert ein Programm einen Text an mehreren Stellen, behalten die Wörter dazwischen ihre Formatierung.
- **In Frame umwandeln:** Ein langer Name, den jemand dem Frame gegeben hat, wird nicht mehr ohne eigene Eingabe gekürzt, und eine Eingabe steht nicht mehr doppelt darin.

## [4.66.0] – 2026-12-29

### Hinzugefügt
- **Ankündigungen:** Die Administration zeigt allen oder einzelnen Teams kurze Hinweise auf der Übersicht und auf offenen Boards, zum Beispiel vor einem Wartungsfenster, mit Beginn, Ende und Wichtigkeit. Jede Person kann sie ausblenden.
- **Zwei-Faktor-Pflicht für alle Konten:** Auf Wunsch müssen alle, die sich mit einem Kennwort anmelden, den zweiten Faktor einrichten, bevor sie weiterarbeiten. Standardmäßig aus. Anmeldungen über Keycloak, SAML, Kerberos oder LDAP und Gäste sind nicht betroffen.
- **Papierkorb in der Administration:** Gelöschte Boards lassen sich dort mit verbleibender Frist anzeigen, wiederherstellen und endgültig löschen.
- **Sicherheitsprotokoll:** Mehrere Ereignisse und ein Zeitraum lassen sich auswählen und die Auswahl als CSV-Datei herunterladen.

### Geändert
- **Sicherheitsprotokoll:** Stellt die Administration ein fremdes Board wieder her oder löscht es endgültig, nennt der Eintrag jetzt auch die besitzende Person.

### Behoben
- **In Frame umwandeln:** Eine verspätete Eingabe überschreibt nicht mehr den Namen, den jemand dem neuen Frame inzwischen gegeben hat.

## [4.65.0] – 2026-12-29

### Hinzugefügt
- **In Karte umwandeln:** Notizen, Formen und Texte werden zu Karten und Karten wieder zu Notizen, Formen oder Texten. Die erste Zeile wird der Titel, der Rest die Beschreibung. Was dabei verloren ginge, nennt eine Rückfrage.
- **Frame um die Auswahl:** Das Menü der Auswahl legt einen Frame um alles Ausgewählte. Den Namen tippt man gleich ein.
- **Auswahl eingrenzen:** Eine gemischte Auswahl lässt sich auf eine Elementart beschränken, zum Beispiel nur die Notizen.

### Geändert
- **Übersetzung durch den Browser:** Boardfläche, Notizen zum Board und Dokumente im Editor sind davon ausgenommen. Bisher konnte übersetzter Text beim Bearbeiten in den Inhalt geraten.
- **Karten in sehr hellen Farben:** Status und Kürzel der Zuständigen erscheinen dunkel und sind damit lesbar.

## [4.64.0] – 2026-12-28

### Hinzugefügt
- **Formenpakete der Administration:** Der Import liest jetzt auch Visio-Schablonen im älteren Format `.vss` (Visio 2000 bis 2010), einzeln oder aus einem ZIP-Archiv. Der Umweg über Visio und `.vssx` entfällt.
- **Eingebettete Vektorbilder:** Viele Hersteller legen ihre Geräte in Schablonen als Metadatei (EMF, EMF+) ab. Der Import zeichnet sie jetzt als Vektorgrafik nach, in `.vss` und `.vssx`. Pixelbilder entfallen weiterhin, das Symbol ist dann gekennzeichnet.

### Geändert
- **Visio-Schablonen:** Die Verlaufsmuster älterer Schablonen erscheinen als Verlauf statt als Mischfarbe.
- **Visio-Schablonen:** Sehr große Zeichnungen aus Metadateien werden vereinfacht, bis sie in die Größengrenze passen. Fehlen dadurch feine Einzelheiten, steht es am Symbol.
- **Herstellerseiten:** Die Hinweise nennen, was sich jetzt übernehmen lässt, und bei NetApp die Einschränkungen der beiliegenden Lizenz.
- **Import von Formenpaketen:** Symbole, bei denen wegen Umfang oder Beschädigung Teile fehlen, sind nicht mehr vorausgewählt.

### Behoben
- **Visio-Schablonen:** Scheiterte das Zeichnen einer einzelnen Schablone unerwartet, brach der Import der ganzen Datei ab.

## [4.63.0] – 2026-12-28

### Hinzugefügt
- **Herstellerseiten:** Die Liste in der Administration nennt 15 weitere Quellen: Check Point, Extreme Networks, F5, Hitachi Vantara, Microsoft Dynamics 365, Entra, Fabric und Power Platform, Palo Alto Networks, Panduit, SAP BTP, TP-Link, Veeam, VMware und WatchGuard. Ein Hinweis sagt jeweils, in welcher Form die Symbole vorliegen und ob sie sich derzeit übernehmen lassen.

### Geändert
- **Herstellerseiten:** Die Liste ist alphabetisch sortiert, die Sammlung VisioCafe steht am Ende.

## [4.62.0] – 2026-12-27

### Hinzugefügt
- **Formenpakete der Administration:** Der Import liest jetzt auch Visio-Schablonen (`.vssx`), einzeln oder aus einem ZIP-Archiv, und wandelt sie in Vektorsymbole um. Enthält eine Schablone nur ein eingebettetes Bild, ist sie als nicht übernehmbar gekennzeichnet.
- **Vorschau beim Import:** Vor dem Speichern sind alle Symbole zu sehen, durchsuchbar und einzeln, je Gruppe oder gefiltert auswählbar. Name, Gruppe und Stichwörter lassen sich ändern, und das Ziel ist ein neues oder ein vorhandenes Paket.
- **Keine Dopplungen:** Gleiche Zeichnungen erkennt der Import und wählt sie ab. Gibt es einen Namen schon mit anderem Bild, lässt sich das Symbol überspringen, ersetzen oder zusätzlich aufnehmen. Ersetzte Symbole erscheinen auch auf bestehenden Boards neu.
- **Herstellerseiten:** Die Administration verlinkt Seiten, auf denen Hersteller Symbole und Schablonen anbieten, mit Hinweisen zu Format und Bedingungen.

### Behoben
- **Formenpakete und eigene Formen:** Eine SVG-Datei, deren Text ungültige Zeichen enthielt oder mitten in einem Emoji gekürzt wurde, ließ den ganzen Import scheitern.
- **Formenpakete:** Ging beim Import nur die Antwort des Servers verloren, lagen Symbole nach dem zweiten Versuch doppelt im Paket.
- **Formenpakete und eigene Formen:** SVG-Dateien, die sich nur in einer Zahl am Ende unterscheiden, etwa „Switch 2960“ und „Switch 3750“, fielen zu einem Symbol zusammen. Als Größe zählen jetzt nur noch übliche Maße wie 32 oder 64.

### Sicherheit
- Visio-Schablonen gehen im Original durch den Virenscan, bevor der Browser sie umwandelt. Danach prüft und bereinigt der Server jede Zeichnung wie eine SVG-Datei.

## [4.61.0] – 2026-12-27

### Hinzugefügt
- **Symbolpaket Cisco:** 289 Netzwerksymbole aus den Cisco Network Topology Icons in zehn Untergruppen, etwa Router, Switches, Firewalls, Access Points, Telefonie und Server. Die Symbole dürfen nur unverändert und in Netzwerkplänen verwendet werden. Am Paket führt ein Link zu den Nutzungsbedingungen von Cisco.

### Behoben
- **Formensuche:** Begriffe mit Bindestrich wie „WLAN-Controller“ finden jetzt Treffer. Auch der Name des Pakets darf dabeistehen, etwa „Cisco Router“.

## [4.60.0] – 2026-12-27

### Hinzugefügt
- **Symbolpaket Affinity:** 555 Netzwerksymbole wie Router, Switch, Firewall, Load Balancer und WLAN-Controller, ohne Rahmen sowie rund und eckig in Blau, Grau, Grün und Rot. Die Symbole von ecceman sind gemeinfrei.
- **Symbolpaket Red Hat:** 550 IT-Symbole in 15 Untergruppen, von Software und künstlicher Intelligenz über Hardware bis zu Personen und Gebäuden. Die Farbe ist frei wählbar, die Suche findet sie auf Deutsch und Englisch. Quelle sind die Red Hat Icons (CC BY 4.0).

### Behoben
- **Eigene Formen und Formenpakete:** Sehr lange Pfade in SVG-Dateien (über 20.000 Zeichen) fehlten nach dem Import ohne Hinweis. Sie bleiben jetzt erhalten. Auch stark verkleinernde Skalierungen werden nicht mehr zu grob gerundet. Ist eine Zeichnung zu groß, wird die Datei mit Grund abgelehnt. Bereits importierte Symbole mit fehlenden Teilen bitte neu importieren.

## [4.59.0] – 2026-12-27

### Hinzugefügt
- **Formen-Menü:** Oben steht ein Suchfeld, in dem der Cursor schon wartet: Knopf oder Taste S drücken und lostippen. Es findet Formen, Symbole und Kategorien. Beim nächsten Öffnen ist der letzte Suchbegriff samt Treffern wieder da, bis das Board neu geladen wird.

### Behoben
- **Maßnahmen der letzten Retro:** Wer eine Übernahme sofort rückgängig macht, kann die Maßnahme gleich wieder übernehmen. Bisher blieb sie in der Liste als „übernommen“ stehen.

## [4.58.0] – 2026-12-27

### Hinzugefügt
- **Kubernetes-Symbole:** Cluster Autoscaler und Vertical Pod Autoscaler ergänzen den Satz. Er entspricht jetzt vollständig dem offiziellen Kubernetes Icons Set.

### Geändert
- **Kubernetes-Symbole:** Alle Symbole tragen ihr Kürzel im Bild, etwa „pod“, „svc“ oder „deploy“. Bisher hatten es nur die sechs Bausteine der Steuerungsebene. Das gilt auch für Symbole auf vorhandenen Boards.

## [4.57.0] – 2026-12-27

### Hinzugefügt
- **Alle Formen:** Die Suche findet auch Kategorien wie „Wetter“ oder „Elektrotechnik“. Ein Klick darauf klappt die Kategorie auf und springt direkt zu ihr.

## [4.56.12] – 2026-12-27

Ergebnis einer Prüfung, was die Korrekturen seit 4.56.6 an anderer Stelle verändert haben.

### Behoben
- **Board-Notizen:** Strg+X, Strg+C und Strg+V gelten dem Text auch dann, wenn ein Knopf der Leiste den Fokus hat. Seit 4.56.10 löschte Strg+X stattdessen das gewählte Element auf dem Board.
- **Administration:** Endet die Sitzung, bevor gespeichert wurde, bleibt die Eingabe auch beim Klick auf „Speichern“ erhalten. Schon Gespeichertes meldet sie nicht mehr als ungespeichert.
- **Automatisch anordnen:** „Als Mindmap“ ergibt auch dann eine Mindmap, wenn in der umschließenden Fläche ein Titel oder etwas anderes Loses liegt. Aufgeklebte Punkte stören nicht mehr, und eine Fläche mit unverbundenem Inhalt lässt sich wieder anordnen.
- **Klebepunkte:** Mehrere mit Enter gesetzte Punkte fallen beim Verschieben des Elements nicht mehr aufeinander.
- **Retro:** Eine neue Retro beginnt die Besprechung von vorn, auch wenn die einer früheren noch offen war.
- **Präsentation:** Zieht jemand am gezeigten Frame, bleiben die Knöpfe der Leiste bedienbar.

## [4.56.11] – 2026-12-27

Ergebnis einer Prüfung, wie Kopieren, Rückgängig, Export, Vorlagen und gemeinsames Arbeiten zusammenspielen.

### Behoben
- **Rückgängig in Tabellen:** Haben andere inzwischen Zeilen oder Spalten eingefügt oder gelöscht, trifft Rückgängig weiter die eigenen Zellen. Bisher änderte es fremde.
- **Rückgängig nach dem Löschen:** Hat jemand das Element schon zurückgeholt und weitergeschrieben, bleibt dessen Text erhalten.
- **Rückgängig neben anderen:** Inzwischen Gesperrtes bleibt stehen, fremde Zellfarben, Schlagwörter und Texte in getrennten Zellen gehen nicht verloren, und aufgeklebte Punkte bleiben nicht allein zurück.
- **Abstimmungen:** Wird ein gelöschtes Element zurückgeholt, sind seine Stimmen wieder da.
- **Dokumente ausschneiden:** Beim Einfügen auf einem anderen Board kommt der Text mit. Bisher fehlte das Dokument dort und war auf dem ersten Board schon gelöscht.
- **Verbundene Zellen kopieren:** Einfügen leert die Zellen daneben nicht mehr.
- **Aufgeklebte Punkte** kommen beim Kopieren, Ausschneiden und Duplizieren mit und haften auch in Kopien aus Vorlagen.
- **Einfügen:** Eine Karte übernimmt den Status der Kanban-Spalte, ein gesperrter Frame verliert beim Ausschneiden seinen Inhalt nicht, und die gewählte Ebene gilt auch für Inhalte aus anderen Boards.
- **Links im Text** auf Elemente desselben Boards führen nach dem Kopieren, Duplizieren und Importieren zur Kopie.
- **Mehrere Boards herunterladen:** Die Dateien enthalten auch die Notizen zum Board und die Startansicht, und ein Hinweis nennt, was fehlt.
- **Import:** Reaktionen aus einer Datei erscheinen nicht mehr unter fremden Konten. Eigene Kartenfelder namens „Art“, „Frame“ oder „Link“ behalten in CSV-Dateien ihren Wert.
- **Vorlagen:** Linien zu Dateien und privaten Elementen hängen nach dem Einfügen nicht mehr am Original.
- **Nächste Retro:** Der Status von Frames wird nicht mehr übernommen.

## [4.56.10] – 2026-12-27

Ergebnis einer Prüfung mit echter Bedienung in Firefox. Die Korrekturen für Safari sind nach dessen Dokumentation umgesetzt, dort aber nicht ausprobiert.

### Behoben
- **Firefox:** Kopieren, Ausschneiden und Einfügen auf dem Board gehen auch, nachdem in formatiertem Text oder in den Board-Notizen geschrieben wurde.
- **Firefox:** „PDF drucken (Text markierbar)“ druckt nach jeder Folie keine leere Seite mehr.
- **Firefox:** Alt während des Ziehens öffnet nicht mehr die Menüleiste. Strg + Klick auf einen Link in Dokumenten und Notizen trifft auch dann, wenn vorher etwas markiert war.
- **Schreiben:** Ein Rechtsklick in den Text, der gerade geschrieben wird, öffnet das Menü des Browsers. Bisher kam das Menü der leeren Fläche, danach nahm das Feld keine Eingaben mehr an.
- **Listen:** Nach Strg+Z ist nicht mehr die ganze Liste markiert; der nächste Buchstabe hätte sie überschrieben.
- **Zoomen:** Strg + Mausrad vergrößert nicht mehr die ganze Seite, wenn dabei die Leiste am Element oder die Minikarte unter den Zeiger gerät.
- **Dokumente und Board-Notizen:** Tab im Dokument bleibt im Dialog, und im Link-Dialog ist die vorgeschlagene Adresse markiert.
- **Übersicht:** „Neues Board“ wird in niedrigen Fenstern nicht mehr zusammengedrückt.
- **Safari:** Aufziehen auf dem Trackpad zoomt das Board. Enter zum Bestätigen einer Silbenkomposition schickt nichts mehr ab. Töne spielen auch nach einer Unterbrechung, und große Logos werden verkleinert statt abgelehnt.
- **Handys und Tablets:** Dialoge ragen nicht mehr hinter die Adressleiste des Browsers.

## [4.56.9] – 2026-12-27

### Behoben
- **Neuladen nach geänderter Rolle oder Archivierung:** Auch Text, der schon in einem Dialog zum Kopieren stand, ist danach noch da, solange er nicht kopiert ist.
- **Firefox:** Umschalt+F10 und die Menütaste öffnen nicht mehr zusätzlich das Menü des Browsers.
- **Tastenkürzel:** Die Übersicht nennt Strg+Bild↑ / Bild↓ nicht mehr, weil Browser damit den Tab wechseln. Ganz nach vorn und hinten geht es mit Strg+Umschalt+↑ / ↓.

## [4.56.8] – 2026-12-27

Ergebnis einer Suche nach Fehlern in selten benutzten Bereichen, bei der Bedienung mit der Tastatur und in den Meldungen.

### Beim Aktualisieren beachten
- **Karten aus CSV:** Heißt eine Spalte wie ein eigenes Kartenfeld des Boards, füllt sie jetzt dieses Feld, auch bei Namen wie „Aufwand“ oder „Termin“. Bisher landete der Wert in Story Points oder Fälligkeit.

### Behoben
- **Diagramm aus Text, Organigramm, Karten importieren:** Wird das Bearbeiten währenddessen gesperrt, bleibt der Dialog mit dem Text offen. Beispiele und Dateien ersetzen eigenen Text nur nach Rückfrage.
- **Neuladen nach geänderter Rolle oder Archivierung:** Angefangener Text steht in einem Dialog zum Kopieren und verschwindet nicht mehr mit der nächsten Meldung. Auch ungespeicherter Text in Dokumenten bleibt so erhalten. „Kopieren“ ist ein eigener Knopf, und Schließen ohne Kopieren fragt nach.
- **Dokumente und Board-Notizen:** Wird ein Dokument gelöscht und zurückgeholt, geht das Schreiben weiter. Eingefügtes und Links treffen die markierte Stelle auch dann, wenn andere davor schreiben.
- **Karten:** Mehrzeilige Titel und Felder werden beim Speichern nicht mehr zusammengeklebt, die Reihenfolge der Zuständigen lässt sich ändern, und dieselbe Person steht nicht mehr doppelt da. Ein ungültiges Datum in der Zeitleiste löscht das bisherige nicht mehr.
- **Rundgänge:** „Verwerfen“ gilt auch, wenn die Aufnahme während der Rückfrage endet. Eine neue beginnt erst, wenn die vorige gespeichert ist.
- **Tastatur:** Pfeile, Entf und Buchstaben wirken in offenen Menüs nicht mehr auf das Board, und Tab auf einem Knopf legt keinen Mindmap-Knoten an. Kommentar, Mindmap und Sticker lassen sich mit Enter anlegen.
- **Dateien:** Wird das Bearbeiten beim Hochladen gesperrt, sagt das eine Meldung, und die Datei lässt sich danach ablegen.
- **Abgleich mit Tickets:** „Jetzt abgleichen“ nennt, was nicht übernommen wurde.
- **Administration:** Endet die Sitzung in einem anderen Tab, bleiben nicht gespeicherte Änderungen stehen, bis dieselbe Person wieder angemeldet ist.
- **Kopieren ohne HTTPS** geht auch bei KI-Texten, der Retro-Zusammenfassung und Code.
- **Kleineres:** Die Suche in eigenen Formen endet nicht mehr nach 60 Treffern, eine getippte Konferenzadresse bleibt stehen, und fehlende Übersetzungen sind ergänzt.

## [4.56.7] – 2026-12-27

Ergebnis einer Suche nach Fehlern unter ungünstigen Umständen: Abmeldung mitten in der Arbeit, gleichzeitiges Löschen und Sperren, große Mengen, kleine Fenster.

### Behoben
- **Abmeldung in einem anderen Tab oder nach einer Kennwortänderung:** Angefangenes geht nicht mehr verloren. Das Board wird verdeckt und macht weiter, sobald dieselbe Person wieder angemeldet ist.
- **Neu laden, schließen, Zugriff verloren:** Der Browser fragt bei angefangenen Kommentaren, Chatnachrichten und Dialogen nach. Lädt das Board von selbst neu, lässt sich der Text danach noch kopieren, auch ohne Zugriff.
- **Tabellen:** Löscht jemand die gewählten Zellen, trifft die Entf-Taste nicht mehr die ganze Tabelle.
- **Karten, Maßnahmen und Sticker:** Wird das Element gesperrt oder gelöscht, während der Dialog offen ist, bleibt er mit der Eingabe stehen. Maßnahmen überschreiben nichts mehr, was andere inzwischen geändert haben.
- **Präsentation:** Verschiebt jemand den gezeigten Frame, zieht der Ausschnitt mit. Wird er gelöscht, folgt die nächste Folie.
- **Dateien:** Scheitern mehrere, nennt eine Meldung alle und bietet einen neuen Versuch an. Endet dabei die Sitzung, geht es nach der Anmeldung weiter.
- **Zufallsauswahl und Redereihenfolge** nehmen bis zu 500 Namen. Vorher fehlten ab dem 51. alle ohne Hinweis.
- **Nichts wird mehr still gekürzt:** Sprechernotizen, Chat, Statusmeldungen, Prüfungen, lange Code-Blöcke, große Abstimmungsergebnisse und lange Schätzrunden nennen ihre Grenze.
- **Niedrige Fenster:** Schätzrunde, Umfrage und Seitenpanel bleiben bedienbar.
- **Administration:** Während des Speicherns lässt sich nichts eintippen, das danach verschwände.

## [4.56.6] – 2026-12-27

Ergebnis einer Suche nach Fehlern in ganzen Arbeitsabläufen: Retro und Schätzrunde, Karten und Austausch, Konten und Teams.

### Behoben
- **Schätzrunde:** Ein Doppelklick überspringt keine Karte mehr, und eine Auswahl wird in Leserichtung geschätzt.
- **Retro:** Die Bewertung zum Abschluss fehlt nicht mehr in Zusammenfassung und Verlauf. Eine geschlossene Besprechung geht beim selben Thema weiter.
- **Maßnahmen:** In die nächste Retro übernommene gelten in der Zusammenfassung nicht mehr als erledigt und gehen nach dem Rückgängigmachen nicht verloren.
- **Nächste Retro:** Ergebnisse, Sticker und verdeckt gesammelte Beiträge bleiben im alten Board. Ergebnisse, die schon vor diesem Update auf dem Board lagen, kommen weiterhin mit.
- **Archivieren** beendet laufende Retros, Schätzrunden, Besprechungen und Umfragen. Vorher blieben ihre Fenster für alle stehen.
- **Automatisch anordnen** hält Gruppen und Bereiche mit ihrem Inhalt zusammen.
- **Folien** behalten ihre Reihenfolge beim Kopieren in ein anderes Board, beim Import und in eigenen Vorlagen.
- **Import:** Karten aus einer anderen Installation landen nicht mehr bei einem fremden Konto. Hohe Karten aus einer CSV-Datei überlappen sich nicht.
- **Kennwort vergessen:** Wer damit zugleich die Adresse bestätigt, wartet nicht mehr unbemerkt auf die Freigabe.
- **Teams:** Rolle und neuer Einladungslink bleiben nach einer Einladung stehen. Nicht angeboten wird, was wirkungslos bliebe oder der Server ablehnt.

## [4.56.5] – 2026-12-27

Ergebnis einer Suche nach Fehlern in der Bedienung: allein auf dem Board, gemeinsam, in Dialogen und in der Administration.

### Behoben
- **Kommentare:** Angefangener Text, Bilder und Sprachnachrichten bleiben erhalten, wenn jemand einen anderen Kommentar öffnet oder Esc drückt.
- **Retro:** Ein Klick auf den laufenden Schritt oder der Weg zurück löscht keine Stimmen mehr.
- **Administration:** Nicht gespeicherte Änderungen gehen beim Wechsel des Bereichs und beim Schließen nicht mehr still verloren.
- **Einfügen:** Zellen aus Tabellenprogrammen kommen als Text an, nicht als Bild. Bilder landen dort, wo gerade hingesehen wird.
- **Doppelklick** auf Griffe, Verbindungspunkte und beim Anlegen erzeugt keine überzähligen Notizen und verwirft keine Eingabe.
- **Auswahl:** Umschalt oder Strg und Klick knapp daneben lässt sie stehen. Alt und Klick hinterlässt keine unsichtbare Kopie.
- **Dateien,** die neben der Fläche abgelegt werden, ersetzen die Seite nicht mehr. Wer während des Hochladens schließt, wird gefragt. Eine fremde JSON-Datei legt kein leeres Board mehr an.
- **Einmal gezeigte Codes und Tokens** verschwinden nicht mehr durch einen Klick daneben.
- **Anmeldung:** Ein Link aus einer E-Mail führt danach zum gemeinten Kommentar oder Bereich, nicht nur zum Board.
- **Teilen:** Rolle und E-Mail-Haken bleiben für die nächste Einladung gewählt, gerade erstellte Links bleiben sichtbar.
- **Umfrage und Timer:** Ausgeblendete Umfragen lassen sich zurückholen. Ein abgelaufener Timer startet mit einem Klick neu und meldet sich nicht beim späteren Öffnen des Boards.
- **Moderation:** Wer nicht moderiert, sieht keine Knöpfe mehr, die der Server ablehnt. Wer präsentiert, wird nicht mehr von der eigenen Folie weggeholt.
- **Darstellung:** Hohe Werkzeugfenster lassen sich in niedrigen Fenstern rollen, Warnungen und Erfolgsmeldungen sind im dunklen Design gut lesbar.
- Ohne Mailserver bieten Team- und Profildialog nichts mehr an, was der Server ablehnt.

### Geändert
- **Esc** bricht eine laufende Geste ab und beendet je Druck nur eine Stufe, zum Beispiel erst die Auswahl, dann das Panel.
- **Gehaltene Pfeiltaste:** Der ganze Weg ist ein einziger Schritt beim Rückgängigmachen.
- „Abstimmung abbrechen“, „Ergebnisse löschen“ und das Schließen einer Umfrage mit Stimmen fragen vorher nach.

## [4.56.4] – 2026-12-25

Ergebnis einer Prüfung aus Sicht einer Person, die sich mehr Zugriff verschaffen will: Konten und Anmeldung, Teilen und Sichtbarkeit, Dienste und Dateien.

### Beim Aktualisieren beachten
- **Gastlinks und Einbettungen** enden, wenn die Person, die sie erstellt hat, das Board nicht mehr besitzt oder mitbesitzt oder ihr Konto gelöscht wird. Solange es gesperrt ist, ruhen sie. Das gilt auch für vorhandene: Zeigt eine eingebettete Seite danach nichts mehr, lege die Einbettung neu an. Wurde das Board übertragen, bleiben sie gültig, soweit das Sicherheitsprotokoll die Übergabe noch enthält.
- **Umzug eines Anmeldedienstes:** Nennt Keycloak oder LDAP für bekannte Adressen neue Kennungen, lehnt vibeboard die Anmeldung ab, bis die Administration sie zulässt (Administration → Anmeldung). Dasselbe gilt, wenn ihr bei LDAP von einem Merkmal für die Kennung zu einem anderen wechselt.

### Sicherheit
- **Gastlinks und Einbettungen** früherer Mitbesitzer gelten nicht weiter, Gäste darüber werden sofort abgemeldet.
- **Anonyme Beiträge:** Wiederhergestellte und kopierte Versionen nennen keine Namen von Beiträgen, die nachträglich anonym wurden.
- **Neu vergebene Adressen:** Meldet sich über Keycloak oder LDAP eine andere Person mit der Adresse eines verknüpften Kontos an, erhält sie dieses Konto nicht mehr.
- **Administrator-Konten mit lokalem Kennwort** übernehmen keine geänderte Adresse aus dem Verzeichnis. Beim Ernennen eines verknüpften Kontos entscheidet die Administration, ob die Verknüpfung bleibt.
- **Externe Verknüpfung lösen** meldet die Person überall ab und widerruft ihre Zugriffstokens.
- **Zurückspielen einer Sicherung:** Alle Konten melden sich danach neu an, zugeschickte Links entfallen. Meldung und Anleitungen nennen, was sonst zu prüfen ist.
- „Kennwort vergessen“ antwortet gleich schnell, ob es das Konto gibt oder nicht.

### Geändert
- Das Sicherheitsprotokoll nennt Adress- und Rollenwechsel durch Anmeldedienste und SCIM sowie neue Wiederherstellungscodes. Betroffene Personen erhalten dazu eine E-Mail, bei neuer Adresse an die bisherige (Konten mit lokalem Kennwort).

## [4.56.3] – 2026-12-25

Ergebnis einer Suche nach Stellen, an denen Anleitung, Anforderung oder Oberfläche etwas anderes sagen, als die Anwendung tut.

### Beim Aktualisieren beachten
- **nginx als Reverse-Proxy:** Ohne `client_max_body_size` lehnt nginx alles über 1 MB ab. Die README nennt die Angabe jetzt als immer nötig.
- **Datenschutzerklärung:** Die Vorlage nennt zusätzlich kurzlebige Cookies während der Anmeldung und Einstellungen im Profil. Einen schon gespeicherten Text ändert das Update nicht.

### Geändert
- GIF- und SVG-Dateien dürfen höchstens 5,5 MB haben. Größere nennt eine Meldung, bisher verschwanden sie still.
- Zu viele oder zu lange Einträge bei Umfragen, Swimlanes und Schlagwörtern nennt eine Meldung, statt dass der Rest fehlt.
- Helm: Ein geänderter Schlüssel für Zugangsdaten startet die Anwendung neu. Bisher wirkte er erst später, und wer den alten schon entfernt hatte, musste Zugangsdaten neu eintragen.
- `CLAMAV_TIMEOUT` wirkt auch mit Docker Compose.

### Behoben
- **Sitzungen:** Nach 14 Tagen ohne Aktivität werden sie gelöscht, wie zugesagt. Bisher blieben sie unbenutzbar bis zum 30. Tag gespeichert und standen in der Geräteliste.
- **Einladungen:** Entstehen Konten nur über einen Anmeldedienst oder SCIM, führt die E-Mail zur Anmeldung statt zur geschlossenen Registrierung.
- **Sicherheitsprotokoll:** Es nennt auch Boards, die nach Ablauf der Frist oder mit einem Konto endgültig gelöscht wurden, und erneut verschickte Bestätigungsmails.
- **Retro-Zusammenfassung:** Die E-Mail erreicht alle Beteiligten, bisher höchstens 200.
- **Öffentliche API:** Eine Wiederholung mit `Idempotency-Key` gelingt auch bei eingeschränktem Kopieren. Beim Neustart des Servers stimmt die Form der Antwort, gleichzeitige Änderungen ergeben 409, und große Bilder dürfen über langsame Leitungen länger brauchen.
- Gliederung und Befehlssuche nennen alle Überschriften, bisher höchstens 60.
- Kopien mit Verbindung übernehmen weder Reaktionen noch die Rückseite einer Wendekarte.
- Der Import von Karten aus CSV nennt auch, was er kürzt: mehr als acht Schlagwörter und zu lange Titel oder Beschreibungen.
- Ein `DB_STATEMENT_TIMEOUT` mit Einheit (`10m`) schaltet die Grenze nicht mehr ab.
- Texte in der Administration, Beschreibung der API und Anleitungen sagen, was tatsächlich gilt: erlaubte Domains, Schalter für E-Mails, Codes und Grenzen, eigene Zertifikate, Schlüsselwechsel.

## [4.56.2] – 2026-12-25

Ergebnis einer Suche nach Fehlern im Lebensweg der Daten: Sichern, Zurückspielen, Kopieren, Löschen und Aufbewahren.

### Beim Aktualisieren beachten
- **Sicherung zurückspielen:** Der bisher beschriebene Befehl konnte die automatischen Sicherungen nicht lesen und ließ nach einem Upgrade Reste stehen. Es gilt der neue Weg in der README. Vorhandene Sicherungen sind weiter verwendbar.

### Hinzugefügt
- `node lib/restore.js` im App-Image spielt Sicherungen in beiden Formaten von `pg_dump` zurück, vollständig oder gar nicht. Anleitungen für Docker, Kubernetes und Helm (`restore.file`).

### Geändert
- Eine Vorlage mit mehr als 5.000 Elementen wird mit einer Meldung abgelehnt, bisher fehlte der Rest still.
- Die JSON-Datei eines Boards enthält auch die Notizen zum Board und die Startansicht. Ein neues Board übernimmt sie.

### Behoben
- **Prüfungen:** Wird das Konto einer prüfenden Person gelöscht, bleiben ihre Entscheidung, Begründung und die früheren Runden erhalten. Bisher konnte aus einer Ablehnung eine Genehmigung werden. Eine Entscheidung geht auch nicht mehr verloren, wenn im selben Moment jemand neu vorlegt.
- **Papierkorb:** Ein Board, das jemand zurückholt, während der Papierkorb geleert wird, bleibt erhalten.
- **Fristen:** Benachrichtigungen (90 Tage) und Zugriffsanfragen (30 Tage) werden auch auf Servern pünktlich gelöscht, die täglich neu starten.
- **Teams:** Beim Löschen eines Kontos rücken nur aktive Mitglieder in die Verwaltung nach. Gibt es keine, übernimmt die löschende Administration.
- **Aufbewahrungspflicht:** Auch ersetzte Prüfentscheidungen und Hinweise bleiben erhalten.
- Einladungen eines gelöschten Kontos an Adressen ohne Konto verschwinden.
- „Version als Kopie öffnen“ nimmt die Notizen zum Board und die Startansicht mit und lässt Reaktionen zurück, wie beim Duplizieren.

## [4.56.1] – 2026-12-25

Ergebnis einer Suche nach falschen Ergebnissen: Rechnen, Zählen, Umwandeln und Zeichnen im ganzen Code.

### Geändert
- **Kartenfelder „Zahl“** lesen Eingaben wie Tabellen: „1.234“ und „1,234“ sind tausendzweihundertvierunddreißig, „1.234,50“ bleibt erhalten.
- **Prüfungen:** Die Erinnerung an eine Frist kommt erst, wenn der Tag in jeder Zeitzone vorbei ist.
- Linien an Sprechblasen, Wolke, Paket und Dokument enden an der Form statt an ihrem Rahmen.
- Diagramm aus Text: `autonumber` gilt ab seiner Zeile und beachtet Startwert, Schritt und `off`.
- Organigramm aus CSV: Eine doppelte ID wird abgelehnt, sobald jemand an sie berichtet.

### Behoben
- **Formeln:** Leere Zellen gelten im Vergleich mit Zahlen als Null. `=0,1+0,2=0,3` ist wahr, lange Summen haben keinen Rest. Σ rechnet eine Jahreszahl in der Kopfzeile nicht mit.
- **Tabellen aus Dateien:** Werte mit genau drei Nachkommastellen (1,085) werden nicht mehr tausendfach gelesen, auch nicht nach dem CSV-Export. Halbe Werte werden kaufmännisch gerundet, das Trennzeichen von CSV-Dateien wird sicherer erkannt.
- **Diagramme:** Fehlende Werte sind Lücken statt Null, Datumsspalten zählen nicht als Zahlen. Torten haben unterscheidbare Farben und nennen, was fehlt.
- **Kartenimport:** Der eigene CSV-Export lässt sich wieder einlesen, „juin“ ist Juni, und bei mehrdeutigen Daten wird nicht mehr geraten: Was fehlt, nennt der Dialog.
- **Karten:** Story Points mit Komma zählen in jeder Summe mit, die Fälligkeit erledigter Karten ist auf dem Board nicht mehr rot.
- **Frames** nehmen beim Verschieben, Kopieren und im PowerPoint-Export auch Pfeile mit, die nur an einem Ende angedockt sind und im Frame enden.
- **Anordnen:** Ausrichten, Verteilen, Lückenlos und Raster halten Gruppen und Frames zusammen und nehmen Linien samt Knickpunkten mit. Gedrehtes zählt mit seiner sichtbaren Größe, flache Striche springen beim Ändern der Größe nicht mehr.
- **PowerPoint-Export:** Folien tragen die Farbe ihres Frames; Swimlanes, Zellformate und Zeilenhöhen kommen mit, Linienstärken folgen dem Maßstab.
- **PowerPoint-Import:** Folienhintergrund, Füllung von Textfeldern, Bildzuschnitt, Formen, Strichstärke, Deckkraft und geerbte Schriftgrößen werden übernommen; gedrehte Gruppen und Linien liegen richtig. Der Dialog nennt Vereinfachtes.
- **Visio-Export:** Swimlanes kommen mit. **draw.io-Import:** Zeilen kleben nicht mehr zusammen; negative Koordinaten, ausgeblendete Ebenen und Ausrichtung werden beachtet.
- **Dokumente und Rechtstexte:** Nummern am Absatzanfang bleiben, wie sie geschrieben sind, leere Listenpunkte bleiben erhalten.
- **Diagramm aus Text:** Verbindungen zu einer Gruppe enden an ihrem Rahmen.
- **Meine Aufgaben:** Bei sehr vielen Karten fehlen keine offenen mehr zugunsten erledigter oder verborgener. Eine Kürzung wird genannt, gekürzte Zahlen tragen ein „+“.
- **Aktivität:** keine Lücke mehr nach vielen neuen Einträgen; der Hinweis zählt alle Änderungen seit dem letzten Besuch.
- **Erwähnungen:** „@Anna Müller“ benachrichtigt nicht mehr auch Anna. Die Zahl an der Glocke enthält keine Hinweise mehr, die sich nicht anzeigen lassen.
- **Retro:** Die Zusammenfassung nennt den Tag der Retro, der Verlauf die neuesten Umfragen.
- **Administration:** Beim Blättern geht kein Eintrag verloren, der Arbeitsspeicher des Containers zählt freigebbaren Dateipuffer nicht mit.
- Umlaute stehen in Namenslisten nicht mehr hinter Z, die Startseite rechnet Tage in der eigenen Zeitzone.

## [4.56.0] – 2026-12-25

### Hinzugefügt
- **Erscheinungsbild „Automatisch“:** vibeboard folgt hell oder dunkel der Einstellung des Systems und wechselt mit ihr. Das ist jetzt der Standard. Hell und Dunkel lassen sich weiter fest wählen, auf der Startseite, in den Board-Einstellungen, über die Befehlssuche und im Profil.
- Die Wahl steht im Benutzerprofil und gilt auf allen Geräten. Gäste haben kein Profil, für sie gilt sie im jeweiligen Browser.

### Geändert
- Wer das dunkle Design eingeschaltet hatte, behält es. Alle anderen folgen ab jetzt dem System: Ob jemand Hell bewusst gewählt hatte, war bisher nicht gespeichert.

### Behoben
- Im dunklen Design erscheint die Seite beim Laden nicht mehr kurz hell.

## [4.55.7] – 2026-12-25

Ergebnis einer Nachprüfung der letzten fünf Versionen.

### Beim Aktualisieren beachten
- **Anmeldung über Keycloak oder LDAP:** Wer Aussteller-Adresse, Client-ID, LDAP-Server, Dienstkonto, Verschlüsselung oder Zertifikat ändert, trägt das Client-Geheimnis bzw. das Kennwort des Dienstkontos neu ein oder entfernt das gespeicherte im Formular. Bestehende Einrichtungen laufen unverändert weiter.

### Sicherheit
- Ein gespeichertes Client-Geheimnis oder LDAP-Kennwort geht nie an einen anderen Server als den, für den es eingetragen wurde.
- Abgebrochene Abrufe von Dateien der Oberfläche belegen auf dem Server keine offenen Dateien mehr.
- Beim Löschen und bei Tabellen nennt der Server für private Elemente anderer keinen Grund der Ablehnung mehr.

### Behoben
- **Kommentare:** In längeren Verläufen erscheint die eigene Antwort nicht mehr doppelt. Abgelehnte Texte aus geschlossenen Kommentaren lassen sich nach einem erzwungenen Neuladen kopieren.
- **Kennwort zurücksetzen:** Ist der Server beim Speichern ausgelastet, bleibt der Link gültig.
- **Einladungs- und Vorlagenlinks** überstehen die Anmeldung auch, wenn die vorige Sitzung wegen Untätigkeit endete. Nach einer Störung bietet der Vorlagenlink „Erneut versuchen“ an.
- **E-Mails** zum eigenen Konto kommen auch dann an, wenn sehr viele Meldungen warten.
- **Papierkorb und Export unter Aufbewahrung:** Lassen sich die letzten Änderungen gerade nicht speichern, bricht der Vorgang mit Meldung ab, statt sie wegzulassen.
- Unzulässige Kartenfelder und Datumswerte werden auch genannt, wenn zugleich etwas anderes abgelehnt wurde.
- **Sammelaktionen** nennen bei einem überlasteten Server den Grund statt „Interner Fehler“.
- **Administration:** Konten mit Adressen wie `name@intranet` lassen sich bearbeiten. Ist die Zwei-Faktor-Pflicht eingeschaltet, können auch über einen Anmeldedienst angemeldete Personen die Sicherheitseinstellungen ändern.

## [4.55.6] – 2026-12-25

### Beim Aktualisieren beachten
- **Docker Compose:** Steht in der `.env` eine leere Zeile `CLAMAV_HOST=`, blieb der Virenscanner bisher trotzdem an. Ab jetzt ist er damit aus, und Uploads sind gesperrt, solange „Uploads ohne Virenscanner sperren“ in der Administration aktiv ist. Wer den Scanner behalten möchte, entfernt die Zeile. Ohne diese Zeile ändert sich nichts.

### Behoben
- Ein leeres `CLAMAV_HOST=` schaltet den Virenscanner auch mit Docker Compose ab, wie es die Beispieldatei und das README beschreiben. Der ClamAV-Container startet weiterhin mit.

## [4.55.5] – 2026-12-25

Ergebnis einer Prüfung von Bedienung und Fehlerfällen: Eingaben sollen nach einem Fehler nicht verschwinden, und die Anwendung soll sagen, was nicht geklappt hat.

### Beim Aktualisieren beachten
- **Docker Compose:** `BACKUP_BEFORE_UPGRADE`, `ALLOW_DOWNGRADE` und `CLAMAV_PORT` aus der `.env` wirken erst jetzt. Bitte vorher prüfen, ob dort noch alte Werte stehen. Ein vergessenes `BACKUP_BEFORE_UPGRADE=0` überspringt schon bei diesem Upgrade die Sicherung, ein falscher Port kann Uploads sperren.
- **SAML mit wechselnder Kennung (NameID-Format `transient`):** Administrator-Konten ohne bestehende Verknüpfung können sich so nicht mehr anmelden, auch nicht einmalig nach einer Freigabe, und neue Konten erhalten die Rolle nicht mehr über die Admin-Gruppe. Auswege sind eine gleichbleibende NameID beim Anbieter oder das lokale Kennwort, siehe `docs/authentication.md`.
- **Webhooks** erscheinen jetzt in der Sprache der empfangenden Person. Automatische Auswertungen deutscher Texte bitte prüfen.
- **Datenschutzerklärung:** Die Vorlage nennt jetzt auch angefangene Kommentare, Chatnachrichten und Notizen, die der Browser für ein erzwungenes Neuladen kurz merkt. Eigene Texte bitte bei Bedarf ergänzen.
- Datenbank: Migration 47 merkt sich die höchste Nummer je Formenpaket.

### Behoben: Eingaben gehen nicht mehr verloren
- **Kommentare:** Scheitert das Hochladen eines Bildes oder einer Sprachnachricht oder lehnt der Server den Beitrag ab, bleiben Text und Anhänge erhalten. Texte über 5.000 Zeichen werden nicht mehr still gekürzt. Eine laufende Aufnahme wird nur nach Rückfrage verworfen.
- **Prüfungen:** Scheitert eine Entscheidung, bleibt die Begründung stehen. Mehr als 30 Prüfende werden abgelehnt statt still gekürzt.
- **Tippen auf dem Board:** Wird ein Element dabei gelöscht oder gesperrt, lässt sich längerer Text noch kopieren. Die Dialoge für Rückseite, Skala und Spalte behalten die Eingabe.
- **Notizen zum Board** werden nach einer Bearbeitungssperre von selbst gespeichert.
- Muss ein Board neu laden, lassen sich angefangene Kommentare und Chatnachrichten danach kopieren. Im Inkognito-Modus bleibt nichts zurück.
- **Maßnahmen:** Beim Bearbeiten geht die Zuständigkeit nicht mehr verloren.
- **Profil:** Speichern verwirft eine offene Änderung der E-Mail-Adresse nicht mehr. Zurückziehen ist ein eigener Schritt.

### Behoben: Board
- Rückgängig und Wiederholen bringen nicht mehr zurück, was andere inzwischen gelöscht haben. Selbst Gelöschtes kommt weiterhin zurück. „Rückgängig“ in einer Meldung nimmt genau die gemeldete Aktion zurück, Anlegen und Tippen sind immer ein Schritt.
- Ausschneiden lässt Kommentare stehen. Mehr als 400 Zeilen auf einmal werden abgelehnt statt gekürzt.
- Meldungen nennen jeden Ablehnungsgrund und sagen, wenn eine Tabelle voll ist.
- Diagrammachsen zeigen kleine Werte richtig und in der Schreibweise der Sprache. Die Datumsauswahl löscht keinen unpassenden Text mehr.
- **Retro:** Verdecktes und anonymes Sammeln beginnt sicher mit dem Start, auch bei langsamer Leitung. Läuft schon ein privater Modus mit Namen, den man nicht umstellen darf, wird ein anonymer Start mit Meldung abgelehnt. Ein abgelehnter Start verändert Timer und Abstimmung nicht. Die Besprechung zählt alle Stimmen.
- Timer-Knöpfe folgen der Moderation ohne Neuladen.
- **Formenpakete:** Nach dem Löschen eines Symbols zeigen Boards nie ein anderes. Ein wiederholter Import legt kein zweites Paket an.

### Behoben: Import und Export
- Der JSON-Export und eigene Vorlagen nennen Dokumente, deren Inhalt sich nicht laden ließ.
- draw.io: Knicke und freie Linienenden in Rahmen liegen richtig, und der Import nennt, was fehlt.
- PowerPoint: Linienenden und Strichart bleiben erhalten, ausgeblendete Folien bleiben ausgeblendet, der Import zählt Fehlendes richtig.
- Tabellen aus Dateien behalten bis 10.000 Zeichen je Zelle. Kürzungen dort und im Organigramm werden genannt.
- „Seiten auf das Board legen“ meldet, wenn eine Seite scheitert.
- PowerPoint- und Visio-Export verwenden die Sprache der Oberfläche.

### Behoben: Startseite, Konto und Administration
- Scheitert ein Abruf, erscheinen Boards, Aufgaben, Einladungen und Papierkorb nicht mehr als leer.
- Eine langsame Antwort ersetzt nicht mehr den inzwischen gewählten Bereich der Administration. Listen behalten Suche und Filter.
- Löscht die Administration ein Board, nennt die Rückfrage den Papierkorb. Gelöschte Boards sind gekennzeichnet.
- Ungültige E-Mail-Domains in den Sicherheitseinstellungen werden mit Meldung abgelehnt statt still entfernt.
- Team-Links und Einladungen überstehen Störungen. Die Offline-Seite kehrt auch zu Adressen mit `#` zurück.

### Behoben: Server und Dienste
- **Sicherungen:** Der Stand vor dem Upgrade bleibt erhalten, auch wenn der Server nach einer gescheiterten Migration immer wieder startet oder erst eine spätere Version gelingt. `BACKUP_KEEP` zählt jetzt Upgrades.
- Vorübergehende Serverfehler, gescheiterte Testmails und die öffentliche API nennen ihren Grund.
- **SAML:** Als wechselnd gekennzeichnete Kennungen sammeln keine Verknüpfungen mehr an.
- **SCIM:** Ein einzelner geänderter Namensteil überschreibt den Anzeigenamen nicht mehr.
- „(Kopie)“ und Hinweise des Ticketabgleichs erscheinen in der Sprache der Person.
- Neue Tickets ohne Kennung werden gemeldet statt falsch verbunden. Fristen an Tagen, die es nicht gibt, werden abgelehnt.
- Viele gelungene LDAP-Anmeldungen sperren nicht mehr. Lange Dateinamen behalten ihre Endung. Scheitert der Versand einer erneuten Einladung, gilt die frühere weiter.

### Barrierefreiheit
- Startseite, Administration, Umfragen, Schätzen, Retro und gestapelte Dialoge behalten den Tastaturfokus.
- Kommentare und Frames im Seitenpanel sowie Abstimmungsergebnisse sind per Tastatur erreichbar.

## [4.55.4] – 2026-12-25

Ergebnis einer Prüfung aller Eingaben: Texte, Dateien, Anmeldedaten und Antworten fremder Dienste sollen nie mehr bewirken, als sie dürfen.

### Beim Aktualisieren beachten
- **Webhooks an `localhost`** funktionieren nicht mehr. Bitte die Adresse des Dienstes im internen Netz eintragen und interne Ziele freigeben. Die Freigabe ist auch nötig, wenn vibeboard ohne Container läuft und der Chat-Dienst auf demselben Rechner liegt. `BLOCKED_NETWORKS` gilt jetzt auch für Webhooks, solange interne Ziele nicht freigegeben sind.
- **Kerberos mit LDAP** ordnet nur noch über den Kontonamen zu. Bitte das Feld „Anmeldename“ prüfen.
- **SAML:** Neue Einstellung „Adressen dieses Anbieters sind bestätigt“. Bestehende Einrichtungen bleiben unverändert, die Administration sieht einen Hinweis.
- **OpenID Connect ohne `auth_time`:** Konten ohne lokales Kennwort können keine Zugriffstokens mehr anlegen, keine Zwei-Faktor-Anmeldung einrichten und nichts anderes bestätigen, was sonst das Kennwort verlangt. Anmelden geht weiter. Bitte beim Anbieter einschalten; die Administration sieht einen Hinweis, sobald es auffällt.

### Sicherheit
- Links in E-Mails entstehen nur noch aus einer vollständig geprüften Adresse des Servers. Wer keine öffentliche Adresse eingetragen hat, sollte bald aktualisieren.
- Dateityp- und Virenprüfung für Bilder sowie Sperren und verborgene Bereiche gelten immer für genau das, was gespeichert wird. Kommen in einer Anfrage mehrere Bilder zu einem Element vor, wird jedes einzeln beurteilt.
- Eine neue E-Mail-Adresse bestätigt nur, wer mit dem Konto angemeldet ist oder dessen Kennwort kennt.
- Konten ohne lokales Kennwort bestätigen heikle Änderungen beim Anmeldedienst.
- Einladungskennungen und Tickets für den zweiten Faktor stehen nicht mehr in Adressen, die Server protokollieren.
- Webhooks erreichen ohne Freigabe nur öffentliche Adressen. Mit Freigabe bleiben der Server selbst über Loopback, Link-Local und Metadaten-Dienste gesperrt. Texte von Personen wirken in Chat-Diensten nicht mehr als Links oder Rundrufe.
- Neue Angaben zu Mailserver, Port, Benutzer, Verschlüsselung oder Zertifikatsprüfung verlangen das Kennwort erneut, beim Speichern und bei der Testmail.
- Protokoll im Textformat: Umbrüche und Steuerzeichen sind maskiert. Tokens für Jira und Azure DevOps werden beim Speichern geprüft und erscheinen nicht in Fehlertexten.
- „Bild herunterladen“ bildet die Dateiendung aus dem Bildtyp.

### Geändert
- **Retro-Zusammenfassung:** geht an Mitglieder, beachtet abgeschaltete E-Mails und nennt die absendende Person. Zu lange werden mit Meldung abgelehnt statt gekürzt. Je Person höchstens zehnmal je Stunde.
- Hinweise wie „schreibt …“ erscheinen nur noch von Personen, die das Element bearbeiten dürfen. Titel und Stimmen in der Besprechung stammen vom Server.
- Namen von Konten, Boards, Teams und Ordnern enthalten keine unsichtbaren Zeichen mehr. Vorhandene bleiben, bis sie jemand ändert.
- Ein Boardname ohne lesbares Zeichen wird mit Meldung abgelehnt.
- Eigene Vorlagen, auch bestehende, geben keine Verweise auf das Herkunfts-Board mehr weiter. Vorlagenlinks beachten einen Inkognito-Modus, der während des Kopierens beginnt.
- Die Anmeldung bei Nextcloud nennt dort den Namen des vibeboard-Kontos.

### Behoben
- Bestimmte Zeichen im Boardnamen verhinderten das vollständige Speichern eines Boards.
- Eine unbrauchbare Änderung brach die übrigen derselben Anfrage ab, ohne dass andere davon erfuhren. Jetzt gilt der Rest, und ein Hinweis erscheint.
- Ein fehlerhaftes Element verhindert Export und Einbettung nicht mehr. Der Export nennt, wie viele Elemente fehlen.
- Beim Import entfällt bei doppelten Kennungen nur das abgelehnte Bild.
- Ungültige Zeichen und Zahlen führten zu „Interner Serverfehler“.
- Mehrere gleichzeitige externe Anmeldungen stören sich nicht mehr.
- Private Nebenadressen aus SCIM ändern die Anmeldeadresse nicht mehr. Ein Tippfehler beim neuen Kennwort verlängert den Link nicht mehr.

## [4.55.3] – 2026-12-24

Ergebnis einer Prüfung auf Überlast: Einzelne Anfragen, Dateien und Inhalte sollen weder den Server noch das Fenster aufhalten.

### Geändert
- **Obergrenzen für Elemente:** Lage, Größe, Textlänge und Stiftpunkte haben großzügige Grenzen. Was darüber liegt, wird mit einer Meldung abgelehnt, nie gekürzt. Inhalte älterer Boards bleiben vollständig und änderbar. Import, Einfügen und Vorlagen nennen Elemente, die deshalb fehlen. Zu viel Getipptes lässt sich aus einem Dialog kopieren.
- Neue Boards enthalten höchstens 100.000 Elemente. Große Importe dürfen länger als eine Minute dauern.
- **Administration:** Konten, Boards und Arbeitsbereiche laden seitenweise, die Suche läuft auf dem Server.
- Höchstens 50 Erwähnte je Beitrag, 200 Prüfungen je Board, 200 Sitzungen je Konto und 360 API-Anfragen je Minute und Person.
- E-Mails und Webhooks laufen über eine Warteschlange.
- Neue Einstellungen: `DB_STATEMENT_TIMEOUT`, `BOARD_CACHE_MB` und für Docker Compose `APP_NODE_OPTIONS` sowie Grenzen für den Arbeitsspeicher der einzelnen Dienste.

### Behoben
- Sehr lange Texte, sehr große Elemente und aufwendige Formeln halten das Board nicht mehr an.
- Große Auswahlen lassen sich flüssiger ziehen, besonders über langsame Leitungen. Frames mit vielen gesperrten Elementen lassen sich ohne Verzögerung greifen und verschieben.
- Importe aus PowerPoint, draw.io, Tabellendateien und Diagrammtext bleiben auch bei ungewöhnlichen Dateien zügig.
- Viele Personen hinter einer Adresse können sich gleichzeitig anmelden.
- Konten und Boards lassen sich auch bei großem Bestand schnell löschen.
- Eine Reaktion auf einen Kommentar verteilt nicht mehr den ganzen Verlauf. Meldungen und wartende Prüfungen laden keine Boards mehr.
- Verbindungen, die nichts mehr abnehmen, enden nach 30 Sekunden. Langsame Leitungen halten andere beim Öffnen eines Boards nicht auf.
- Mehrere neue Abhängigkeiten auf einmal können keinen Kreis mehr bilden.
- Beendet die Datenbank eine Verbindung mitten in einem Vorgang, scheitert nur dieser und nicht der ganze Server.

### Sicherheit
- Der Server begrenzt je Person und insgesamt, wie viel Arbeitsspeicher Anfragen, Antworten und Verbindungen belegen. Bei Auslastung versucht es der Browser von selbst noch einmal.
- Der Aufwand für große Änderungen an Texten, Tabellen, Karten, Bildern und verborgenen Bereichen ist begrenzt.
- Aufwendige Abrufe, Kopien, Umwandlungen und Suchen laufen begrenzt viele zugleich; weitere warten kurz.
- Antworten von SAML-Anmeldediensten werden begrenzt und in einem eigenen Prozess geprüft.

### Datenbank
- Migration 46: Indizes für alle Verweise zwischen Tabellen, Dateikennungen je Version. Sehr große Datenbanken starten einmalig langsamer.

## [4.55.2] – 2026-12-24

Ergebnis einer Prüfung auf Datenverlust bei gleichzeitigen Abläufen, Störungen und Neustarts.

### Hinzugefügt
- **API:** Der Kopf `Idempotency-Key` beim Anlegen von Boards und Elementen verhindert doppelte Einträge, wenn ein Skript eine Anfrage wiederholt.

### Geändert
- **JSON-Dateien:** Export und Import nennen, was die Datei nicht enthält, etwa Dateianhänge, Bilder und Sprachnachrichten in Kommentaren und Sprechernotizen.
- **Administration:** Formulare überschreiben keine Einstellungen mehr, die inzwischen jemand anderes gespeichert hat. Mehrere Bereiche werden ganz oder gar nicht gespeichert.
- Nicht mehr verwendete Dateianhänge bleiben sieben Tage ab dem Wegfall des letzten Verweises erhalten, nicht ab dem Hochladen.
- Scheitert der Widerruf eines App-Kennworts bei einer Nextcloud, wiederholt der Server ihn bis zu sieben Tage lang, auch nach einem Neustart.

### Behoben
- **Sicherungen vor Upgrades:** Das Aufräumen entfernt die ältesten statt nach Dateinamen auszuwählen, nie die eben erstellte und keine fremden Dateien.
- **Neustart:** Beim Beenden verliert der Server keine Änderung mehr, die er schon bestätigt hat. Er nimmt nichts Neues an, wartet auf laufende Anfragen und speichert, bis nichts mehr offen ist, höchstens 25 Sekunden lang. Die mitgelieferte `docker-compose.yml` lässt ihm dafür 30 Sekunden (`stop_grace_period`). **Beim Upgrade beachten:** In einer eigenen Compose-Datei die Zeile ergänzen, Docker beendet sonst nach 10 Sekunden.
- **Verlorene Antworten:** Kam eine Änderung an, ihre Bestätigung aber nicht, wirkt die Wiederholung nicht mehr doppelt. Das betrifft Kommentare, Stimmen, Reaktionen, Schätzrunden und Zufallswerkzeuge. Nach einem abrupten Ende des Servers gilt das nur für Kommentare.
- **Tickets:** Karte und Ticket gleicht der Server jetzt Feld für Feld mit dem zuletzt gemeinsamen Stand ab.
  - Änderungen an einer Karte gehen nicht mehr verloren, wenn sie während des Abgleichs entstehen, kurz auf einen Abgleich folgen oder der Dienst sie zunächst nicht annimmt. Ein Kommentar im Ticket oder ein vom Dienst umgeformter Text setzt die Karte nicht mehr zurück.
  - Lehnt der Dienst ein Feld ab, kommen die übrigen trotzdem an, und eine Meldung nennt das abgelehnte.
  - Was sich während einer Prüfung auf Karte und Ticket geändert hat, geht danach nicht still verloren. Hinkt die Suche des Dienstes nach, setzt sie eben Gesendetes nicht zurück.
  - Konflikte des automatischen Abgleichs zeigt das Fenster der Ticketverbindung an, bis jemand von Hand abgleicht.
  - Legst du ein Ticket aus einer Karte an, gehen Status, Fälligkeit, Priorität und Schlagwörter mit dem nächsten Abgleich hinaus, statt auf der Karte zu verschwinden.
- **Neu verbinden:** Eigene, schon bestätigte Änderungen verschwinden nicht mehr aus der Ansicht, wenn sich Bestätigung und Verbindungsaufbau überholen. Eine tote Leitung, etwa nach dem Standby, erkennt der Browser und verbindet neu.
- **Verlassen der Seite:** Der Browser sendet auch Änderungen, die noch auf eine vorige warten. Antwortet der Server nicht, fragt er vor dem Verlassen nach, ebenso während einer laufenden Aufzeichnung eines Rundgangs.
- **Wiederherstellen einer Version und Papierkorb:** Was währenddessen eintrifft, lehnt der Server ab, statt es stillschweigend zu verlieren. Lässt sich der aktuelle Stand nicht sichern, sagt eine Meldung das, auch beim Sichern von Hand.
- **Long-Polling:** Wer das Board verlässt, gilt nach etwa 10 Sekunden als gegangen, nicht erst nach über einer Minute oder auf ruhigen Boards gar nicht. Beim Neuverbinden geht keine Nachricht mehr verloren.
- **Langsame Leitungen:** Große Bilder kommen auf dem Board an, statt nach einer Minute abzubrechen und spätere Änderungen aufzuhalten.
- **Entzogene Rechte:** Endet der Zugriff, während der Server noch eine Änderung prüft, übernimmt er sie auch dann nicht, wenn die Person das Board schon verlassen hat.
- Ändert der Server einen Titel, während ihn jemand bearbeitet, bleiben beide Eingaben lesbar erhalten.
- Rückgängig machen eines Löschens bringt Autor, Reaktionen, Ticket und Abhängigkeiten auch nach einem Neustart zurück.
- Der Aktivitätsverlauf behält Einträge, die sich wegen einer Störung der Datenbank zunächst nicht speichern lassen.
- Zwei gleichzeitige Anforderungen einer Prüfung ergeben eine verständliche Meldung. Bearbeiten einer eben gelöschten Chatnachricht verschickt keine Benachrichtigung mehr.
- Die Übersicht zeigt nach schnell aufeinanderfolgenden Abrufen den neuesten Stand, die Seite eines Arbeitsbereichs baut sich nicht mehr bei jeder Aktualisierung neu auf.
- Ein Gast behält seinen Zugang, wenn der Wechsel zu einem anderen Gastlink scheitert.
- Obergrenzen, etwa für Dateien, Vorlagen und Gäste je Link, gelten auch bei gleichzeitigen Anfragen.
- Abgebrochene Ordnerkopien legt der nächste Start in den Papierkorb, bearbeitete bleiben. Eine Version als neues Board entsteht ganz oder gar nicht.
- Gleichzeitig ergänzte Schlagwörter gehen nicht verloren.
- Ist die Zwei-Faktor-Anmeldung für die Administration vorgeschrieben, lädt das Speichern der Sicherheitseinstellungen Boards nur dort neu, wo sich die Rechte wirklich geändert haben.
- Boards, die beim Löschen eines Kontos an die Administration übergehen, fallen nicht mehr unter eine Aufbewahrung, die für die übernehmende Person gilt.
- Der Import alter Boards wird beim nächsten Start fortgesetzt, wenn einzelne scheiterten.

### Sicherheit
- Ist die Gaststufe „Beiträge“ abgeschaltet, meldet erneutes Speichern auch Gäste ab, bei denen das beim ersten Mal scheiterte.
- Ändern sich Kennwort, Rolle oder Status, während eine Anmeldung mit Kennwort läuft, entsteht keine Sitzung.
- SCIM kann das letzte Administrator-Konto auch bei gleichzeitigen Änderungen nicht sperren.
- Gleichzeitiges Einrichten des zweiten Faktors hinterlässt kein Konto, das sich damit nicht mehr anmelden kann.

### Datenbank
- Migration 45: Fristen für nicht mehr verwendete Dateien, vorgemerkte Widerrufe, Wiederholungsschlüssel der API und unfertige Kopien. Die Aufbewahrung einer Person erfasst keine Boards, die sie beim Löschen eines Kontos übernimmt.

## [4.55.1] – 2026-12-24

Ergebnis einer Prüfung aller Zugriffsrechte. Ein Upgrade wird empfohlen.

### Sicherheit
- **Entzogene Rechte wirken sofort:** Der Server prüft Sitzung, Konto und Rechte vor dem Schreiben noch einmal, wenn der Inhalt einer Anfrage langsam ankam oder die Verarbeitung dauerte. Offene Verbindungen enden mit der Sitzung, beim Löschen des Kontos und wenn sich die Rolle über den Anmeldedienst ändert. Große Downloads brechen nach einem Entzug ab.
- **Einladungen** in Teams und Boards gelten nur, solange die einladende Person sie noch aussprechen dürfte. **Webhooks eines Teams** ruhen, wenn die zuständige Person es nicht mehr verwaltet; „Testen“ übernimmt sie.
- **Zwei-Faktor-Pflicht der Administration** gilt jetzt für alle Vorrechte, auch auf fremden Boards, in Teams, Arbeitsbereichen und mit Zugriffstokens. Ohne eingerichteten zweiten Faktor ruhen sie, das Einrichten bleibt immer möglich. **Beim Upgrade beachten**, wenn die Pflicht schon eingeschaltet ist: Was Administratoren ohne zweiten Faktor für fremde Boards oder Teams angelegt haben (Displays, Einladungen, Einladungslinks, Webhooks), endet oder ruht. Den zweiten Faktor am besten vorher einrichten.
- **SCIM** hebt keine Sperren der Administration mehr auf. Die Administration kann eine Sperre der Benutzerverwaltung übernehmen.
- **Moderation:** Moderieren kann nur, wer bearbeiten darf. Die Bearbeitungssperre setzt der Server auch für Sitzungswerkzeuge, Ticketabgleich und Vorschaubild durch.
- **Verborgenes bleibt verborgen:** auch in Prüfungen zu gelöschten Elementen, im Aktivitätsverlauf, in Benachrichtigungen und in Antworten auf Änderungen. Boards im Inkognito-Modus erscheinen nicht im Aktivitätsfeed.
- **Tickets:** Die Verbindung einer Karte mit einem Ticket legt nur noch der Server fest. Gibt es zu einem Ticket mehrere Karten, wird es nicht abgeglichen.
- Dateien ohne Element auf dem Board sind nur noch für die hochladende Person, den Besitzer und wer das Element gelöscht hat abrufbar. Rückgängig machen können weiterhin alle, die bearbeiten.
- Den Namen des Teams erfahren nur seine Mitglieder und der Besitzer, Gäste keine Kennungen anderer, Betrachtende nicht die Rollen Anwesender. Der Verweis auf eine vorherige Retro erscheint nur mit Zugriff darauf.
- Externe Teammitglieder erfahren auch aus Anzahlen nichts über andere Externe. In den Kanal eines Teams schreiben nur interne Mitglieder und der Besitzer.
- Beim Beschränken der lokalen Anmeldung auf die Administration enden lokale Sitzungen anderer Konten, ihre Zugriffstokens gelten höchstens noch 30 Tage.
- Einladungs-Tokens stehen nicht mehr in Adressen von Anfragen. Beim Abmelden, auch durch Untätigkeit, entfernt der Browser gemerkte Ansichten der Boards.
- **Betrieb:** Gotenberg läuft ohne Zugang nach außen, ClamAV in Kubernetes nur mit dem für Signaturen nötigen, der Test-Mailserver ist nur auf dem Rechner selbst erreichbar. Das Helm-Chart kann einschränken, wer die Anwendung erreicht (`networkPolicy.appFrom`) und über welche Ports ClamAV Signaturen holt (`networkPolicy.clamavPorts`).

### Behoben
- Das Anlegen eines Tickets überschreibt keine Änderungen mehr, die währenddessen an der Karte entstanden.
- Eine Karte bleibt mit ihrem Ticket verbunden, wenn sie in eine andere Art und zurück umgewandelt wird, auch nach einem Neustart.
- Duplizieren übernimmt auch Änderungen, die noch nicht gespeichert sind oder währenddessen entstehen. Lässt sich das Board gerade nicht speichern, entsteht statt einer veralteten Kopie eine Meldung.
- Gleichzeitiges Annehmen einer Einladung und Ändern von Teammitgliedern hält sich nicht mehr gegenseitig auf.

### Datenbank
- Migration 44: `users.disabled_by`, `reviews.restricted`, `board_trackers.aside` und `buried`. Meldungen zu nicht mehr vorhandenen Kommentaren entfallen. Schon gesperrte Konten gelten als von der Administration gesperrt, soweit das Sicherheitsprotokoll nichts anderes belegt.

## [4.55.0] – 2026-12-24

### Hinzugefügt
- **Rundgang mit Kamerabild:** Beim Aufzeichnen lässt sich das eigene Kamerabild mit aufnehmen, mit Vorschau vor dem Start. Beim Abspielen liegt es klein über dem Board, lässt sich verschieben und ausblenden. Standardmäßig aus, die Administration schaltet es unter „Zusammenarbeit“ frei.
- **Rundgang kürzen:** Anfang und Ende lassen sich nachträglich entfernen, durch die aufzeichnende Person oder den Besitzer. Das Weggeschnittene ist danach für niemanden mehr abrufbar. Aufnahmen in Ogg oder MP4 (einige Browser) lassen sich nicht kürzen.
- Wiedergabe von Rundgängen mit 0,75- bis 2-facher Geschwindigkeit.

### Geändert
- Scheitert das Speichern eines Rundgangs, geht die Aufnahme nicht mehr verloren: Sie lässt sich noch einmal senden, ohne doppelt zu entstehen, oder als Datei herunterladen.
- Liefert der Browser beim Aufzeichnen keinen Ton, fragt er nach, statt still ohne Ton zu speichern.
- Für Rundgänge mit Kamerabild muss der Webserver vor vibeboard Anfragen bis 100 MB erlauben (nginx: `client_max_body_size`). Die mitgelieferte Ingress-Vorlage ist angepasst.
- Tonspuren im Format WebM verpackt der Server neu. Springen beim Abspielen ist damit verlässlich.

### Sicherheit
- Die Kamera ist nur auf der Seite eines Boards freigegeben, nur nach dem Einschalten durch die Administration, und nie für eingebettete Inhalte oder Displays.
- Ton und Kamerabild von Rundgängen liefert der Server in Teilbereichen und prüft die Rechte bei jedem.
- Aufnahmen liest und verpackt ein eigener Prozess mit Grenzen für Zeit und Speicher. Als Tonspur nimmt der Server nur Dateien an, die ausschließlich Ton enthalten.

### Datenbank
- Migration 43: `board_recordings.cut_at`, `can_cut` und `client_key`. Unter Aufbewahrung bleibt beim Kürzen die Fassung davor zurück.

## [4.54.0] – 2026-12-24

### Hinzugefügt
- **KI-Funktionen:** Ausgewählte Inhalte zusammenfassen, Notizen nach Thema oder Stimmung gruppieren, Texte übersetzen, Diagramm oder Mindmap aus einer Beschreibung erzeugen und anpassen. Standardmäßig aus. Die Administration trägt unter „Anbindungen“ einen eigenen Dienst ein, mit OpenAI-kompatibler Chat-Schnittstelle oder Anthropic Messages API. Mit einem nachgebauten Dienst getestet, nicht mit echten.
- Vertraulichkeitsstufen können KI-Funktionen verbieten, Besitzer können sie je Board abschalten.

### Sicherheit
- Vor dem Senden zeigt ein Dialog, welche Texte an welchen Host gehen; nur genau diese gehen hinaus. Private und verborgene Inhalte, Namen aus Feldern für Personen, Dokumente, Dateien und Kommentare werden nie gesendet. Antworten prüft der Server streng, auf das Board kommen sie erst nach einem weiteren Klick.
- Den Schlüssel des Dienstes kennt nur der Server; mit `CREDENTIALS_KEY` liegt er verschlüsselt in der Datenbank.
- Lange Eingaben werden vor der Verarbeitung begrenzt.

### Datenbank
- Migration 42: `board_classes.no_ai` und `boards.ai_off`. Bestehende Stufen, die Links, Gäste oder Kopieren verbieten, verbieten nach dem Upgrade auch KI-Funktionen.

## [4.53.0] – 2026-12-24

### Hinzugefügt
- **Synchronisierte Kopien:** Ein Element, eine Auswahl oder ein Frame samt Inhalt erscheint auf demselben oder einem anderen Board und folgt dem Original. Die Kopie lässt sich verschieben, skalieren und löschen; geändert wird am Original. „Verbindung lösen“ macht daraus eigene Elemente.
- Öffentliche API: Typ `synced`, nur als Platzhalter ohne Verweis und Inhalt.

### Sicherheit
- Den Inhalt einer synchronisierten Kopie liefert der Server jeder Person einzeln und nur, solange sie das Original öffnen darf und es schon kennt. Alle anderen sehen einen Platzhalter, der nicht verrät, warum. Auf dem Zielboard ist nur ein Verweis gespeichert.

### Datenbank
- Migration 41: Tabelle `synced_areas` mit den Verweisen, ohne Inhalte.

## [4.52.0] – 2026-12-24

### Hinzugefügt
- **Arbeitsbereiche:** Zusammengehörige Boards liegen auf einer Übersichtsseite mit Beschreibung und frei geordneten Abschnitten. Personen und Teams bekommen dort eine Rolle (Ansehen, Kommentieren, Bearbeiten, Verwalten), die für alle enthaltenen Boards gilt. Bevor ein Board hineingelegt wird, steht da, wer dadurch Zugriff bekommt. Kommt später jemand dazu, erfahren es die Besitzer der Boards in der Glocke.
- Administration: Liste aller Arbeitsbereiche mit Verwaltenden, Mitgliedern und Boards.

### Geändert
- Startseite, Suche, Aufgabenübersicht, Aktivitätsfeed, Benachrichtigungen und die Boardliste der öffentlichen API berücksichtigen Boards aus Arbeitsbereichen.
- Die Einstellung, wer Teams anlegen darf, gilt auch für Arbeitsbereiche.

### Sicherheit
- Der Zugriff über einen Arbeitsbereich endet sofort, auch in offenen Fenstern, wenn eine Person, ein Team, ein Teammitglied oder ein Board herausgenommen wird.
- Endete ein Zugriff genau in dem Moment, in dem ein Fenster die Verbindung zum Board aufbaute, konnte sie mit den alten Rechten bestehen bleiben, bis sie abriss. Solche Verbindungen kommen jetzt nicht mehr zustande. Änderungen, die beim Entzug noch geprüft werden, übernimmt der Server nicht mehr.
- Aufbewahrungspflicht für eine Person: Boards, die sie nur über einen Arbeitsbereich benutzt, sind wie bei Teams nicht erfasst. Der Dialog weist darauf hin.

## [4.51.0] – 2026-12-24

### Hinzugefügt
- **Dokumente auf dem Board:** Längere formatierte Texte bis 80.000 Zeichen mit Überschriften, Listen (auch zum Abhaken), Zitaten, Code und Links. Auf dem Board liegt eine Karte mit Titel und Anfang, der Text öffnet sich in einer eigenen Ansicht mit Gliederung. Mehrere Personen können gleichzeitig schreiben; Änderungen anderer erscheinen nach dem Speichern.
- **Markdown:** Dokumente lassen sich als Markdown ausgeben, aus einer Markdown-Datei anlegen und über den Druckdialog als PDF speichern.
- Öffentliche API: Typ `doc`, mit `markdown` beim Anlegen und beim Abruf eines einzelnen Dokuments.

### Geändert
- Die Suche über alle Boards findet auch den Text von Dokumenten.
- Unter Aufbewahrung bleiben frühere Fassungen von Dokumenten nach derselben Regel wie bei Notizen.

### Behoben
- Notizen zum Board: Löschte oder ersetzte jemand etwas direkt neben einer gleichzeitigen fremden Eingabe, konnten Wörter verstümmelt werden. Zusammengeführt wird jetzt nach ganzen Wörtern.
- Enthielt ein Element Zeichen, die die Datenbank ablehnt, etwa in der Adresse eines Links, wurde es nicht gespeichert, obwohl „gespeichert“ angezeigt wurde. Solche Links lehnt der Server jetzt ab. Andere solche Zeichen entfernt er beim Speichern, und was sich trotzdem nicht speichern lässt, gilt als nicht gespeichert.

## [4.50.0] – 2026-12-24

### Hinzugefügt
- **Aufbewahrungspflicht:** Die Administration stellt einzelne Boards oder Personen unter Aufbewahrung. Solange sie gilt, wird dort nichts endgültig gelöscht; Gelöschtes verschwindet vom Board wie gewohnt und bleibt nur für einen Export erhalten. Auch der Stand zu Beginn wird festgehalten. Spätere Zwischenstände stehen nur in Versionen; von Notizen bleibt eine frühere Fassung, wenn sie geleert oder stark gekürzt werden, sonst höchstens alle zehn Minuten eine.
- **Export für Prüfungen:** Ein Board unter Aufbewahrung lässt sich als ZIP-Archiv mit Prüfsummen ausgeben, nach ausdrücklicher Bestätigung auch mit privaten und verborgenen Inhalten. Jeder Export steht im Sicherheitsprotokoll.
- Das Token einer Verbindung zu Jira oder Azure DevOps lässt sich ersetzen, ohne verbundene Boards zu lösen.
- `CREDENTIALS_KEY_OLD` für den Wechsel des Schlüssels.

### Geändert
- Rückfragen beim Löschen von Dateien und Aufzeichnungen sagen jetzt, dass sie danach für niemanden mehr abrufbar sind.
- Lässt sich ein Board im Papierkorb nicht löschen, hält das die übrigen beim automatischen Leeren nicht mehr auf.
- Ohne Docker ist Node.js ab 20.15 nötig.

### Sicherheit
- **Zugangsdaten zu anderen Diensten liegen verschlüsselt in der Datenbank**, sobald `CREDENTIALS_KEY` gesetzt ist: Mailserver, LDAP, Keycloak, Bildsuche, Jira und Azure DevOps, Webhooks. Vorhandene verschlüsselt der Start. Ohne Schlüssel läuft alles weiter wie bisher, die Administration zeigt einen Hinweis. Sicherungen von vorher enthalten sie weiter im Klartext: Wechsle die betroffenen Kennwörter nach der Umstellung.

## [4.49.0] – 2026-12-24

### Hinzugefügt
- **Dateien aus Nextcloud und WebDAV:** Eigenes Konto verbinden, Ordner ansehen und eine Datei als Kopie auf das Board legen. Die Server trägt die Administration unter „Anbindungen“ ein. Standardmäßig aus, braucht den neuen Schlüssel `CREDENTIALS_KEY`. Mit einem nachgebauten Server getestet.
- **Import aus Visio:** `.vsdx`-Dateien werden zu bearbeitbaren Formen, Texten und Verbindern, mehrere Seiten zu Frames. Ein Dialog nennt, was sich nicht übernehmen ließ. Mit nachgebauten Dateien getestet, nicht mit Dateien aus Visio selbst.

### Geändert
- Der Visio-Export kennzeichnet Notizen, Texte, Formen und Frames, damit der Import sie wiedererkennt.

### Sicherheit
- Zugangsdaten zu Nextcloud und WebDAV liegen verschlüsselt, der Schlüssel steht nicht in der Datenbank. Abrufe gehen nur an eingetragene Server und folgen keinen Weiterleitungen. Selbst erhaltene App-Kennwörter widerruft vibeboard, sobald es sie nicht mehr braucht.

## [4.48.0] – 2026-12-24

### Hinzugefügt
- **Board auf einem Display zeigen:** Das Gerät öffnet `/display` und zeigt einen Code, eine Person mit Besitzerrechten gibt ihn am Board ein. Das Display braucht kein Konto, zeigt nur dieses Board und nur das, was auch ein eingebettetes Board zeigen würde. Befristet auf höchstens 24 Stunden, jederzeit trennbar. Standardmäßig aus.
- **Standardansicht je Board:** Ein Board öffnet sich auf Wunsch mit Kanban, Zeitleiste, Matrix, Gliederung oder einem Frame, wahlweise im Fokusmodus nur mit diesem Inhalt. Der Fokus ist eine Anzeige und kein Zugriffsschutz.
- **Notizen zum Board:** Seitliches Feld für formatierten Text mit Verweisen auf Elemente, gemeinsam bearbeitbar und als PDF druckbar.

### Geändert
- Haben Besitzer eine Ansicht oder den Fokus als Standard festgelegt, können Bearbeitende die Startansicht nicht mehr ändern. Bestehende Startansichten gelten unverändert weiter.

### Sicherheit
- Code und Geheimnis eines Displays sind voneinander unabhängig und nur als Hash gespeichert. Die Kopplung endet, sobald die koppelnde Person ihre Besitzerrechte verliert, das Board archiviert oder gelöscht wird oder Vorgaben sie verbieten.

## [4.47.0] – 2026-12-24

### Hinzugefügt
- **Ton und Video auf dem Board:** MP4, WebM, MOV, MP3, M4A, OGG und WAV hochladen und per Doppelklick abspielen. Nichts startet von selbst und nichts wird umgewandelt: Was läuft, hängt vom Browser ab. Standardmäßig an, bis 25 MB je Datei.
- **Sprachnachrichten in Kommentaren:** Im Browser aufnehmen, anhören, senden. Das Mikrofon geht erst nach einem Klick an. Standardmäßig aus, nur für Personen mit Konto.
- **Vorlagen für ganze Bereiche:** Einen Ordner mit bis zu 30 Boards als eine Vorlage speichern, für sich oder ein Team, und alle auf einmal neu anlegen. Links zwischen den Boards führen zu den neuen.
- **Vorlagenpakete:** Eigene Vorlagen als Datei ausgeben und in einer anderen Installation einlesen.
- API: `voiceMessage` kennzeichnet Beiträge mit Sprachnachricht.

### Geändert
- Die Suche über alle Boards findet auch die Rückseiten von Wendekarten.
- Dateianhänge liefert der Server stückweise aus und braucht dafür weniger Arbeitsspeicher.
- Mehrere Dateien auf einmal lädt der Browser nacheinander hoch, zeigt den Fortschritt und wartet, wenn auf dem Server gerade kein Platz frei ist.
- Große Dateien dürfen beim Hochladen länger als 60 Sekunden brauchen, solange die Daten stetig ankommen.
- Bereichsvorlagen und Sprachnachrichten zählen zum Speicherkontingent.

### Sicherheit
- Rechte und Sichtbarkeit einer Aufnahme prüft der Server bei jedem Teilbereich neu, nicht nur beim Start der Wiedergabe.
- Vorlagenpakete gelten beim Einlesen als nicht vertrauenswürdig: Grenzen für Größe, Tiefe und Mengen, Prüfung jedes Elements und jedes Bildes samt Virenscan, in einem eigenen Prozess.

## [4.46.1] – 2026-12-24

### Sicherheit
- SVG-Dateien für eigene Formen: Mehrere eigens dafür gebaute Dateien zugleich konnten den Arbeitsspeicher eines Containers mit 1 GB aufbrauchen und den Server beenden (seit 4.42.0). Das Ergebnis ist jetzt schon während der Umwandlung begrenzt.

## [4.46.0] – 2026-12-23

### Hinzugefügt
- **Vertraulichkeitsstufen für Boards:** Die Administration legt Stufen mit Name, Farbe, Rangfolge und Standard fest. Jede kann Link-Freigaben, Gäste und das Kopieren unterbinden, auch bei schon bestehenden Freigaben. Die Stufe steht am Board und in der Übersicht, mit Filter. Kopien erben sie, importierte und aus Vorlagen angelegte Boards erhalten den Standard. Ohne angelegte Stufe ist die Funktion aus.
- **Externe Teammitglieder:** Neue Rolle im Team. Externe arbeiten auf den Boards des Teams mit, sehen andere Externe aber weder in Listen noch in Vorschlägen und laden auf Teamboards niemanden ein. Beiträge tragen weiterhin Namen.
- **Neuigkeiten je Board:** Zeitleiste mit Anlage, neuen Mitgliedern, Prüfungen, wichtigen Ereignissen und eigenen Statusmeldungen, zum Abonnieren und als PDF zum Drucken.
- **Aktivitätsfeed auf der Startseite** mit neuen Boards, Statusmeldungen und laufenden Sitzungen auf Boards, zu denen man gehört. Standardmäßig aus, nur mit Tagen statt Uhrzeiten. Im Profil kann man sich herausnehmen.
- API: `classification` nennt die Vertraulichkeitsstufe eines Boards.

### Geändert
- Rollenwechsel in Teams stehen im Sicherheitsprotokoll. Ungültige Rollen lehnt der Server ab, statt sie als einfaches Mitglied zu speichern.

### Behoben
- Änderungen im Teilen-Dialog, während er noch lud, konnten Abschnitte doppelt und mit altem Stand anzeigen.

### Sicherheit
- „Meine Aufgaben“ zeigte Zugewiesenes in verborgenen Bereichen, wenn es nur über ein anderes Element dorthin gehörte und das Board gerade niemand geöffnet hatte. Aufgabenliste und Suche wenden jetzt auch dann dieselben Regeln an wie das geöffnete Board.
- Die Glocke zeigt Meldungen zu einem Board samt Auszug nur noch, solange die Person Zugriff darauf hat und das Board nicht im Papierkorb liegt.

## [4.45.0] – 2026-12-23

### Hinzugefügt
- **Wendekarten:** Notizen mit Vorder- und Rückseite, umgedreht für alle. Auf Wunsch dürfen das auch Personen, die nur kommentieren.
- **Punkte zum Aufkleben** beim Sticker-Werkzeug. Sie wandern mit dem Element und lassen sich je Element und Farbe auszählen.
- **Zustimmungsskala:** Alle nehmen zu einer Aussage auf einer Skala Stellung. Bis zum Ergebnis ist nur die Zahl der Stimmen zu sehen, danach nur die Verteilung. Ein Ergebnis gibt es ab 3 Stimmen.
- **Am Bildschirmrand anheften:** Elemente bleiben als Miniatur sichtbar, ein Klick springt zum Original. Gilt nur für dich in diesem Browser.
- **Gliederung im Panel „Frames“:** Frames in Frames sind Unterabschnitte zum Einklappen, mit Suche, Filter und Mehrfachauswahl.
- **Wiedergabe der Versionen** als Zeitraffer mit 1- bis 4-facher Geschwindigkeit. Elemente aus einem alten Stand lassen sich in das heutige Board kopieren.
- API: `backText` und `flipped` an Notizen, Elementart `scale` (ohne Stimmen und Ergebnis).

### Behoben
- Der PowerPoint-Export ließ Beschriftungen von Linien weg.
- Wechselte jemand den Zustand eines Stickers, konnte das gleichzeitige Änderungen anderer an diesem Sticker überschreiben.
- Große Änderungspakete auf Boards mit sehr vielen Elementen belasten den Server deutlich weniger.

### Sicherheit
- Alte Stände zeigen in der Wiedergabe nichts, was die Person heute nicht sehen darf. Einzelstimmen einer Skala verlassen den Server nicht und werden mit dem Ergebnis gelöscht.
- Kommentare, Klebepunkte und Linien, die über mehrere Glieder an etwas Verborgenem hängen, sind jetzt immer mit verborgen. Bisher hing das von der Reihenfolge auf dem Board ab.
- Über einer offenen Skala sehen andere weder Mauszeiger noch Auswahl, und die Zahl der Stimmen kommt verzögert. So lässt sich nicht ablesen, wer wie abstimmt.

## [4.44.0] – 2026-12-23

### Hinzugefügt
- **BPMN-Export:** Auswahl, Frames oder das ganze Board als BPMN-2.0-Datei mit Diagrammteil. Was BPMN nicht ausdrücken kann, nennt ein Dialog.
- **Diagramme aus PlantUML:** Sequenz-, Klassen-, Aktivitäts-, Zustands-, Komponenten- und Use-Case-Diagramme werden zu bearbeitbaren Formen. Übersprungenes steht mit Zeilennummer unter der Vorschau.
- **Formenpaket „Wireframe (Oberflächen)“:** Fenster, Telefon, Knopf, Eingabefeld, Auswahl, Reiter, Tabelle und weitere Bausteine für Skizzen von Oberflächen.
- **Farbschemata für Frames:** Acht Schemata färben einen Frame mit seinen Notizen, Formen, Texten und Linien. Eine Vorschau zeigt das Ergebnis, „Rückgängig“ nimmt alles in einem Schritt zurück.

### Geändert
- Die Vorlage „Prozessmodell (BPMN): Störung“ nutzt die Formen Pool und Lane. Boards, die schon daraus entstanden sind, bleiben unverändert.
- „Diagramm aus Text“ begrenzt die Textlänge und die Zahl der Schritte und Teilnehmenden je Diagramm.

### Behoben
- Beschriftungen von Linien waren unlesbar, wenn die Linienfarbe dem Feld der Beschriftung glich, zum Beispiel im dunklen Design auf einem weißen Frame. Sie erscheinen dann schwarz oder weiß, lesbare bleiben unverändert.

## [4.43.0] – 2026-12-23

### Hinzugefügt
- **Karten gruppieren:** Die Zeitleiste zeigt Gruppen, Kanban bildet Spalten nach Status, Zuständigen, Priorität oder Kartenfeldern und auf Wunsch Zeilen nach einem zweiten Merkmal.
- **Karten filtern** in allen Kartenansichten: Suchtext, nur offene, Werte jedes Merkmals.
- **Matrix:** Karten in Zeilen und Spalten nach zwei Merkmalen, zum Beispiel Team und Sprint. Ziehen ändert beide Werte, leere Zeilen und Spalten lassen sich ausblenden.
- **Organigramm** aus eingerücktem Text oder einer CSV-Datei. Es ordnet sich von selbst und lässt sich wie eine Mindmap umbauen und einklappen.

### Geändert
- Die Kartenansichten zeichnen auf großen Boards zunächst einen Teil der Karten, „Weitere anzeigen“ holt den Rest. Gezählt werden immer alle.
- Beginn und Fälligkeit von Karten müssen echte Tage von 1900 bis 2199 sein, auch über die API. Vorhandene Werte bleiben stehen. Namen von Zuständigen haben höchstens 200 Zeichen.
- Übernimmt der Server einen Kartenwert nicht, weil er nicht mehr zum Feld passt, sagt das eine Meldung.
- Während jemand eine Karte zieht, wartet die Ansicht mit Änderungen anderer. Bisher konnte die gezogene Karte dabei verschwinden.

### Behoben
- Die Linie für heute stand in der Zeitleiste je nach Uhrzeit und Zeitzone einen Tag daneben.
- Eine vertippte Jahreszahl macht die Zeitleiste nicht mehr unbrauchbar: Sie zeigt höchstens rund zehn Jahre und nennt Karten außerhalb.

## [4.42.0] – 2026-12-23

### Hinzugefügt
- **Einzelne Frames exportieren:** Ausgewählte Frames als PDF (eine Seite je Frame) oder als PNG (eine Datei je Frame).
- **Überschriften:** Textfelder lassen sich als Überschrift 1 bis 5 kennzeichnen. Gliederung, Bildschirmleser, SVG, PowerPoint und die Lesezeichen im PDF nutzen das. Texte ohne Kennzeichnung gelten wie bisher ab Schriftgröße 28 als Überschrift.
- **Rahmen je Tabellenzelle:** Farbe und Strichart für Zellen, Zeilen, Spalten oder die ganze Tabelle, auch in allen Exporten.
- **Eigene Formen:** Personen und Teams laden eigene SVG-Zeichnungen hoch. Auf dem Board liegt eine Kopie als Bild. Die Administration kann das abschalten.
- **Voreinstellungen für Stift, Marker, Notiz, Form und Text**, am Konto gespeichert, dazu eine Schriftgröße für neue Elemente.
- **Schrift einpassen:** Auch Textfelder kennen die Schriftgröße „Auto“.
- **Layout-Bausteine:** neun fertig gruppierte Anordnungen zum Einfügen.
- **Verbindungen als Liste** mit Strg+. am gewählten Element, mit Sprung zum Gegenstück, auch für Bildschirmleser und beim bloßen Ansehen.
- **Bildsuche** bei Pixabay. Von Haus aus aus; sie braucht einen eigenen Schlüssel der Administration. Die Anfragen stellt der Server, auf dem Board liegt eine Kopie.
- API: `headingLevel` an Texten.

### Geändert
- Umschalt beim Ziehen an einer Ecke skaliert auch die Schrift von Formen und Notizen.

### Behoben
- Beim Löschen eines Kontos durch die Administration steht der Eintrag im Sicherheitsprotokoll auch dann, wenn das anschließende Auffrischen offener Prüfungen scheitert.

### Sicherheit
- **SVG-Dateien für Formenpakete** laufen jetzt durch den Virenscanner wie jede andere hochgeladene Datei. Bei den Paketen der Administration fehlte das seit 4.19.0; bereinigt wurden sie auch bisher.
- Die Bereinigung von SVG-Dateien läuft in einem eigenen Thread mit Grenzen für Zeit und Speicher. Eine absichtlich aufwendige Datei konnte den Server vorher lange aufhalten.

## [4.41.0] – 2026-12-23

### Hinzugefügt
- **Reaktionen auf Kommentare:** Emojis an jedem einzelnen Beitrag. Beim Schreiben machen Kürzel wie `:herz` ein Emoji daraus, auch im Board-Chat.
- **Labels für Kommentare:** Der Besitzer legt Namen und Farben fest, danach lassen sich Kommentare damit kennzeichnen und filtern.
- **@Alle** in Kommentaren erreicht alle Konten mit Zugriff in der Glocke. Nur für Personen, die das Board bearbeiten dürfen, und nur wenige Male pro Stunde.
- **Entscheidungen kennzeichnen und Threads einklappen:** Eingeklappt bleiben der erste Beitrag und die letzte Entscheidung sichtbar.
- **Kommentare anheften und als ungelesen merken**, beides nur für einen selbst.
- **@Name in Notizen, Texten und Formen** benachrichtigt die Person, sobald der Text zur Ruhe kommt.
- **Folgen über Boards hinweg:** Wechselt die Person, der man folgt, das Board, geht es dort weiter, wenn man das andere Board schon kennt und öffnen darf. Einzelne Personen lassen sich zu sich holen.
- **Prüfungen:** „Mit Änderungen annehmen“ mit Notiz, auf Wunsch Sperre des Inhalts bis zur Entscheidung, wenn mindestens eine andere Person prüft, einmalige Erinnerung nach Ablauf der Frist und die genehmigte Fassung eines Frames als PDF. Gesperrt und im PDF ist, was zur Prüfung gehört: Elemente mit dem Mittelpunkt im Frame und Verbinder mit beiden Enden darin. Was nur hineinragt, gehört nicht dazu.
- **Profilbild und Kurzbeschreibung.** Zu sehen für Konten, die ein Board teilen und dort mindestens kommentieren dürfen. Die Administration kann beides entfernen.

### Geändert
- API: Auch Elemente in einer gesperrten Prüfung antworten beim Ändern mit `409 locked`.
- Beim erneuten Vorlegen einer Prüfung lässt sich eine neue Frist setzen; eine verstrichene entfällt.

## [4.40.0] – 2026-12-23

### Hinzugefügt
- **Mehrere Boards gemeinsam ordnen:** In der Übersicht auswählen und gesammelt verschieben, einem Team zuordnen, als Favorit oder mit Schlagwörtern markieren, als ZIP herunterladen, archivieren oder in den Papierkorb legen. Fehlt bei einem Board das Recht, ändert sich erst einmal nichts, und der Dialog nennt es. Vor dem Zuordnen zu einem Team steht da, wer danach Zugriff hat.
- **Listenansicht und Sortierung nach letztem Besuch.** Die Wahl bleibt am Konto gespeichert.
- **Beschreibung, Symbol und Status** für Boards, in der Übersicht nach Status filterbar. Auch Frames können einen Status tragen.
- **QR-Code** für Board-, Gast- und Vorlagenlink im Teilen-Dialog, im Browser erzeugt.
- **Mehrere Mitglieder gemeinsam** umstellen oder entfernen.
- **Ordner samt Boards duplizieren.**
- **Vorlagen:** Sprache als Filter, Schlagwörter, große Vorschau, Angaben nachträglich ändern. Die Administration kann zentrale Vorlagen hervorheben.
- **Vorlagenlink:** Wer ein Konto hat, legt sich darüber nach einer Bestätigung eine eigene Kopie des Boards an, ohne Zugriff auf das Original. Befristet, widerrufbar und von Haus aus abgeschaltet.
- **Warnung vor fremden Links:** Vor dem Öffnen steht das echte Ziel. Von Haus aus aus, durch die Administration einschaltbar oder erzwingbar.
- API: `description`, `icon` und `status` am Board (nur lesen), `status` an Frames.

### Behoben
- Nach dem Ende des Inkognito-Modus blieb die Rückfrage zum Löschen mit Namen manchmal aus, wenn die letzte Bestätigung des Servers erst nach der Wartezeit kam. Ebenso konnte die Anzeige „speichert“ stehen bleiben.
- Die JSON-Datei vom Board enthält jetzt auch Beschreibung und Symbol. Der Import auf ein leeres Board übernimmt sie.
- Ändern zwei Personen gleichzeitig dasselbe und blockieren sich dabei, kommt die Bitte, es noch einmal zu versuchen, statt eines Serverfehlers.

### Sicherheit
- **Einbettungen:** Während einer laufenden Moderation konnten Inhalte verborgener Bereiche in eine Einbettung gelangen. Was öffentlich sichtbar ist, hängt jetzt nicht mehr von der Moderation ab, und als Moderierende lassen sich nur Personen mit Zugriff auf das Board eintragen. Wer Boards mit verborgenen Bereichen einbettet, sollte aktualisieren.
- Wird jemandem der Zugriff entzogen, enden offene Verbindungen sofort, auch wenn das anschließende Aufräumen scheitert. Das gilt für Mitglieder, Teams, Gäste und gesperrte Konten.
- Wer nicht zu einem Team gehört, erfährt nicht mehr, ob es das Team oder einen seiner Ordner gibt.
- Beschreibungen, Vorlagentexte, Schlagwörter von Boards und Bezeichnungen von Einbettungen nehmen keine unsichtbaren Füllzeichen, Zeichen zum Ändern der Schreibrichtung oder übermäßig gestapelten Akzente mehr an.

## [4.39.0] – 2026-12-23

### Hinzugefügt
- **Präsentation übergeben:** Die vortragende Person gibt die Steuerung an eine andere anwesende weiter, das Publikum folgt ohne Unterbrechung.
- **Bereich hervorheben:** Alles außerhalb eines Frames oder Bereichs wird für alle abgedunkelt. Jede Person kann das für sich aufheben.
- **Abstimmungen eingrenzen:** auf einen Frame und auf Elementarten, wahlweise mit Frist.
- **„Ich bin fertig“ bei Abstimmungen**, mit Anzeige der Zahl und auf Wunsch automatischem Ende, sobald alle Anwesenden fertig sind.
- **Zustimmen oder ablehnen** als zweite Abstimmungsart, beendete Abstimmungen wieder öffnen, Ergebnis als Bild speichern, Abstimmen mit der Tastatur (+ und −).
- **Interaktive Sticker:** Ein Klick wechselt zwischen festgelegten Zuständen, auf Wunsch auch für Personen, die nur kommentieren dürfen.
- **Notizstapel:** Teilnehmende ziehen einzelne Notizen in vorgegebener Farbe und Größe ab.
- **Inkognito-Modus:** Niemand sieht, wer da ist oder von wem neue Beiträge und Änderungen stammen, wahlweise nur während einer Abstimmung. Er endet spätestens nach der beim Start gewählten Zeit (30 Minuten bis 8 Stunden) und lässt sich verlängern. Der Dialog nennt auch die Grenzen, etwa gegenüber der Administration.
- **Musik zum Timer**, im Browser erzeugt, je Person stummschaltbar.
- **Töne**, wenn andere etwas anlegen oder löschen (Einstellungen, von Haus aus aus).
- **Nur mit Stift zeichnen:** Der Finger verschiebt und wählt (Einstellungen, von Haus aus aus).
- API: `stack` an Notizen, `states` und `tapByCommenters` an Stickern.

### Sicherheit
- Während einer Abstimmung schickt der Server fremde Stimmen nicht mehr an die Browser. Bisher waren sie nur ausgeblendet. Auch das Ergebnis enthält keine Kennungen anderer Personen mehr.
- Timer und Abstimmungen übernehmen nur noch bekannte Felder.
- Die Kennung einer Verbindung bildet jetzt der Server je Person. Eine fremde lässt sich weder erfragen noch vorab besetzen.
- Kennungen einzelner Eingabeschritte gehen nur noch an die Person, von der sie stammen. Sie enthalten keine Uhrzeit und keinen Zähler mehr.
- Über die API angelegte Elemente haben dieselbe Form der Kennung wie im Browser angelegte. Der Server liefert alle Elemente mit derselben Reihenfolge der Felder aus.

### Behoben
- Das Umwandeln eines Elements in eine Stiftzeichnung fehlte im Aktivitätsverlauf.

## [4.38.0] – 2026-12-23

### Hinzugefügt
- **Hintergrundfarbe des Boards:** Im Boardmenü lässt sich eine Farbe für alle festlegen. Raster, Titel und automatische Farben passen sich an. Exporte, Präsentation, Einbettung, Vorschaubild und Kopien zeigen sie ebenfalls.
- **Umwandeln:** Notizen, Formen und Texte lassen sich ineinander umwandeln, auch mehrere zugleich, und zu Frames machen. Was dabei verloren ginge, steht vorher in einer Rückfrage. Wer gerade darin schreibt, verliert seine Eingabe nicht.
- **Form in Linie einfügen:** Ein Klick mit dem Werkzeug „Form“ auf eine Linie teilt sie und setzt die Form dazwischen. Stil, Knickpunkte und Beschriftung bleiben.
- **Lasso-Auswahl** (Q): Gewählt ist, was zu mindestens 90 % umfahren wurde.
- **Bereich vergrößern** (Z): Aufgezogener Bereich füllt die Ansicht, auch für Ansehende.
- **Inhalt leeren:** Text, Schlagwörter, Zuständige, Termine und Reaktionen mehrerer Elemente gezielt entfernen.
- **Eckenradius:** Rechtecke bekommen stufenlos runde Ecken, auch in PowerPoint, Visio und der API (`cornerRadius`).
- **Notizen quadratisch oder rechteckig**, für neue und vorhandene, dazu „Alle auf gleiche Größe“.
- **Gerade Striche:** Mit Umschalt zeichnen Stift und Marker gerade.
- **Weitere Frame-Formate:** Letter, Tablet, Desktop und freie Größe.

### Geändert
- Wird im privaten Modus eine leere Notiz oder Form erstmals beschrieben und zugleich umgewandelt, ist auch dieser Beitrag privat.
- Einbettungen und PowerPoint zeigen den Hintergrund von Textfeldern.
- Die API nennt die Hintergrundfarbe eines Boards (`background`, nur lesen).

### Behoben
- Beim Ansehen beendet Esc auch den Laser.
- Doppelklicks mit dem Laser öffnen keinen Editor mehr.

### Sicherheit
- Aus privaten Beiträgen lassen sich keine Frames machen.

## [4.37.0] – 2026-12-23

### Hinzugefügt
- **Bilder gestalten:** Rahmen mit Farbe, Stärke und Deckkraft, runde Ecken und Zuschnitt als Kreis, auch für mehrere Bilder zugleich. PNG, PDF, SVG, PowerPoint, Visio, Einbettungen und die API nehmen das mit.
- **Bild ersetzen:** Der neue Inhalt kommt an dieselbe Stelle, in gleicher Breite. Rahmen, Verbinder, Kommentare und Bildbeschreibung bleiben.
- **Ausschnitt als Kopie:** Im Dialog „Bild zuschneiden“ lässt sich der gewählte Bereich als eigenes Bild herausziehen, das Original bleibt.
- **Rest des Bildes entfernen:** Zuschneiden blendet den Rest auf Wunsch nicht nur aus, sondern entfernt ihn aus den Bilddaten (PNG, JPEG, WebP).
- **Originalgröße:** Bilder lassen sich auf 100, 150, 200, 300 % oder einen freien Wert ihrer Originalgröße bringen. „@2x“ und „@3x“ im Dateinamen werden beim Einfügen beachtet.
- **Weitere Bildformate:** BMP und, soweit der Browser sie lesen kann, AVIF, HEIC und TIFF. Der Browser wandelt sie in PNG oder JPEG um.
- **Über Webadresse einfügen:** Der Server lädt ein Bild oder Dokument von einer öffentlichen Adresse. Die Administration schaltet das ein; Standard: aus.
- **Dateien auf diesem Board:** Eine Liste zeigt Name, Größe, Herkunft und Fundstellen aller Dateien, mit Herunterladen, Springen und Löschen.

### Geändert
- „Format übertragen“ gilt auch für Bilder (Rahmen, runde Ecken, Deckkraft).
- Wird ein transparentes Bild als JPEG gespeichert, ist der Hintergrund weiß statt schwarz. WebP mit Transparenz bleibt beim Verkleinern durchsichtig.
- Kleine Änderungen an großen Elementen (etwa ein Bild verschieben) übertragen nur noch die geänderten Felder an die Verbundenen, nicht mehr das ganze Bild.
- Beim Wiederherstellen und Kopieren einer Version erscheinen Dateien, die es nicht mehr gibt, gleich als „nicht verfügbar“.

### Behoben
- Bilder, die nicht im eigenen Seitenverhältnis lagen, verzerrten sich beim Zuschneiden.

### Sicherheit
- Der Abruf fremder Adressen nutzt denselben Schutz wie die Linkvorschau: interne Netze sind gesperrt, jede Weiterleitung wird neu geprüft, alle Fehlschläge sehen gleich aus. Dazu kommen Grenzen für Größe, Zeit und Anzahl, die Typprüfung am Inhalt und der Virenscan.
- Die Liste der Dateien nennt nichts aus privaten Elementen und verborgenen Bereichen, auch nicht als Zahl.
- Elemente verweisen nur noch auf Dateien, die die Person auf diesem Board sehen darf, auch bei nachträglichen Änderungen.
- Der Dialog zum Einbetten weist darauf hin, dass zugeschnittene Bilder vollständig ausgeliefert werden.

## [4.36.0] – 2026-12-23

### Hinzugefügt
- **Teams nach E-Mail-Domain:** Die Administration ordnet einem Team Domains zu. Wer eine bestätigte Adresse dieser Domain hat, ist ab der nächsten Anmeldung einfaches Mitglied. Unterdomains zählen nicht mit, öffentliche Mailanbieter brauchen eine ausdrückliche Bestätigung.
- **Einladungslink für Teams:** Team-Verwaltende erzeugen befristete, widerrufbare Links mit einer Höchstzahl an Beitritten. Beigetreten wird erst nach Anmeldung und Bestätigung. Die Administration schaltet die Funktion ein; Standard: aus.
- **Eigenes Erscheinungsbild:** Logo, Farbe der Kopfzeile, Willkommenstext auf der Boardübersicht und ein eigener Hilfe-Link.
- **Abmeldung nach Untätigkeit:** Die Administration legt eine kurze Leerlaufzeit fest. Vor der Abmeldung erscheint eine Warnung, und noch nicht gespeicherte Änderungen bleiben verdeckt im Tab, bis sich dieselbe Person wieder anmeldet. Standard: aus.

### Geändert
- Wer aus einem Team ausgeschieden ist, kommt über eine Domain nicht von selbst zurück. Von anderen Entfernte brauchen eine persönliche Einladung.
- Entfernt die Team-Verwaltung eine Person, verfällt auch deren noch offene Einladung in dieses Team.
- Sehr helle oder sehr dunkle Akzentfarben erhalten an Knöpfen einen Rand, wenn sie sich sonst kaum vom Hintergrund abheben.
- Datenbank: Migration 30 legt die Tabellen `team_domains`, `team_left` und `team_links` und die Spalte `sessions.active_at` an.

### Behoben
- Die Übersicht sprang beim Öffnen manchmal vom zuletzt gewählten Team oder Ordner auf „Alle Boards“.
- Wartende Änderungen gingen unter falschem Namen hinaus, wenn sich im selben Browser eine andere Person mit Bearbeitungsrecht anmeldete. Der Tab verdeckt sie jetzt und sendet sie erst, wenn die erste Person wieder angemeldet ist.
- „Automatisch anordnen“ und „In den Bahnen anordnen“ taten seit 4.33.0 nichts mehr. Gesperrte Elemente, auch auf gesperrten Ebenen, bleiben dabei stehen.

### Sicherheit
- Die Leerlaufzeit setzt der Server durch. Automatische Abrufe verlängern sie nicht, nur gemeldete Eingaben der Person. Eine gehaltene Taste zählt nicht. Endet eine Sitzung so, leitet auch die Anmeldeseite nicht von selbst zum Anmeldedienst weiter.
- Ein offenes Board nennt bei jeder Anfrage, für wen es geladen wurde. Ist inzwischen jemand anderes angemeldet, lehnt der Server ab.
- Team-Links sind nur als Hash gespeichert, und die Kennung steht in der Adresse hinter `#`, gelangt also nicht in Zugriffsprotokolle. Verliert die erstellende Person das Recht, das Team zu verwalten, werden ihre Links endgültig widerrufen, auch bei einer Sperre.

## [4.35.0] – 2026-12-23

### Hinzugefügt
- **Feldtypen in Tabellen:** Jede Spalte kann als Zahl, Währung, Prozent, Fortschrittsbalken, Datum, Auswahl oder Person erscheinen, mit Summe, Mittel und Anzahl unter der Spalte und bis zu fünf Bedingungen, die Zellen farbig hervorheben. Gespeichert bleibt immer der getippte Text; der Typ steuert nur Anzeige, Berechnung und Kennzeichnung unpassender Zellen.
- **Boards einbetten:** Besitzer zeigen ein Board oder einen einzelnen Frame auf anderen Seiten, nur zum Ansehen, befristbar und jederzeit widerrufbar. Die Administration schaltet es ein und nennt die erlaubten Seiten. Standard: aus.
- **Konferenz zum Board:** Besitzer hinterlegen eine Adresse oder erzeugen einen Raum mit zufälligem Namen auf einem Server, den die Administration einträgt. Sie öffnet sich in einem neuen Tab. Standard: aus.
- Die öffentliche API nennt bei Tabellen die Typen der Spalten (`columnTypes`, nur lesen).

### Geändert
- Datenbank: Migration 29 legt die Tabelle `board_embeds` und die Spalte `boards.conference` an.

### Behoben
- Der Server konnte abstürzen, wenn eine Tabelle eine unzulässig große Zeilen- oder Spaltenzahl trug. Tabellen haben jetzt überall höchstens 200 Zeilen und 50 Spalten, auch schon gespeicherte. Inhalt größerer importierter Tabellen bleibt erhalten und rückt beim Löschen von Zeilen oder Spalten nach.
- Elemente mit extrem weit entfernter Lage ließen den Browser hängen.

### Sicherheit
- Einbettungen haben einen eigenen Weg ohne Sitzung und Cookies: Der Server liefert dort nur ausdrücklich freigegebene Felder. Alle anderen Seiten lassen sich weiterhin in keinen Rahmen setzen.

## [4.34.0] – 2026-12-23

### Hinzugefügt
- **Aktivitäten in Schnellumfragen:** Wortwolke, Skala, gemeinsame Rangfolge, Quiz mit richtiger Antwort und 2×2-Matrix. Alle antworten anonym; die Lösung eines Quiz verlässt den Server erst mit dem Auflösen.
- **Ergebnis aufs Board:** Aufgelöste Umfragen und Aktivitäten lassen sich als bearbeitbarer Frame einfügen.
- **Schriftarten:** Notizen, Formen, Texte und Karten gibt es auch mit Serifen oder in Schreibmaschinenschrift, in allen Exporten und in der öffentlichen API (`font`).
- **Export als Visio-Zeichnung:** „Als Visio-Zeichnung“ legt das ganze Board auf ein Blatt. Notizen, Texte, Frames, Tabellen, Linien und die meisten Formen bleiben bearbeitbar, alles andere kommt als Bild. Geprüft in LibreOffice Draw, nicht in Visio selbst.

### Behoben
- PowerPoint-Dateien mit den in XML verbotenen Zeichen U+FFFE und U+FFFF im Text ließen sich nicht öffnen.

## [4.33.0] – 2026-12-23

### Hinzugefügt
- **Eigene Kartenfelder:** Jedes Board kann eigene Felder für Karten festlegen (Text, Zahl, Datum, Auswahl), ordnen und auf der Karte ein- und ausblenden. Kanban gruppiert wahlweise nach einem Auswahlfeld. Suche, CSV-Export und -Import, JSON-Datei und API kennen die Felder.
- **Ebenen:** Das Panel „Ebenen“ im Boardmenü legt benannte Ebenen an, ordnet, sperrt und löscht sie. Ausblenden gilt nur für die eigene Ansicht und ist kein Zugriffsschutz. Beim Löschen einer Ebene wandern ihre Inhalte in die Grundebene.
- **Gruppenarbeit in Frames:** „Moderieren“ verteilt die Anwesenden zufällig oder von Hand auf Frames. Jede Person springt zu ihrem Frame, auf Wunsch bleibt die Ansicht dort. Wer später kommt, wird zugeteilt; am Ende kehren alle zu ihrer vorigen Ansicht zurück.

### Geändert
- Datenbank: Migration 28 nimmt die Werte der Kartenfelder in den durchsuchbaren Text auf.

### Sicherheit
- Zustände des Boards wie Timer, Abstimmung, Umfrage oder Besprechung verteilt der Server je Anfrage nur noch einmal, Reaktionen je Element ebenso. Vorher ließ sich mit wenigen Kilobyte sehr viel Datenverkehr und Speicherbedarf auslösen. Je Anfrage nimmt er höchstens 200 solcher Änderungen an.

## [4.32.0] – 2026-12-23

### Hinzugefügt
- **Linkvorschau:** Eine eingefügte Webadresse wird zu einer Karte mit Titel, Beschreibung, Seitenname und Bild, wenn die Administration das unter „Zusammenarbeit“ einschaltet (Vorgabe: aus). Der Server ruft dann jede einzeln eingefügte Adresse auf. Eigene Netze mit öffentlichen Adressen sperrt `BLOCKED_NETWORKS`. Ohne Vorschau bleibt die Adresse wie bisher ein Text.
- **Eingebettete Inhalte:** Inhalte von Hosts, die die Administration erlaubt (Vorgabe: keine), lassen sich direkt auf dem Board öffnen, zum Beispiel Videos. Sie laden erst nach einem Klick.
- Die öffentliche API kennt den neuen Elementtyp `link`.

### Sicherheit
- Linkvorschauen erreichen nie interne Netze, auch nicht, wenn interne Webhook-Ziele erlaubt sind. Rahmen lassen sich nur von erlaubten Hosts und nur auf der Board-Seite laden.

## [4.31.0] – 2026-12-22

### Hinzugefügt
- **Weitere Diagramme aus Text:** „Diagramm aus Text“ zeichnet auch Zustandsdiagramme, Klassendiagramme und Datenmodelle (ER) in Mermaid-Schreibweise.
- **Barrierefreiheit prüfen:** Das Boardmenü findet schwer lesbare Farben, Bilder und Dateien ohne Bildbeschreibung sowie Frames ohne eindeutigen Titel. Kontraste lassen sich einzeln oder alle auf einmal beheben.
- **Speicherkontingent je Konto:** Die Administration begrenzt, wie viel Speicher die Dateien, Kommentarbilder und Aufzeichnungen eines Kontos zusammen belegen (Vorgabe: unbegrenzt). Das Profil zeigt den eigenen Stand.

### Geändert
- Dateien in kopierten Boards zählen für das Konto, dem die Kopie gehört.

## [4.30.0] – 2026-12-22

### Hinzugefügt
- **Radierer für Teile eines Strichs:** Der Radierer entfernt wahlweise ganze Striche (wie bisher) oder nur, was er berührt, in vier Größen. Striche unter einer deckenden Notiz, Karte oder Form bleiben beim teilweisen Radieren stehen.
- **Mindmaps anordnen:** „Mindmap anordnen“ am gewählten Knoten ordnet die ganze Mindmap nach beiden Seiten, nach rechts oder nach unten; neue Knoten folgen dieser Richtung. Mit „Immer automatisch anordnen“ bleibt sie auch beim Anlegen, Ziehen, Löschen und Einklappen geordnet.
- **Mit der Tastatur von Element zu Element:** Strg+Pfeiltaste wählt den Nachbarn, Alt+Bild↓ und Alt+Bild↑ gehen in Leserichtung weiter, Alt+Enter und Alt+Umschalt+Enter in einen Frame hinein und wieder hinaus, Alt+I nennt den Inhalt des Boards. Das geht auch, wenn du das Board nur ansehen darfst.

### Geändert
- Die Ansage für Bildschirmleser nennt bei einem gewählten Element auch seinen Frame.

## [4.29.0] – 2026-12-22

### Hinzugefügt
- **Mitbesitzer:** Der Besitzer ernennt im Teilen-Dialog Mitglieder zu Mitbesitzern. Sie verwalten Freigaben, Mitglieder, Team, Gastlinks und Archiv wie er. Löschen, den Besitz übertragen und Mitbesitzer ernennen oder entfernen kann weiterhin nur der Besitzer selbst. Zugriffsanfragen erreichen auch Mitbesitzer.
- **Freigaberegeln:** Unter „Administration → Zusammenarbeit“ lassen sich die höchste Stufe für Link-Freigaben, eine Frist für ungenutzte Link-Freigaben und die vorgeschlagene Rolle beim Einladen festlegen. Strengere Vorgaben gelten sofort auch für bestehende Freigaben.
- **Sprechernotizen:** Notizen je Frame über das Kontextmenü, lesbar nur für Personen, die das Board bearbeiten dürfen. Beim Präsentieren zeigt ein eigenes Vortragsfenster Notizen, nächste Folie und Zeit, zum Beispiel auf einem zweiten Bildschirm.

### Geändert
- Wird ein Konto gelöscht, gehen seine Boards an den Mitbesitzer, der am längsten Mitglied ist, falls es einen gibt.
- Migration 27: Rolle „Mitbesitzer“, Zeitpunkt der letzten Nutzung einer Link-Freigabe, Tabelle für Sprechernotizen. Bestehende Freigaben gelten mit dem Update als gerade genutzt; ohne neue Einstellungen ändert sich an ihnen nichts.

## [4.28.1] – 2026-12-22

Ergebnis einer Sicherheitsprüfung der gesamten Anwendung. Ein Update wird empfohlen.

### Sicherheit
- **Jira und Azure DevOps:** Welche Tickets auf ein Board kommen, legt nur noch die Administration fest. Bisher konnte jede Person mit Bearbeiten-Recht auf einem Board eine eigene Abfrage hinterlegen und so alles lesen und ändern, was der Zugang der Verbindung erlaubt. Verknüpfungen, die nicht von der Administration stammen, ruhen nach dem Update, bis sie unter „Administration → Anbindungen“ freigegeben werden (Migration 26). Dort stehen jetzt alle verknüpften Boards.
- **Konten:** E-Mail-Adresse ändern und Zwei-Faktor-Anmeldung einrichten verlangen das Kennwort oder eine frische Anmeldung. Die Bestätigung einer Registrierung verlangt das dabei gewählte Kennwort. Neue Adresse oder neues Kennwort entwerten offene Links, und die bisherige Adresse wird schon beim Antrag benachrichtigt.
- **SCIM:** Übernimmt der Abgleich ein unbestätigtes Konto, gelten dessen Kennwort und Sitzungen nicht weiter.
- **Private Beiträge:** Eine Version mit privaten Beiträgen anderer stellt nur der Besitzer wieder her. Nach dem Aufdecken ist zwischendurch Gelöschtes nicht mehr abrufbar.
- **Retro-Zusammenfassung:** Wer nur über einen Link bearbeitet, kann sie nicht mehr verschicken.
- **Überlastung:** Kleinere Grenzen für Anfragen, Stimmen und Signale; Verbindungen, die nichts abholen, werden getrennt; Übersetzen und SVG-Prüfung bleiben bei ungewöhnlichen Eingaben schnell; Webhooks haben ein Gesamtzeitlimit.
- **Zwischenspeicher:** Der Browser zeigt Dateien und Vorschaubilder nur noch nach Rückfrage beim Server. Nach dem Abmelden sind sie nicht mehr abrufbar.
- Elemente aus Dateien und Zwischenablage prüft der Browser vor dem Zeichnen. Interne Netzadressen sieht nur noch die Administration.

### Geändert
- Fehlversuche bei der Anmeldung zählen je Konto und Adresse, bei IPv6 je Netz (/64). Fremde Fehlversuche sperren ein Konto damit nicht mehr sofort.
- `docker-compose.yml` kennt eine optionale Obergrenze für den Arbeitsspeicher (`APP_MEMORY_LIMIT`).

## [4.28.0] – 2026-12-22

### Hinzugefügt
- **Mehrere Zuständige je Karte:** Bis zu drei Personen, aus dem Board gewählt oder als Name eingetragen. Alle sehen die Karte unter „Meine Aufgaben“ und „Mir zugewiesen“.
- **Tabellenzellen verbinden und trennen:** Mehrere Zellen auswählen und im Menü der Tabelle „Zellen verbinden“ wählen. Inhalte aller Zellen bleiben erhalten; Einfügen und Löschen von Zeilen und Spalten, Kopieren sowie PowerPoint-Import und -Export berücksichtigen verbundene Zellen.
- **Board-Änderungen abonnieren (Migration 25):** Unter „Aktivität“ lässt sich je Board einschalten, dass die Glocke über Änderungen anderer informiert, gebündelt und nur, während man nicht im Board ist. Wie oft dazu E-Mails kommen, steht im Profil (stündlich, täglich, nie). Auch als Ereignis für den eigenen Webhook.
- **Öffentliche API:** neues Feld `coAssignees` an Karten und `mergedCells` an Tabellen.

### Geändert
- Im CSV-Export stehen mehrere Zuständige mit Semikolon getrennt, der Karten-Import liest sie so wieder ein.

## [4.27.0] – 2026-12-22

### Hinzugefügt
- **Suche in Board-Inhalten (Migration 24):** Das Suchfeld der Übersicht findet jetzt auch Notizen, Texte, Karten, Tabellen und Kommentare in allen zugänglichen Boards und springt mit einem Klick zur Stelle.
- **Gelöschtes wiederherstellen:** Der Aktivitätsverlauf holt einzelne gelöschte Elemente samt ihren Verbindungen an die alte Stelle zurück, auch Tage später und wenn jemand anderes sie gelöscht hat.
- **Mindmap-Knoten umhängen:** Ein Knoten, der auf einen anderen gezogen wird, hängt danach samt seinem Ast dort. Mit gedrückter Strg-Taste bleibt es beim Verschieben.

### Geändert
- Die Aufbewahrungsfrist des Papierkorbs (Administration, Standard 30 Tage) gilt auch für gelöschte Elemente.
- Nach dem Update trägt der Server den Suchtext vorhandener Elemente im Hintergrund nach. Bis dahin findet die Suche in Board-Inhalten noch nicht alles; das Protokoll meldet, wenn es fertig ist.

## [4.26.0] – 2026-12-22

### Hinzugefügt
- **Bilder in Kommentaren:** Bis zu vier Bilder je Beitrag anhängen, über den Bild-Knopf, durch Einfügen oder Ziehen auf das Kommentarfenster. Ein Klick zeigt sie groß. Gäste können das erst, wenn die Administration es einschaltet.
- **Threads folgen:** Die Glocke im Kommentarfenster schaltet Benachrichtigungen für einen Thread ein oder aus, auch ohne selbst geschrieben zu haben. Im Kommentar-Panel lassen sich alle neuen Kommentare eines Boards abonnieren.
- **Öffentliche API:** neues Feld `imageCount` an den Beiträgen eines Kommentars.

## [4.25.0] – 2026-12-22

### Hinzugefügt
- **Tabelle aus Datei:** Excel- (.xlsx), OpenDocument- (.ods) und CSV-Dateien werden zu einer Tabelle auf dem Board, bei mehreren Blättern mit Auswahl.
- **Linienbrücken:** Auf Wunsch überspringen sich kreuzende Verbindungen mit einem kleinen Bogen (Einstellungen, für jede Person einzeln).
- **Unterscheiden ohne Farbe:** Auf Wunsch trägt jede Notiz ein Zeichen für ihre Farbe; die Farbauswahl zeigt es ebenfalls.
- **Abstimmungsergebnis weiterverwenden:** als CSV-Datei oder als Tabelle auf dem Board.
- **Notizen gruppieren:** außer nach Farbe jetzt auch nach Schlagwort und Autor.

### Geändert
- **Elementliste:** gegliedert nach Frames mit Überschriften, lange Texte stehen vollständig da.
- **Abstimmungsergebnis:** Gleich viele Stimmen ergeben denselben Platz.
- **Karten aus CSV:** Dateien in Windows-1252 und UTF-16 behalten ihre Umlaute, eine Trennzeichen-Zeile (`sep=;`) wird erkannt.

## [4.24.0] – 2026-12-22

### Hinzugefügt
- **Links an einzelnen Wörtern:** In Notizen, Texten und Formen lassen sich markierte Wörter mit einer Adresse verknüpfen. Beim Betrachten öffnet sie ein Klick, beim Bearbeiten Strg+Klick oder das Kontextmenü.
- **Formatiert einfügen:** Beim Schreiben eingefügter Text behält fett, kursiv, unterstrichen, durchgestrichen und Links, zwischen Texten in vibeboard auch Farbe und Textmarker.
- **PowerPoint:** Export und Import übernehmen die Formatierung einzelner Wörter samt Links.
- **Öffentliche API:** neues Feld `textRuns` an Notizen, Texten und Formen für die Formatierung einzelner Wörter.

### Behoben
- **PowerPoint-Export:** Kursive und durchgestrichene Formen verloren diese Formatierung.
- **PowerPoint-Import:** Ein einzelnes fettes oder farbiges Wort machte den ganzen Text fett oder farbig.

## [4.23.0] – 2026-12-22

### Hinzugefügt
- **Einzelne Wörter formatieren:** In Notizen, Texten und Formen lassen sich markierte Wörter fett, kursiv, unterstrichen, durchgestrichen oder farbig setzen, über die Leiste oder mit Strg+B, Strg+I und Strg+U. Ist nichts oder der ganze Text markiert, gilt die Formatierung wie bisher für das ganze Element. Geräte, die nur per Finger bedient werden, zeigen formatierte Wörter an und behalten sie beim Schreiben.
- **Textmarker:** Hintergrundfarbe für einzelne Wörter oder den ganzen Text.

### Geändert
- Wird ein ganzes Element fett, kursiv, unterstrichen, durchgestrichen oder in einer Schriftfarbe formatiert, gilt das auch für Wörter, die darin einzeln anders formatiert waren.

## [4.22.0] – 2026-12-22

### Hinzugefügt
- **Favoriten (Migration 21):** Boards für sich mit einem Stern markieren, an der Boardkarte oder im Boardmenü, mit eigener Ansicht in der Übersicht.
- **Board-Schlagwörter:** Bearbeitende versehen Boards mit bis zu 8 Schlagwörtern; die Übersicht filtert danach, auch zusammen mit Suche, Ansichten und Ordnern.
- **Boards archivieren:** Archivierte Boards sind für alle schreibgeschützt, auch für den Besitzer, und erscheinen nur noch in der Ansicht „Archiv“. Sie bleiben lesbar, exportierbar und kopierbar; der Besitzer holt sie jederzeit zurück.
- **Kennwort für Links (Migration 22):** Link-Freigabe und Gastlinks lassen sich zusätzlich mit einem Kennwort schützen. Mitglieder und Teams brauchen es nicht. Wird es geändert, verlieren alle, die nur über den Link hineinkamen, sofort den Zugang. Die Administration kann es für neue Links verlangen (Standard: aus).
- **Bearbeitende verwalten Teilnehmende:** Schalter des Besitzers im Teilen-Dialog (Standard: aus). Besitz, Link-Freigabe, Gastlinks, Team und Löschen bleiben beim Besitzer.
- **Kopieren und Exportieren einschränken:** je Board für alle mit Zugriff (Standard), nur Bearbeitende oder nur den Besitzer, auch für Lesezugriffe über die API. Das ist kein technischer Kopierschutz, weil der Browser die Inhalte zum Anzeigen erhält.

### Behoben
- **Gesperrte Knöpfe nach einem Fehler:** Schlug „Zugriff anfragen“, der Verbindungstest der Anmeldung oder der Import eines Formenpakets fehl, blieb der Knopf bis zum Neuladen der Seite gesperrt.

## [4.21.0] – 2026-12-22

### Hinzugefügt
- **Board-Chat (Migration 19):** dauerhafte Nachrichten je Board im Seitenpanel, mit Antworten, Reaktionen, @Erwähnungen und Zähler für Ungelesenes. Schreiben kann, wer kommentieren darf, auch Gäste. In der Administration abschaltbar (Standard: an). Betreiber sollten ihre Datenschutzerklärung ergänzen; die Vorlage ist aktualisiert.
- **Hand heben:** Alle Teilnehmenden, auch Betrachter und Gäste, können sich melden. Moderierende und Präsentierende sehen die Reihenfolge, Moderierende können Hände senken.
- **Öffentliche API (Migration 20):** Programme lesen und ändern Boards und Elemente unter `/api/v1` mit persönlichen Zugriffstokens, Kommentare lesen sie. Standardmäßig aus, einzuschalten unter Administration → Anbindungen. Kennwortwechsel, Kontosperre und „Alle Sitzungen beenden“ durch die Administration widerrufen alle Tokens. Anleitung: `docs/api.md`, Beschreibung: `docs/openapi.yaml`. Wer die API einschaltet, ergänzt die Datenschutzerklärung.
- **Ebenen schrittweise:** Bild↑ und Bild↓ setzen die Auswahl eine Ebene nach vorn oder hinten, bezogen auf die Elemente, die sie berührt.
- **Deckkraft** für Notizen, Formen, Texte, Bilder, Sticker und Stiftstriche, auch in Bild- und PowerPoint-Exporten.
- **Eigene Farben** merken (bis 30, je Browser) und Farben vom Bildschirm aufnehmen (Pipette, Browser auf Chromium-Basis).
- **Folien ausblenden:** Präsentation und PDF überspringen sie, PowerPoint erhält sie als ausgeblendete Folien.
- **CSV-Export** für Board, Auswahl und einzelne Tabellen, geschützt gegen eingeschleuste Formeln.
- **Als Bild oder Text kopieren:** Die Auswahl gelangt ohne Umweg über eine Datei in die Zwischenablage.
- **Startansicht:** Wer ein Board zum ersten Mal öffnet, beginnt an der festgelegten Stelle.
- **Interne Links:** Elemente verweisen auf Elemente oder Frames desselben Boards, mit Rückweg.

### Geändert
- Die Browsertests laufen in der CI auf sechs Jobs verteilt.

## [4.20.0] – 2026-12-22

### Hinzugefügt
- **Besitz übertragen:** Der Besitzer übergibt ein Board im Teilen-Dialog an ein Mitglied oder eine Person aus seinen Teams und bleibt selbst mit „Bearbeiten“ Mitglied; die neue Person wird benachrichtigt, Aktivitätsverlauf und Sicherheitsprotokoll halten den Wechsel fest.
- **Zugriff anfragen (Migration 18):** Wer angemeldet ein Board ohne Berechtigung öffnet, bittet den Besitzer um Zugriff (mit gewünschtem Recht und Nachricht); Betrachter und Kommentierende fragen im Board mehr Rechte an. Der Besitzer nimmt im Teilen-Dialog an oder lehnt ab. Board-Name und Besitzer bleiben Unberechtigten verborgen; offene Anfragen verfallen nach 30 Tagen. Abschaltbar in der Administration (Standard: an).
- **Suchen und Ersetzen:** Die Suche (Strg+F) beachtet auf Wunsch Groß-/Kleinschreibung und ganze Wörter, filtert nach Elementart und ersetzt einzeln oder alle Treffer in einem Rückgängig-Schritt. Ersetzt wird nur, was man bearbeiten darf; Formelzellen bleiben unberührt, gleichzeitiges Tippen anderer bleibt erhalten.
- **Einzeltasten-Kürzel abschaltbar** (WCAG 2.1.4) im Zahnrad-Menü oder in der Hilfe; die Einstellung gilt im Browser, auch für Gäste.
- **Bildbeschreibung (Alternativtext)** für Bilder und Dateien: im Kontextmenü bearbeitbar, für Bildschirmleser, in Elementliste, Suche, SVG- und PowerPoint-Export.
- **Listen im Text:** „- “, „* “ und „1. “ beginnen Aufzählungen bzw. nummerierte Listen in Notizen, Texten und Formen; Enter setzt fort, Tab/Umschalt+Tab ändert die Ebene (bis 3), Folgezeilen mit hängendem Einzug, auch im Export.
- **Elemente drehen:** Notizen, Formen, Texte, Bilder, Sticker und Stiftstriche per Dreh-Griff (Umschalt: 15°-Schritte), Kontextmenü (90°, zurücksetzen) oder Winkeleingabe. Verbinder docken am gedrehten Umriss an, Exporte und PowerPoint übernehmen die Drehung, PowerPoint- und draw.io-Import lesen sie ein.
- **Mindmap-Äste einklappen** per Knopf, Strg+. oder Kontextmenü; die Zahl zeigt die verborgenen Knoten. Der Zustand gilt für alle, eingeklappte Äste fehlen in Exporten, die Suche klappt sie bei Treffern auf.

### Geändert
- Administration: Beim Ändern des Besitzers bleibt die bisherige Person mit „Bearbeiten“ Mitglied, die neue wird benachrichtigt.
- Gäste mit „Beiträge“ dürfen eigene Notizen drehen.

## [4.19.1] – 2026-12-22

### Behoben
- **Echtzeit:** Wer im Long-Polling-Rückfall die Verbindung erneuerte und allein auf dem Board war, landete in einem Raum, den der Server nicht mehr kannte (Änderungen mit 409 abgelehnt). Ein beim Verbindungsaufbau abgebrochener Live-Stream blieb als „Geist“ online. Nach 403/404 meldete das Long-Polling weiter „verbunden“.
- **Änderungen während des Wiederherstellens** einer Version werden nach Datei- und Virenprüfung erneut abgewiesen, statt still verloren zu gehen.
- **Server-Stabilität:** Nicht lesbare statische Dateien beendeten den Server; Pfade mit Nullbyte ergaben 500; abgebrochene Webhook-Antworten blockierten alle weiteren Zustellungen; defekte Datenbankverbindungen gingen nach gescheitertem ROLLBACK zurück in den Pool; nach gescheitertem LDAP-StartTLS blieb die Verbindung offen.
- **Gastzugang:** Ein Gast, der einem ungültigen oder abgelaufenen zweiten Link beitreten wollte, verlor sein bisheriges Gastkonto.
- **Rechte:** Die Vorschau einer Datei ließ sich auch von Personen überschreiben, die die Datei nicht sehen dürfen.
- **Signale:** Größe auf 64 KB begrenzt; angezeigte Namen bei Herbeirufen, Führen und Reaktionen setzt jetzt der Server, sie lassen sich nicht mehr fälschen.
- **Eingaben:** Überlange Benutzer- und Symbolnummern sowie ungültige Aufzeichnungsdaten ergaben 500 statt 404 bzw. 400; SCIM meldet zu große Anfragen als 413 statt „Invalid JSON“.
- **Import/Export:** Textfarbe aus PowerPoint- und draw.io-Importen ging verloren; PowerPoint-Linien bekamen fälschlich Pfeile; fehlende Foliengröße oder Folie brach den ganzen Import ab; PowerPoint-Export mit eingefärbter Kopfzeile war ungültig.
- **Formeln:** Bereiche ab Zeile oder Spalte 0 (z. B. `=SUMME(A0:A2)`) ergeben jetzt `#REF!`.
- **Bedienung:** Enter beim Bestätigen einer Eingabemethode (z. B. Japanisch) schickte Kommentare, Cursor-Chat und Board-Namen zu früh ab; Fälligkeiten von Kommentar-Aufgaben und Vorlagen nutzten das UTC-Datum statt des lokalen; doppelt gestartete Wiedergaben und Aufnahmen von Rundgängen liefen parallel; Frames mit fehlerhaften Swimlane-Daten brachten die Darstellung zum Absturz.
- **Übersetzung:** „Verborgen“-Hinweis, Titel von Code-Blöcken in Vorlagen und der Standard-Dateiname waren immer deutsch; das Vorlagensymbol wird maskiert ausgegeben.

## [4.19.0] – 2026-11-03

### Hinzugefügt
- Fachsymbole als neue Pakete im Panel „Alle Formen“:
  - **Kubernetes:** die 39 Symbole des offiziellen Kubernetes Icons Set (Apache-2.0), farbig, ohne das Kubernetes-Logo.
  - **IT und Technik:** 1696 Symbole aus IBM Carbon (Apache-2.0) in elf Gruppen, darunter KI und maschinelles Lernen, Cloud und Infrastruktur, Daten, Sicherheit, Entwicklung, Geräte, Dateien, Finanzen und Bedienelemente. Ohne IBM-Produkte und fremde Marken.
  - **Elektrotechnik:** 81 Schaltzeichen nach IEC 60617, für vibeboard gezeichnet. Dazu gehören Leitungen, passive Bauelemente, Halbleiter, Quellen, Schalter und Schutzgeräte, Maschinen, Messgeräte und Logikgatter.
  - **Verfahrenstechnik:** 76 Symbole nach DIN EN ISO 10628-2, für vibeboard gezeichnet. Dazu gehören Pumpen und Verdichter, Behälter und Kolonnen, Wärmeübertrager, Trenn- und Fördertechnik, Armaturen, Rohrleitungsteile und PLT-Stellen.
- Eigene Formenpakete (Migration 17): Die Administration importiert unter „Design & Vorlagen“ SVG-Dateien oder ein ZIP-Archiv.
  - Die Symbol-Downloads von AWS, Azure und Google Cloud werden erkannt, mit Gruppen, lesbaren Namen und einer Größe je Symbol. Getestet mit den aktuellen Archiven: AWS 810 Symbole, Azure 712, Google Cloud 45.
  - Pakete lassen sich umbenennen, ergänzen und löschen. Sie erscheinen bei allen im Panel und lassen sich persönlich abwählen.
- `lib/svg-clean.js` bereinigt jede hochgeladene SVG-Datei streng auf dem Server. Gespeichert wird nur eine geprüfte Baumstruktur; der Browser baut daraus mit derselben Liste erlaubter Elemente das Bild. `npm run test:svg` prüft das mit Angriffsmustern, mit der Archiv-Erkennung und mit allen mitgelieferten Sätzen und läuft in der CI.
- `npm run build:symbols` erzeugt die Fachsymboldateien aus den Quellen. Im Betrieb läuft dieser Schritt nicht.
- „Formen verwalten“ nennt bei jedem Symbolpaket Herkunft und Lizenz.

### Geändert
- Symbolpakete außer den Allgemeinen Symbolen starten im Panel zugeklappt und laden erst beim Aufklappen oder Suchen. Kleine Sätze zeigen ihre Untergruppen gleich offen.
- Symbole bieten nur die passenden Regler:
  - Liniensymbole: Linienfarbe und Linienstärke.
  - Flächensymbole: die Symbolfarbe.
  - Farbige Symbole: keine Farbwahl.
- Der Server erkennt Symbolnamen aller Sätze (`ti-`, `cb-`, `kc-`, `el-`, `pi-`, `cu-`) und entfernt mitgeschickte Zeichnungen auch unter den Feldern `nodes`, `body` und `vb`.
- Der ZIP-Leser im Browser kann für den Import größere Archive öffnen und liest nur die benötigten Dateien.

### Sicherheit
- `@xmldom/xmldom` 0.9.12 (Dependabot): Die SVG-Bereinigung nutzt dessen neue Fehlerschnittstelle, die SAML-Auswertung bleibt unverändert.
- Hochgeladene Symbole kommen nie als Datei aufs Board. Entfernt werden Skripte, Ereignisse, Links, Bilder, eingebettetes HTML, Animationen, externe Verweise und Stilregeln mit `url()`. Dateien mit XML-Entitäten werden abgelehnt.

## [4.18.0] – 2026-11-02

### Hinzugefügt
- Formenkatalog auf 146 Formen erweitert: mehr Grundformen, Flussdiagramm nach ISO 5807, BPMN mit Ereignisarten, Aufgabentypen, Pool und Lane, UML mit Lebenslinie, Aktivierung und Fragment, dazu ERD, Data Flow, Value Stream und Bausteine für Architekturdiagramme.
- Panel „Alle Formen“ links, erreichbar aus dem Formen-Menü und der Befehlssuche: Suche mit Synonymen und Tippfehlertoleranz, klappbare Gruppen, „Zuletzt verwendet“, Ablegen per Ziehen, Tastatur und Handy.
- „Formen verwalten“: Pakete je Person ein- und ausblenden, im Konto gespeichert (Migration 16). Die Administration legt unter „Design & Vorlagen“ fest, welche Pakete verfügbar sind.
- Allgemeine Symbole: 4711 Liniensymbole aus Tabler Icons (MIT, Version 3.50.0) als Paket im Panel, in 14 Untergruppen und seitenweise angezeigt. Die Suche findet Formen und Symbole zusammen, mit einer gepflegten deutschen Liste für über 600 Motive, englisch über die Stichwörter des Satzes, häufige Motive auch auf Spanisch und Französisch. Die Symboldatei (1,2 MB, gepackt 0,27 MB) kommt erst beim Öffnen des Panels oder mit dem ersten Symbol auf dem Board.
- Symbole auf dem Board: Linienfarbe, Linienstärke, Beschriftung unter dem Symbol, Andockpunkte, Vorlagen, Kopien und Format übertragen. SVG, PNG, PDF und PPTX warten auf die Daten und zeigen die Symbole richtig.
- `npm run build:icons` erzeugt die Symboldatei neu, wenn `@tabler/icons` aktualisiert wird. Im Betrieb läuft dieser Schritt nicht.

### Geändert
- Das Formen-Menü zeigt nur noch zuletzt verwendete Formen, Grundformen und „Alle Formen“. „Form ändern“ gliedert die übrigen Pakete in Untermenüs.
- PowerPoint-Export: Mehr Formen bleiben bearbeitbar. Eine Beschriftung unter einer Form, die als Bild exportiert wird, wird nicht mehr abgeschnitten.
- draw.io-Import: Flussdiagramm-Formen und weitere Formen werden abgebildet; `step` wird zum Chevron statt zur Pille.
- Der Server begrenzt Formnamen auf Buchstaben, Ziffern, `_` und `-`. Unbekannte, harmlose Namen bleiben erhalten und erscheinen als Rechteck.
- Die Befehlssuche findet „Alle Formen“ auch über das Wort „Symbole“. Einzelne Symbole stehen dort bewusst nicht.

### Behoben
- Fremde Cursor in gedrehtem Text (Pool, Lane) standen falsch: Sie lagen längs der Zeile statt quer dazu und waren kaum zu sehen.

## [4.17.0] – 2026-11-02

### Hinzugefügt
- Ansicht verschieben mit gedrückter rechter Maustaste, auch über Elementen. Rechtsklick und mittlere Maustaste funktionieren wie bisher.
- Webhooks für Prüfungen: Angefordert, genehmigt und abgelehnt lassen sich im eigenen Webhook abonnieren.

### Geändert
- Das Mausrad zoomt immer, das Wischen auf dem Trackpad verschiebt weiter. Die Einstellung lässt sich umkehren.
- Grenzen für Workshops: SSO-Anmeldungen 600 je Adresse in 10 Minuten, Team-Einladungen 150 je Stunde.

### Behoben
- Ein Schreibfehler auf einer abgerissenen Verbindung konnte den ganzen Server beenden, ohne vorher zu speichern. Solche Fehler treffen jetzt nur noch diese Verbindung. Bei jedem anderen schweren Fehler speichert der Server zuerst.
- Tooltips ohne Tastenkürzel zeigten „null“. Dasselbe konnte im Timer für Betrachter, auf der Gastseite, im Einstieg und im Teilen-Dialog auftreten. `npm run check:dom` verhindert das jetzt dauerhaft.
- Rückgängig einer gelöschten anonymen Notiz nach einem Neustart zeigte einen Namen. Der Server merkt sich anonyme Löschungen jetzt dauerhaft (Migration 15).

## [4.16.0] – 2026-11-01

Überarbeitete Bedienung nach der Prüfung von Abläufen und Auffindbarkeit.

### Geändert
- Die Kontextleiste bleibt beim Tippen sichtbar und verdeckt den Editor nicht. Format, Farbe, Größe, Ausrichtung und Link lassen sich ändern, ohne die Eingabe zu beenden; Fokus und Einfügestelle bleiben. Kommentar, Sperren, Mehr und Löschen beenden die Eingabe zuerst.
- Die Tastenkürzel-Übersicht liegt jetzt in der Hilfe, hat ein Suchfeld und zeigt Häufiges zuerst.
- Kopfzeile neu geordnet: Boardmenü neben dem Namen (Exportieren, Importieren, Als Vorlage speichern, Verlauf, Aktivität, Elementliste, Board duplizieren, In Ordner verschieben, Board löschen), Knopf „Moderieren“ für Timer, Abstimmung, Retro, Privater Modus, Moderation, Schätzrunde, Umfrage, Zufallsauswahl, Redereihenfolge und Aufzeichnung, beschriftete Knöpfe „Teilen“ und „Präsentieren“. „Vorlagen“ steht nur noch in der Werkzeugleiste.
- Was in Kopfzeile oder Werkzeugleiste nicht passt, wandert ins Menü „Mehr“. Keine Leiste scrollt mehr oder blendet Funktionen ersatzlos aus, Retro und Filter sind nicht mehr im Zahnrad versteckt.
- Der eigene Avatar ist überall das Kontomenü, auch für Gäste. Das Zahnrad enthält nur noch Ansicht und Bearbeitung; Tastenkürzel, Impressum und Datenschutz stehen im Kontomenü.
- Was eine Rolle nicht kann, erscheint nicht mehr, auch nicht ausgegraut.
- Einheitliche Begriffe in allen vier Sprachen: „Prüfung“ statt „Freigabe“ im Sinn von Genehmigung (mit „Genehmigen“ und „Genehmigt“), „Notiz“ statt Sticky Note und Haftnotiz, „Zeitleiste“ statt Zeitstrahl, „Bild oder Datei einfügen“, Taste H „Ansicht verschieben“, „Linie“, „Marker“, „Laser“. Der Teilen-Dialog meldet „Zugriff geändert“, die Administration zeigt die Spalte „Zugriff“.
- Kontextleiste verschlankt: sichtbar sind nur Farbe, Text, Link, Kommentar, Sperren, Mehr und Löschen. Mehrere Regler öffnen eine Zusatzzeile, Retro-Knöpfe stehen nur bei laufender Retro in der Leiste, „B×H“ heißt „Position und Größe“ und steht im Menü „Mehr“. Farb-Emojis sind durch Symbole ersetzt.
- „Mehr“ und Rechtsklickmenü sind gleich gegliedert: Bearbeiten, Aktionen, Anordnen, Format, Größe, Sperren, Zusammenarbeit, Exportieren. Menüs können jetzt Untermenüs haben.
- Werkzeugleiste nach Häufigkeit geordnet, Vorlagen ganz oben.
- Exportieren und Importieren sind getrennt. „Als PDF“ heißt „PDF drucken (Text markierbar)“, „Datei importieren“ heißt „Inhalte aus Datei importieren“, „Datei anhängen“ heißt „Datei als Anhang einfügen“.
- Wer ein Board selbst löscht, landet ohne zusätzliche Meldung auf der Startseite.

### Hinzugefügt
- Auswahlmodus für Touch: „Mehrere auswählen“ neben den Auswahlwerkzeugen, Tippen nimmt Elemente auf oder heraus, Ziehen auf leerer Fläche zieht einen Rahmen auf. Der Retro-Schritt „Gruppieren“ lässt sich damit am Handy erledigen. Auf Geräten mit Maus gibt es den Schalter nicht.
- Handy: Retro-Leiste, Abstimmung, privater Modus und Moderationsbanner lassen sich einklappen und sind für Teilnehmende zunächst eingeklappt. Sie stapeln sich ohne Überlappung, Meldungen stehen oben statt über den Leisten.
- PDF-Datei ohne Druckdialog: je Frame eine Seite in Reihenfolge und Größe des Frames, Folientitel als Lesezeichen, ohne Frames das ganze Board auf einer Seite. Die Seiten sind Bilder, deshalb bleibt „PDF drucken (Text markierbar)“ als zweiter Eintrag.
- Schätzrunde mit Warteschlange: mehrere Karten oder „Alle ohne Schätzung“, Fortschritt für alle, „Nächste Karte“, und nach dem Übernehmen geht es von selbst weiter.
- „Blockiert durch“ im Kartendialog, angezeigt in Kanban und Zeitleiste, dort mit Pfeilen. Der Server verhindert Selbstbezüge und Kreise.
- Schnelleingabe für Karten: Der Titel entsteht direkt auf der Karte, auch beim gemeinsamen Tippen. In der Kanban-Ansicht hat jede Spalte ein „+“ mit Titelfeld und im Kopf die Summe der Story Points.
- Gaststufe „Beiträge“ für Gastlinks: Gäste legen eigene Notizen an, ändern und löschen nur diese, kommentieren und stimmen ab. Abschaltbar, Standard aus, mit einer Höchstzahl je Gast (Standard 50). Der Server prüft jede Operation und führt das Eigentum selbst.
- „Meine Aufgaben“ zeigt im Bereich „Zu prüfen“ offene Prüfungen mit Direktsprung ins Panel.
- Jede Runde einer Prüfung bleibt mit Begründungen erhalten. „Erneut vorlegen“ nimmt einen Hinweis an, das Panel zeigt die früheren Runden.
- Präsentieren für alle: Beim Start fragt ein Dialog, ob alle mitkommen sollen. Das Publikum folgt den Folien automatisch in einer reduzierten Ansicht, wer später kommt, wird mitgenommen, und „Selbst umsehen“ und „Wieder folgen“ geben die Wahl. Offene Eingaben, Dialoge und laufendes Ziehen gehen vor. Die Präsentation endet für alle, wenn sie beendet wird oder die präsentierende Person geht.
- Strg+B, Strg+I und Strg+U: beim Tippen für das ganze Element oder die Zelle, sonst für die Auswahl. Einzelne Wörter lassen sich weiterhin nicht formatieren.
- Hilfe-Knopf unten links mit „Erste Schritte“, Kurzanleitung und Tastenkürzeln, auch über die Befehlssuche. Ein einmaliger Tipp erklärt beim ersten Zoomen oder Ziehen auf leerer Fläche das Bewegen.
- Strg+Umschalt+Pfeil hoch und runter für ganz nach vorn und ganz nach hinten, das geht auch auf deutscher Tastatur.
- Taste B für die Tabelle und Taste D für den Code-Block, beide in der Kürzelübersicht.
- Eigene Tooltips mit Name und Kürzel in Kopfzeile und Werkzeugleiste, nach kurzer Verzögerung und auch bei Tastaturfokus.
- Farbfelder nennen Farbnamen statt Hexwerten.
- „Als Vorlage speichern“ auch im Vorlagen-Dialog. „Format mehrfach übertragen“ im Menü „Mehr“.
- Schätzrunde ohne ausgewählte Karte: Das Menü fragt nach der Karte.
- Die Befehlssuche findet auch, was in Menüs oder hinter „Mehr“ liegt.

### Behoben
- PowerPoint: Der Frame-Titel steht als echtes Titelfeld auf der Folie.
- „PDF drucken“ erzeugte Bilder der Seiten, jetzt bleibt der Text markierbar.
- Wer ein Board selbst löscht, landete manchmal wieder auf der gelöschten Seite, weil die abgebrochene Verbindung ein Neuladen auslöste.
- SVG- und JSON-Export melden das Ergebnis, ein leeres Board meldet „Nichts zu exportieren“. PNG meldet auch den Abschluss.
- Benachrichtigungen zu Prüfungen öffnen das Panel beim richtigen Element und nennen Ergebnis und Name. Die leere Glocke erwähnt Prüfungen.
- Meldungen zu Prüfungen erscheinen nicht mehr, wenn das Board im Papierkorb liegt oder das Element nicht mehr sichtbar ist.
- Ein Kartentitel aus dem Dialog erreicht den Server auch bei offener Schnelleingabe.
- Rückgängig von „Karte und Blockierer gelöscht“ verliert den Bezug nicht mehr, wenn die Karte zuerst ankommt.
- „PDF drucken“ schreibt je Seite nur deren Bilder ins Dokument und wartet wirklich, bis sie geladen sind.
- Die Glocke lädt für Meldungen zu Prüfungen nur noch Boards mit verborgenem Bereich.
- Die Leiste des Publikums wird nur noch bei einer Änderung neu gebaut, ein Klick auf „Selbst umsehen“ geht beim Warten nicht verloren.
- Tooltips bleiben nicht mehr stehen, wenn der Knopf ersetzt wird oder der Zeiger das Fenster verlässt.
- Esc im Titelfeld der Kanban-Spalte schließt nur das Feld.
- Keine Meldung „Schätzrunde gestartet“ mehr, wenn die erste Karte einer Warteschlange gelöscht wird.
- Das Menü der Schätzrunde und „Alle ohne Schätzung“ ordnen Karten in Leserichtung, statt in der Folge, die die Datenbank liefert.
- Gast der Stufe „Beiträge“ ist nicht mehr als zuständig für Kommentare wählbar, weil er sie nicht erledigen darf.

### Sicherheit
- Schriftgröße für alle Elemente auf 1 bis 128 begrenzt, die Darstellung fängt Ausreißer aus älteren Daten ab. Text wächst beim Ziehen an der Ecke höchstens bis 128.
- Wer nicht bearbeiten darf, kann neue Notizen und Kommentare nur unter eigenen, vom Server geprüften Kennungen anlegen. Gelöschte Kennungen anderer samt Verbindern, Ankern und Prüfungen lassen sich so nicht übernehmen, auch nicht nach einem Neustart. Neue Tabelle `server_secrets`.
- Prüfungen eines nachträglich verborgenen Frames sind für Teilnehmende nicht mehr sichtbar, entscheidbar oder neu vorlegbar.
- Gäste bekommen Eingabeschritte nur noch für eigene Notizen, Änderungen an eigenen Notizen sind gedrosselt.
- Ablehnungen fremder privater Notizen erreichen den Browser des Gastes.

## [4.15.0] – 2026-11-01

Korrekturen aus der Prüfung des Zusammenspiels, der Bedienung und der Lesbarkeit, dazu ein Lasttest.

### Sicherheit
- Wird der Link eines Boards eingeschränkt, verlieren auch Mitglieder sofort das höhere Recht, das sie nur über den Link hatten. Bisher behielten offene Verbindungen ihre Schreibrechte.
- Der Verlauf zeigt keine Beschriftungen von Verbindern aus verborgenen Bereichen mehr.
- Tabellen lassen sich nicht mehr in verborgene Bereiche schieben. Kommentare an verborgenen Elementen sind mit verborgen.
- Gastlinks von Boards im Papierkorb gelten nicht mehr.
- Der zweite Faktor hat eine eigene Grenze je Konto, weil die Anmeldung nur noch Fehlversuche zählt. Rollen in der Personenliste sehen nur Bearbeitende. Die Meldung „Board geteilt“ ist je Person begrenzt.
- Wer im privaten Modus eine bisher leere Notiz beschreibt, schreibt privat. Bisher machte das Text und Namen sofort sichtbar; auch der erste Buchstabe erreicht nun niemanden. Das gilt ebenso für leere Texte, Formen, Code-Blöcke und Karten, die Retro-Vorlagen legen solche an.
- Eine Boardkopie oder Versionskopie enthält keine Verbinder zu fremden privaten oder verborgenen Elementen mehr, deren Beschriftung sonst mitkam.
- Eine laufende Retro und eine laufende Abstimmung steuert der Server nur noch für die startende Person, Besitzer und Moderierende. Bisher konnten alle Bearbeitenden sie für alle weiterschalten oder beenden. Sind alle Leitenden gegangen, dürfen Bearbeitende übernehmen.

### Behoben
- Rückgängig nimmt keine fremden Änderungen mehr mit, die während der eigenen Geste eintrafen.
- Offline getippter Text geht nicht mehr verloren, wenn das Element inzwischen gelöscht wurde.
- „Bleiben“ im Rückfragedialog beim Neuladen hinterlässt keinen toten Tab mehr.
- Führt die Moderation die Ansicht, springt ein gerade gezogenes Element nicht mehr weg.
- Rückgängig einer fremden Löschung behält Autorschaft und Reaktionen.
- Am anonymen Beitrag steht kein Name mehr, auch wenn der Modus beim Tippen wechselt. Eine wiederhergestellte Version bleibt anonym.
- Widerrufene Gäste landen auf der Erklärseite statt bei der Anmeldung.
- Dunkles Design: Automatischer Text auf hellen Formen, Notizen, Karten und Tabellen ist lesbar, die Farbe folgt der obersten Fläche darunter. Das gilt auch für Formen ohne Füllung. Frame-Titel erreichen 4,5:1.
- Sperren ändert die Ebene nicht mehr, und alle sehen sofort dieselbe Reihenfolge. Unter den Inhalten liegen nur noch Flächen aus Vorlagen.
- Strg+] und Strg+[ verschieben keine gesperrten Elemente mehr.
- Neue Frames rutschen in Vorlagen-Boards nicht mehr an Stelle 1. Titel-Nummern sind eindeutig, eine Frame-Kopie steht direkt hinter dem Original. „+ Frame“ im Panel legt Frames nicht mehr aufeinander.
- Einpassen und „Alles anzeigen“ lassen die festen Leisten frei.
- Handy: Die Kontextleiste überdeckt das Seitenpanel nicht mehr. Der Fokusring im Suchfeld des Vorlagendialogs ist vollständig sichtbar.
- Meldungen liegen nicht mehr über dem Abstimmungsbanner.
- Tastenkürzel: Spalten überlappen nicht mehr, doppelte Einträge sind zusammengelegt.
- Mindmap: Neue Knoten überlappen keine Nachbaräste mehr. Tiefer liegende Äste rücken nach unten, nur so weit wie nötig, ein leer verworfener Knoten stellt die alten Lagen wieder her.
- Kanban: Eine volle Spalte wächst nach unten, ihr Frame mit, statt Karten aufeinanderzustapeln. Die Ansicht zeigt die Spalten in der Reihenfolge des Boards, fremde Status dahinter. „Neue Spalte“ legt auf Boards mit Spalten eine echte Spalte an, sonst steht sie als vorläufig da.
- Karten: Neue Karten übernehmen den Status ihrer Spalte, der Titel ist beim Öffnen markiert, eine unverändert abgebrochene neue Karte verschwindet ohne Eintrag im Verlauf. Der Status im Dialog bietet die Spalten an, gleicht die Schreibweise an und nimmt die Karte auf dem Board mit.
- Tab: Notizen füllen Spalten und Frames zeilenweise und verlassen sie erst, wenn wirklich kein Platz ist. Ohne Rahmen bricht die Reihe nach fünf Notizen um.
- Griffpunkte: Esc auf einer leeren neuen Notiz entfernt sie samt Linie, die Ansicht folgt der neuen Notiz.
- Bilder und Dateien ohne gewählten Zielpunkt suchen freien Platz, wie Vorlagen. Enter mit Werkzeug und Einfügen legen nichts mehr deckungsgleich ab.
- Ein Verbinder, von dem nur ein Ende mitkopiert wurde, kommt auch in einem anderen Board an, das andere Ende ist frei.
- Verschiebt jemand einen Frame, wandern fremde private Beiträge darin mit, ohne dass etwas von ihnen sichtbar wird.
- Suche und Elementliste folgen dem Board, auch bei fremden Änderungen. Ein inzwischen gelöschtes Element wird gemeldet statt ausgewählt.
- Wird ein Kommentar gelöscht, während man antwortet, zeigt das Fenster einen Hinweis und behält den Entwurf zum Kopieren.
- Helles Design: Automatischer Text auf dunklen Formen ist lesbar, die Farbe folgt wie im dunklen Design der obersten Fläche.
- „1 Folie exportiert“ und „1 Stimme“ stehen in der Einzahl. In der Befehlssuche stehen Klammerzusätze nicht mehr in der Kürzelspalte.
- Long-Polling: „reload“ und „deleted“ gehen nicht mehr verloren, wenn der Kanal zwischen zwei Abfragen endet.
- Verborgene Bereiche: Wandert ein Element über die Grenze, folgen seine Verbinder sofort, nicht erst nach dem Neuladen.
- Touch: Eine Stimme lässt sich über das Minus an der eigenen Stimme zurücknehmen, langes Drücken zählt nicht mehr als weitere Stimme.
- Das Kontextmenü lässt sich mit der Tastatur bedienen, Pfeiltasten verschieben nicht mehr das Element dahinter. Menütaste und Umschalt+F10 öffnen es.
- Im anonymen Sammeln stehen keine Namen mehr an den Mauszeigern.

### Geändert
- Automatische Textfarbe auf Füllungen: Es gewinnt die Farbe mit dem höheren Kontrast, auch im PowerPoint-Export. Mindmap-Äste geben keine weiße Schrift mehr vor.
- Präsentationsleiste: Voll sichtbar beim Start und nach Aktivität, tritt erst nach 3 Sekunden Ruhe zurück, nicht bei Fokus und nicht auf Touch-Geräten. Zurück und Weiter sind an den Enden deaktiviert.
- Grenzwerte für Workshops: Bei der Anmeldung zählen nur Fehlversuche (je Konto und je Adresse), der Gastbeitritt zählt je Gastlink (300 in 10 Minuten) und je Adresse nur Fehlversuche, Einladungen sind auf 150 je Stunde angehoben. Die Meldung nennt die Wartezeit in Minuten.
- Einladungen erscheinen immer in der Glocke („hat ein Board mit dir geteilt“). Ohne Mailserver entfällt das E-Mail-Häkchen, und die Meldung sagt, dass der Link selbst weitergegeben werden muss. Neue Migration für die Benachrichtigungsart.
- Freigabedialog: Rollen stehen dabei, wer nur ansehen darf, ist nicht wählbar, die Fehlermeldung nennt den Namen.
- „Per E-Mail an Beteiligte“ erscheint nur mit Mailserver, „An Team-Kanal“ nur mit Team. „Benutzer anlegen“ wählt ohne Mailserver das Kennwort vor.
- Kontextmenü: neu „Text bearbeiten“, Einträge sind nach Bearbeiten, Zwischenablage, Anordnen, Sperren, Zusammenarbeit und Löschen geordnet.
- „Frame samt Inhalt löschen“ meldet die Menge mit dem Knopf „Rückgängig“.
- Befehlssuche: Synonyme je Befehl, Gruppennamen, Export-Formate, Import, Retro und „Personen einladen“ als eigene Befehle, Filter und Retro auch bei schmalem Fenster. Was die Rolle nicht darf, erscheint nicht.
- Präsentieren ohne Frames öffnet einen Dialog mit „Frame anlegen“ und „Ganzes Board zeigen“.
- Wer nicht bearbeiten darf, bekommt bei Doppelklick oder Werkzeugtaste einmalig einen Hinweis, was die Rolle kann.
- „Pausieren“ in der Abstimmung heißt jetzt „Für mich pausieren“: Es wirkt nur im eigenen Browser.
- Große Workshops: Zeiger und Cursor werden je Raum im Takt gebündelt, Nachrichten nur einmal serialisiert. Im Lasttest bleiben 50 tippende Personen flüssig, vorher brach der Server dort ein.

### Entwicklung
- Browsertests liegen in `scripts/browser/` und laufen in der CI, `npm run test:load` misst gemeinsames Arbeiten.

## [4.14.0] – 2026-11-01

### Hinzugefügt
- Fremde Cursor: Wer in einem Text schreibt, ist für alle als farbiger Cursor mit Namen zu sehen, markierter Text wird farbig hinterlegt. Gilt für alle Elemente, die gemeinsames Tippen kennen. Anonyme Beiträge zeigen keinen Cursor.

### Behoben
- Ein Zellbezug, der gerade in eine Formel kommt, verrutscht nicht mehr, wenn jemand gleichzeitig in derselben Zelle schreibt.
- Im Long-Polling verschwinden Weggegangene jetzt zuverlässig nach rund 4 Sekunden. Die Abmeldung beim Schließen aus 4.12.0 kam nicht immer an; der Server erkennt das Gehen nun selbst.
- Zelländerungen, die während einer Änderung der Tabellenstruktur unterwegs sind, landen nicht mehr in der Nachbarzelle. Der Server rechnet sie um, Formeln passen sich an.

## [4.13.0] – 2026-11-01

### Hinzugefügt
- Gemeinsam tippen: Mehrere Personen schreiben gleichzeitig in Notizen, Formen, Mindmap-Knoten, Textelementen, Code, Frame-Titeln, Linienbeschriftungen und Tabellenzellen, ohne dass Zeichen verloren gehen. Der eigene Cursor bleibt an seiner Stelle, Rückgängig nimmt nur die eigene Eingabe zurück.

### Geändert
- Kartendialoge führen Titel und Beschreibung beim Speichern mit inzwischen geänderten Fassungen zusammen.

### Behoben
- Papierkorb: Die Knöpfe liefen rechts aus der Karte.

## [4.12.0] – 2026-11-01

Offene Punkte aus der Fehlersuche geschlossen, die sich im Betrieb als Fehlverhalten zeigten.

### Hinzugefügt
- Kommentare hängen am Element: Sie folgen ihm bei jeder Bewegung, auch beim Skalieren und bei den anderen im Board.
- Zellen kopieren, ausschneiden und einfügen, auch mit Excel und Co. Formeln wandern innerhalb von vibeboard mit.
- Langes Drücken öffnet das Kontextmenü auch auf iOS.
- Papierkorb: Boards auswählen, alle auswählen, gemeinsam wiederherstellen oder endgültig löschen.

### Geändert
- Mindmap: Ein gezogener Knoten nimmt seine Unterknoten mit.
- Passt Text nicht in Notiz oder Form, wird er kleiner, statt herauszulaufen. Auch im PowerPoint-Export.
- Abgeschaltete Dateianhänge werden nicht mehr angeboten.
- Dürfen nur Administratoren Teams anlegen, sehen andere kein „+“ mehr.
- Die Auswahl für Aufgaben enthält nur Personen, die den Kommentar erledigen dürfen.
- Erneutes Einladen meldet „bereits Mitglied“ oder „Rolle geändert“, ohne zweite E-Mail und ohne Hinauswurf aus dem Board.

### Behoben
- Ein vom Server abgelehntes Löschen oder Ändern eines Kommentars blieb bis zum Neuladen falsch angezeigt.
- Im Long-Polling blieben Weggegangene über eine Minute sichtbar.

## [4.11.5] – 2026-11-01

Korrekturen aus der Fehlersuche, dritter Teil: Hinweise, Rollen und Sackgassen.

### Geändert
- Hinweise in leeren Panels richten sich nach der Rolle: Wer nur ansehen darf, bekommt keine Anleitung für Werkzeuge, die fehlen.
- Moderationsknöpfe der Retro erscheinen nur mit Bearbeitungsrechten.
- Ein neu angelegtes Element samt Text verschwindet mit einem Rückgängig statt mit zweien.
- Die Suche findet Dateinamen und Ergebnisse von Tabellenformeln.
- Die Befehlspalette zeigt keine Vorlagen, die die Administration ausgeblendet hat; ist die Galerie leer, sagt sie das.
- Tasten-Tipps entfallen auf Touch-Geräten.

### Hinzugefügt
- Seite „Seite nicht gefunden“ für unbekannte Adressen.
- Kontextmenü: Link zu diesem Element kopieren. Kürzelübersicht: Präsentation, Ebenen, `?`.

### Behoben
- Unter der Bearbeitungssperre ließ sich der Boardname scheinbar ändern, Rückgängig und Vorlagen blieben stumm, Gruppieren meldete Erfolg.
- Tasten legten während der Präsentation Elemente an oder wechselten das Werkzeug; ein Doppelklick beim Abstimmen öffnete den Editor.
- Abgeschnittene Gastlinks zeigten nur „Nicht gefunden“, beendete Gastzugänge führten zur Anmeldung.
- „Failed to fetch“ erscheint nicht mehr als Fehlermeldung. Die Offline-Seite erholt sich selbst und führt zur ursprünglichen Adresse zurück.
- „Kennwort vergessen“ meldete eine E-Mail, auch wenn keine verschickt werden konnte.
- Das Eingabemuster für den Zwei-Faktor-Code war in aktuellen Browsern ungültig und wurde ignoriert.
- Diagramme ohne Tabelle nennen den wahren Grund. Der Freigabedialog nennt den richtigen Ort für den Gastzugang. Die Meldung nach „Vorlage speichern“ nennt die richtige Rubrik.
- Fehlende Übersetzungen im Protokoll der Administration und bei den Rechtstexten; Abstimmungsergebnisse zeigen keine internen Typnamen; fehlende Beschriftungen für Bildschirmleser.

### Betrieb
- Ursache der zeitweise fehlschlagenden Signaturprüfung belegt: Einzelne CDN-Knoten der npm-Registry liefern für ein Paket nur eine von zwei Attestierungen. Die Prüfung bleibt streng; ein neuer Lauf auf einem anderen Knoten besteht.

## [4.11.4] – 2026-11-01

Korrekturen aus der Fehlersuche, zweiter Teil: Unerreichbares und sichtbar Falsches.

### Geändert
- Standardfarben von Text, Linien und Stift folgen dem Untergrund: Inhalte bleiben im hellen und dunklen Design lesbar, auch für andere Personen und in bestehenden Boards. Exporte zeigen immer Schwarz auf Weiß.
- Enter in einer Tabellenzelle übernimmt und geht eine Zeile tiefer, Umschalt+Enter macht einen Zeilenumbruch.
- Eine Statusänderung in der Kanban-Ansicht verschiebt die Karte auf dem Board in die passende Spalte; Spalten bleiben auch leer erhalten.

### Hinzugefügt
- Enter legt mit gewähltem Werkzeug ein Element in der Mitte der Ansicht an, auch ohne Maus.
- Kontextmenü mit Ausschneiden und Einfügen. Panels schließen mit Esc.
- Format übertragen wirkt bei Tabellen auch auf das Zellenformat.

### Behoben
- Bei wenig Fensterhöhe schnitt die Werkzeugleiste Werkzeuge ohne jeden Hinweis ab; die Kontextleiste lief aus dem Fenster.
- Auf dem Handy fehlten Timer, Abstimmung, Moderation und Co.
- Klicks neben Dialog oder Kommentar verwerfen keine Eingaben mehr. Wird ein Element oder eine Karte beim Bearbeiten gelöscht, sagt das ein Hinweis, und weiter Getipptes schaltet keine Werkzeuge um. Beim Wiederherstellen oder Rollenwechsel erklärt ein Hinweis das Neuladen, offener Text bleibt kopierbar.
- Timer, Abstimmung und Name gingen bei einer Verbindungsstörung für die handelnde Person verloren.
- PowerPoint-Export: Textfarbe, kursiv, unterstrichen, durchgestrichen, Frames und Kopfzeilenfarbe stimmen. Der Tabellenexport zeigt lange Zellen gekürzt, statt sie über die Nachbarzeilen laufen zu lassen.
- Betrachter sehen keine Timer-Knöpfe mehr, „Zur Moderation hinzufügen“ fehlt bei Rollen ohne Bearbeitungsrecht, „Reagieren“ nur bei Elementen, die das können. Banner überdecken einander nicht mehr.
- Die Mindmap-Beschreibung nennt die richtige Taste.

## [4.11.3] – 2026-11-01

Korrekturen aus einer gezielten Fehlersuche, erster Teil: Datenverlust und Blocker.

### Behoben
- Rückgängig löscht keine fremde Arbeit mehr: Es setzt nur die Felder zurück, die man selbst geändert hat. In Tabellen bleiben fremde Zeilen und Zellen erhalten; hat man selbst Zeilen geändert und andere haben inzwischen geschrieben, bleibt die Struktur stehen, und ein Hinweis erklärt das.
- Ausrichten, Verteilen und Rasteranordnung zerstörten mit einem Kommentar in der Auswahl alle Positionen. Gruppen bleiben dabei zusammen, Frames nehmen ihren Inhalt mit.
- Gesperrtes und Fixiertes ließ sich über Strg+X, Rechtsklick und Papierkorb löschen. Das Kontextmenü bietet bei Gesperrtem weder Löschen noch Duplizieren noch Ebenen an, Farben treffen bei gemischter Auswahl nur Freies, der Radierer verschont gesperrte Striche, ein gesperrter Frame lässt seinen Inhalt nicht wandern.
- Strg+X auf einen Frame verdoppelte den Inhalt beim Einfügen.
- Eine eigene Vorlage überschrieb beim Einfügen das Original auf demselben Board; Knickpunkte von Linien wandern jetzt mit.
- In ein anderes Board kopierte Dateien waren kaputt, Diagramme ohne Tabelle blieben unerklärt: Beides meldet jetzt einen Hinweis. Angedockte Linien lassen sich kopieren. Kopien übernehmen keine Reaktionen.
- Beim Neuladen gingen große Änderungen ohne Rückfrage verloren.
- Nach Ablauf der Sitzung leitete die Seite weiter und verwarf offene Änderungen. Jetzt bleibt sie stehen und bittet um Anmeldung in einem neuen Tab.
- Verließen alle Moderierenden oder der Starter des Privatmodus das Board, blieb es für alle anderen gesperrt: Bearbeitende können beides jetzt beenden, das Banner nennt, wer gestartet hat.
- Zoomen und Verschieben mit zwei Fingern funktionierte auf Touch-Geräten nicht.
- Rechtsklick ins Leere zeigt auch bei bestehender Auswahl das Menü der freien Fläche.

## [4.11.2] – 2026-11-01

### Behoben
- Das Panel „Freigaben“ verwies aufs Kontextmenü, dort fehlte der Eintrag aber. Freigaben lassen sich jetzt per Rechtsklick auf Frames und Dateien anfordern.

## [4.11.1] – 2026-10-31

### Behoben
- Format übertragen nimmt zwischen Formen auch die Form mit und überträgt die Schriftfarbe auch auf Notizen und von Quellen mit automatischer Farbe. Haben zwei Elementarten nicht alles gemeinsam, weist ein Hinweis darauf hin.
- Notizen haben eine Schaltfläche für die Textfarbe.

## [4.11.0] – 2026-10-31

### Hinzugefügt
- Das Kontextmenü fügt Fotos, PDF- und Office-Dateien an der Klickstelle ein und bietet Format übertragen, kopieren und einfügen (REQ-EDIT-008).

## [4.10.1] – 2026-10-31

### Behoben
- Ein Tab blieb dauerhaft „offline“, wenn die Live-Verbindung eine HTTP-Fehlerantwort bekam, etwa 502 eines Proxys während eines Neustarts. Änderungen warteten dann, bis jemand von Hand neu verband. Der Browser verbindet sich jetzt selbst neu, auch nach einer erneuten Anmeldung.

## [4.10.0] – 2026-10-31

### Hinzugefügt
- **Einstieg** (REQ-EDIT-015): Ein leeres Board bietet Notiz, Vorlage und Einladen an. Beim ersten Benutzen erklären kurze Hinweise Tab bei Notizen und Formeln in Tabellen.
- **Orientierung** (REQ-CANVAS-008): Das Frames-Panel zeigt Überschriften als Gliederung und gemerkte Ansichten, erreichbar über Alt+1 bis Alt+9 und die Befehlspalette.
- Der Filter kennt den Status von Karten (REQ-COLLAB-016).

### Geändert
- Große Boards laufen ruhiger (REQ-NFR-010): Ab 300 Elementen zeichnet der Browser nur noch, was in der Nähe der Ansicht liegt.

### Behoben
- CI: Die Paketprüfung wiederholt jetzt ohne npm-Cache und protokolliert beim Scheitern, was die Registry geliefert hat. Eine zwischengespeicherte Antwort ist die vermutete Ursache des zeitweiligen Fehlers EMISSINGSIGNATUREKEY; bestätigt ist das nicht.

## [4.9.0] – 2026-10-31

### Hinzugefügt
- **Befehlspalette** (REQ-EDIT-013): Strg+K sucht in Befehlen, Einstellungen, Frames, Vorlagen und Board-Inhalten.
- **Format übertragen** (REQ-EDIT-014): Pinsel in der Kontextleiste, Doppelklick für mehrere Ziele, Strg+Alt+C und Strg+Alt+V über die Tastatur.
- **Formeln in Tabellen** (REQ-ELEM-021): Eine Zelle mit „=“ rechnet, etwa `=SUMME(B2:B5)` oder `=B2*C2`. Beim Tippen zeigt die Tabelle Spalten- und Zeilennamen, ein Klick fügt den Bezug ein. Die Schaltfläche Σ erzeugt Summe, Mittelwert und mehr aus der Zellauswahl.
- `npm run test:formula` prüft die Formeln (auch im CI).

### Geändert
- Beim Einfügen und Löschen von Zeilen und Spalten passen sich Bezüge in Formeln an. Diagramme und der PowerPoint-Export verwenden die berechneten Werte.

## [4.8.0] – 2026-10-31

### Hinzugefügt
- **Position fixieren** (REQ-EDIT-010): Fixierte Elemente lassen sich nicht einzeln verschieben oder per Entf löschen, ihr Text bleibt bearbeitbar. Im Kontextmenü.
- **Frame samt Inhalt löschen** im Kontextmenü, auch mit gesperrten Teilen; rückgängig machbar.
- **Tab beim Tippen** legt die nächste Notiz oder Form gleicher Art daneben an und bleibt dabei in Spalte oder Frame (REQ-EDIT-011).
- **Werkzeug aktiv halten:** Doppelklick aufs Werkzeug oder Umschalt+Taste, Esc beendet (REQ-EDIT-012).
- Das Formen-Menü zeigt die zuletzt verwendeten Formen.
- **Angebote zur Vorlage** (REQ-TPL-010): Retro-Vorlagen bieten den geführten Ablauf an, Brainstorming und Crazy 8s den Timer. Nichts startet von selbst.
- **Kanban auf dem Board** (REQ-TPL-011): Eine Karte in eine andere Spalte zu ziehen setzt ihren Status. Karten aus Jira oder Azure DevOps bleiben davon ausgenommen.

### Geändert
- Vorlagen fixieren Beschriftungen nur noch; Spalten lassen sich direkt umbenennen (REQ-TPL-009). Hintergründe bleiben gesperrt.
- Gantt-Diagramm und Zeitstrahl bestehen aus Karten und erscheinen damit in der Zeitleiste.
- Wer einen Frame verschiebt, nimmt gesperrte und fixierte Teile darin mit; von der Moderation Gesperrtes bleibt stehen.

### Behoben
- Leere neue Mindmap-Knoten bleiben beim Beenden nicht mehr stehen.
- Vorlagen fielen beim Verschieben des Frames auseinander, weil gesperrte Hintergründe stehen blieben.

## [4.7.0] – 2026-10-31

### Hinzugefügt
- **Hinweise, woran andere gerade arbeiten** (REQ-COLLAB-004): Beim Verschieben, beim Ändern der Größe und im Kartendialog steht der Name am Element. Wer dieselbe Karte öffnet, sieht das im Dialog. Die Hinweise sperren nichts.

## [4.6.0] – 2026-10-31

### Hinzugefügt
- **Gleichzeitige Änderungen am selben Element** (REQ-COLLAB-019): Der Server legt die Reihenfolge fest, alle haben danach denselben Stand. Änderungen gehen als einzelne Felder, sodass sich Änderungen an verschiedenen Feldern nicht mehr überschreiben.
- `npm run test:sync` prüft den Abgleich mit zufälligen Abläufen (auch im CI).

### Behoben
- Scheiterten mehrere Pakete nacheinander, konnte beim erneuten Senden eine ältere Änderung eine neuere verdrängen, sogar eine Löschung.
- Ging die Antwort auf eine Tabellenänderung verloren, wurde sie beim erneuten Senden doppelt ausgeführt, eine Zelle dabei womöglich in der falschen Zeile.
- Zellen- und Zeilenänderungen im selben Paket kamen bei anderen vertauscht an.
- Scheiterte ein Paket, das nächste aber nicht, überschrieb das ältere beim erneuten Senden die neuere Änderung.
- Bei abgelaufener Sitzung oder Drosselung gehen Änderungen nicht mehr verloren, sie werden erneut gesendet.
- Abgelehnte Änderungen an einem vorhandenen Element löschen es beim Absender nicht mehr bis zum Neuladen, und der zurückgegebene Stand enthält das ganze Paket.

## [4.5.0] – 2026-10-31

### Hinzugefügt
- **Helm-Chart** (REQ-OPS-013) unter `deploy/helm/vibeboard`.
- **Automatischer Rechte-Test** (REQ-SEC-014): `npm run test:access` liest alle Routen aus dem Router und ruft sie mit echten Gegenständen und den Rollen ohne Anmeldung, fremd, Ansehen, Kommentieren und Gast auf; läuft bei Pushes auf `main` und Pull Requests.

### Sicherheit
- Dateien in verborgenen Bereichen und privaten Elementen sind nicht mehr über ihre Kennung abrufbar (Datei, Vorschau, Name, PDF), auch nicht über eine Kopie des Boards oder einer Version.
- Der Name an Elementen kommt vom Server; „anonym“ lässt sich nicht mehr selbst setzen.
- Die Moderationssperre gilt auch für das Löschen eigener Kommentare.
- Sichtbarkeit wird für neuen Code zentral in `boards.canSeeElement` entschieden.

### Geändert
- Privaten Modus beendet, wer ihn gestartet hat, der Besitzer oder die Moderation.

### Behoben
- Azure DevOps: Die Fälligkeit geht ans Work Item, Typen ohne Datumsfeld ergeben einen Hinweis statt eines Fehlers.
- Kopien eines Boards sind nicht mehr mit denselben Tickets verbunden.
- Kopfleiste verdeckt auf schmaleren Bildschirmen keine Knöpfe mehr, sie lässt sich bei Bedarf scrollen.
- Freigaben: Alle Änderungen an Verbindungen zählen, Rechenungenauigkeiten beim Ziehen entwerten nichts mehr.
- Dokumentseiten gehen auch mit, wenn der Frame per Tastatur oder in einer Mehrfachauswahl bewegt wird.
- Der Kartendialog überschreibt nur noch, was tatsächlich geändert wurde.
- PowerPoint-Import: Farben aus Formatvorlagen und aufgehellte Designfarben.
- Diagramme: „1e3“ gilt als Text, Klammern als negativ.
- Kanban und Zeitleiste: Fokus bleibt erhalten, Datumsfelder übernehmen erst beim Verlassen.

## [4.4.1] – 2026-10-31

### Behoben
- SAML: Gruppen, die als mehrere Attribute gleichen Namens kommen (Standard bei Keycloak), werden vollständig ausgewertet. Vorher griffen nötige Gruppe und Adminrechte in diesem Fall nicht.

## [4.4.0] – 2026-10-31

Schemaversion 10.

### Hinzugefügt
- **Dokumente auf dem Board prüfen** (REQ-UPL-006): Alle Seiten einer PDF-Datei als Bilder in einem Frame; Office-Dateien mit dem optionalen Dienst Gotenberg.
- **Freigaben** (REQ-COLLAB-018): Frames und Dateien vorlegen, entscheiden, Status am Element. Änderungen entwerten eine Freigabe.
- **Jira und Azure DevOps** (REQ-PROJ-008, REQ-ADMIN-013): Abgleich der Karten in beide Richtungen.
- **Automatisches Layout und Swimlanes** (REQ-EDIT-009).
- **Kanban und Zeitleiste** (REQ-PROJ-007) als Ansichten derselben Karten, mit Beginn-Datum.
- **Diagramme aus Tabellen** (REQ-ELEM-018): Balken, Linien, Torte.
- **Bilder zuschneiden, Stiftdruck, Skizzen zu Formen** (REQ-ELEM-019, REQ-ELEM-020).
- **Import aus draw.io und PowerPoint, Export nach PowerPoint** (REQ-IO).
- **SAML und SCIM** (REQ-AUTH-014, REQ-AUTH-015).
- **Designvorgaben und zentrale Vorlagen** (REQ-ADMIN-012, REQ-TPL-008).

### Geändert
- Neue Abhängigkeit `@node-saml/node-saml`.
- Große Änderungen werden in mehreren Paketen gesendet; Dialogschaltflächen und Kontextleiste reagieren auf Eingabe und Leertaste.

### Sicherheit
- Lange Adressen beim Teilen und Einladen können den Server nicht mehr blockieren (Fehler bestand schon vorher).
- Private und verborgene Inhalte bleiben aus Freigaben, Tickets und dem PowerPoint-Export heraus.
- SCIM ändert die Adresse lokaler Administratoren nicht.
- Entpacken von Office-Dateien ist auch bei gefälschten Größenangaben begrenzt.

## [4.3.2] – 2026-10-31

### Hinzugefügt
- **Automatische Updates über GitHub** (REQ-OPS-012): Dependabot für npm, GitHub Actions und das Basis-Image. Sicherheitsupdates
  kommen sofort, normale Updates erst nach sieben Tagen. Patch- und Minor-Updates werden nach grüner Prüfung automatisch übernommen.
- **Automatische Prüfung** bei jedem Push und Pull Request: Paketherkunft, Syntax, Wörterbücher, Upgrade-Test und Docker-Image.

### Sicherheit
- Basis-Image und GitHub Actions sind fest über ihren Hash eingebunden.

## [4.3.1] – 2026-10-31

### Behoben
- Chat-Anbindung: Unter dem Dialog stand „null“, solange Webhooks abgeschaltet sind.

### Geändert
- Sind Webhooks abgeschaltet, ist der Menüpunkt „Chat-Anbindung“ deaktiviert, auch in der Team-Verwaltung (REQ-COLLAB-017).

## [4.3.0] – 2026-10-31

Schemaversion 9.

### Hinzugefügt
- **Anmeldung über Keycloak** (REQ-AUTH-010): OpenID Connect mit PKCE, geprüftem ID-Token, Rollen und Gruppen für Zugang
  und Adminrechte sowie Abmeldung beim Dienst.
- **Anmeldung über LDAP und Active Directory** (REQ-AUTH-011): Felder sind für Active Directory vorbelegt, verschlüsselte
  Verbindung ist Pflicht, Gruppen steuern Zugang und Adminrechte.
- **Einmalanmeldung per Kerberos** (REQ-AUTH-012): SPNEGO direkt in der Anwendung, mit Keytab; mit LDAP kommen Adresse,
  Name und Gruppen aus dem Verzeichnis.
- **Mehrere Anmeldemethoden gleichzeitig** (REQ-AUTH-013, REQ-ADMIN-011): Bereich „Anmeldung“ in der Administration mit
  Verbindungstests. Lokale Administrator-Konten behalten immer einen Notzugang.
- **Zuletzt verwendete Vorlagen zuerst** (REQ-TPL-007) in allen Auswahlen, je Konto gespeichert.
- **Barrierefreiheit** (REQ-NFR-009): Dialoge mit Fokusführung, Menüs mit Pfeiltasten, sichtbarer Tastaturfokus,
  Sprunglinks, angesagte Meldungen und Auswahl, Elementliste als Textfassung des Boards, Kontraste nach WCAG 2.2 AA in
  hellem und dunklem Design, reduzierte Bewegung.
- **Kubernetes-Manifeste** (REQ-OPS-011) unter `deploy/kubernetes/`.

### Geändert
- Papierkorb zeigt Vorschaubilder (REQ-BOARD-009).
- Docker-Image: Abhängigkeiten werden in einer eigenen Stufe gebaut, die Kerberos-Anbindung wird für Alpine kompiliert.
- Anfragekopf bis 64 KB, weil Kerberos-Tickets aus Active Directory groß werden können.

### Sicherheit
- LDAP-Filterwerte werden maskiert, Anmeldungen ohne Kennwort abgelehnt und Fehlversuche je Verzeichniseintrag begrenzt.
- Admin-Konten werden nie automatisch mit einer externen Identität verknüpft; unbestätigte Adressen aus Keycloak übernehmen
  weder Konten noch Einladungen.
- Verknüpfte unbestätigte Konten verlieren ihr Kennwort (Schutz vor vorab angelegten Konten); ein eingerichteter zweiter Faktor gilt bei jeder Anmeldemethode; das letzte lokale Admin-Konto bleibt erhalten.
- Anmeldeseite: Zieladressen der Form `/.//host` führen nicht mehr auf fremde Seiten (Fehler bestand schon vorher).
- Die Rolle folgt nur bei rein externen Konten dem Verzeichnis, damit ein Notzugang nicht durch einen Gruppenabgleich verloren geht.

## [4.2.0] – 2026-10-30

Schemaversion 8.

### Hinzugefügt
- **Einladung an Adressen ohne Konto** (REQ-BOARD-010): Beim Teilen eines Boards oder Einladen ins Team fragt vibeboard
  bei unbekannten Adressen nach und verschickt auf Wunsch eine Einladungsmail. Nach der Registrierung über den Link ist
  das Board geteilt bzw. die Person im Team. Offene Einladungen lassen sich zurückziehen.
- **Mehrsprachigkeit** (REQ-NFR-008): Oberfläche, Vorlagen, Meldungen und E-Mails auf Englisch, Deutsch, Spanisch und
  Französisch. Die Sprache folgt dem Browser, Standard ist Englisch; Datum und Zahlen folgen der Browsersprache.
  `npm run check:i18n` prüft die Wörterbücher.
- CSV-Import erkennt auch spanische und französische Spaltennamen.

### Geändert
- `README.md` ist jetzt englisch; Fassungen auf Deutsch, Spanisch und Französisch liegen daneben.
- Vorlage „Sechs Perspektiven“: eigene Reihenfolge und Farben.
- Vorlage „Lean Coffee“ heißt jetzt „Offene Themenrunde“.
- Hinweise der Vorlagen Business Model Canvas und Lean Canvas: gut lesbar, mit Quelle und Lizenzadresse.
- Lizenzangabe: `(MIT AND CC-BY-SA-3.0)`, Copyright-Zeile in `LICENSE`; `LICENSE` und `THIRD_PARTY_NOTICES.md` liegen im
  Docker-Image.

### Entfernt
- Vorlage „Angebot & Kundenprofil“: Sie bildete ein Werk nach, dessen Nutzung in Software eine Erlaubnis braucht.
  Bestehende Boards bleiben unverändert.

## [4.1.0] – 2026-10-30

Schemaversion 7. Neue Abhängigkeit: pdfjs-dist (Apache-2.0).

### Hinzugefügt
- **Retro-Ablauf** (REQ-MOD-006): geführte Schritte von Check-in bis Abschluss; je Schritt stellt vibeboard die Werkzeuge
  ein (verdecktes Sammeln, Timer, Abstimmung, Besprechung, Umfragen).
- **Themengruppen und Besprechungsmodus** (REQ-MOD-007): Abstimmung über Themen, Themen der Reihe nach besprechen, Timer
  je Thema, Lean-Coffee-Abfrage „Weiter diskutieren?“.
- **Schnellumfragen** (REQ-MOD-008): Stimmungsbarometer, Fist of Five, ROTI, Team-Health-Check, eigene Frage – anonym,
  mit Verlauf über Retro-Serien.
- **Zufallsauswahl und Redereihenfolge** (REQ-MOD-009).
- **Verborgene Bereiche** (REQ-MOD-010): Frames, deren Inhalt der Server bis zum Aufdecken nur Moderierenden gibt.
- **Maßnahmen und Retro-Serien** (REQ-PROJ-005): Beitrag → Maßnahme mit Person und Fälligkeit, „Nächste Retro anlegen“,
  Rückblick auf offene Maßnahmen.
- **Retro-Zusammenfassung** (REQ-PROJ-006): Markdown, Druck/PDF, E-Mail an Beteiligte, Team-Kanal.
- **Reaktionen** auf Elemente (REQ-COLLAB-015), **Schlagwörter und Filteransicht** (REQ-COLLAB-016).
- **Chat-Anbindung per Webhook** (REQ-COLLAB-017): Microsoft Teams, Slack, Matrix, JSON; standardmäßig aus.
- **Dateianhänge** mit PDF-Vorschau und Betrachter (REQ-ELEM-017).
- **Papierkorb** für Boards (REQ-BOARD-009), **eigene Vorlagen** (REQ-TPL-006).
- Sieben Retro-Vorlagen: Seestern, DAKI, Zeitstrahl, Heißluftballon, Speedcar, Lean Coffee, Team-Radar (REQ-TPL-005).
- **Installierbare App (PWA)** mit Offline-Seite (REQ-NFR-007).

### Geändert
- Privater Modus: optional anonym – keine Namen, auch nicht nach dem Aufdecken (REQ-COLLAB-009).
- Karten speichern die zuständige Person auch als ID; „Meine Aufgaben“ unterscheidet so gleichnamige Personen.
- Löschen legt Boards in den Papierkorb, statt sie sofort zu entfernen.
- Das Werkzeug „Bild hochladen“ nimmt jetzt auch Dokumente an.
- Fehlerhafte JSON-Eingaben wie `null` liefern 400 statt 500.

### Behoben
- Private Beiträge, die während des Sammelns gelöscht und per Rückgängig wiederhergestellt wurden, wurden öffentlich.
- Schriftgrößen- und Kontextleiste auf schmalen Bildschirmen: Alle Knöpfe bleiben erreichbar (seitlich scrollbar).

### Sicherheit
- Webhooks: nur https, Sperre interner Ziele (auch in IPv6 eingebettete IPv4-Adressen), Verbindung nur an die geprüfte IP,
  keine Weiterleitungen, Adressen werden nicht protokolliert (REQ-SEC-012).
- Dateianhänge: Typprüfung am Inhalt, Virenscan, Auslieferung nur als Download mit Sandbox-CSP (REQ-SEC-013).

## [4.0.2] – 2026-10-30

### Behoben
- Vorschaubilder für Boards aus Vorlagen (REQ-IO-004): Sie entstanden erst vier Sekunden nach dem Öffnen des Boards –
  wer sofort zur Übersicht zurückging, sah keine Vorschau. Jetzt erzeugt die Startseite das Vorschaubild schon beim
  Anlegen; Boards ohne Vorschau (z. B. Importe) erzeugen es direkt nach dem Laden.

## [4.0.1] – 2026-10-30

### Behoben
- Anmeldung (REQ-AUTH-005): Wer sich wie früher mit dem Benutzernamen anmeldet, erhielt nur „Benutzername oder
  Kennwort ist falsch“. Jetzt erklärt die Meldung, dass die E-Mail-Adresse gilt; das Anmeldeformular weist ebenfalls
  darauf hin. Die Meldung hängt nur von der Eingabe ab (mit oder ohne „@“) und verrät nicht, ob ein Konto existiert.

## [4.0.0] – 2026-10-30

Inkompatible Änderungen: Anmeldung nur noch per E-Mail-Adresse, Teams nur noch per Einladung, keine Personensuche
mehr. Schemaversion 6.

### Hinzugefügt
- **Speicherstatus** in der Kopfzeile des Boards (REQ-COLLAB-013): „Gespeichert“ erst, wenn alle eigenen Änderungen in
  der Datenbank angekommen sind; außerdem „Wird gespeichert …“, „Offline – n ausstehend“, „Speichern verzögert“.
  Warnung vor dem Verlassen der Seite, solange Änderungen offline feststecken.
- **Ladeanzeigen** (REQ-COLLAB-014): Ladeanzeige beim Öffnen eines Boards (verzögert, mit Proxy-Hinweis nach 4 s),
  Platzhalter auf der Startseite, Fortschrittsbalken für längere Anfragen.
- **Einladungen in Teams** (REQ-BOARD-008): Team-Verwaltende laden per E-Mail-Adresse ein; Mitglied wird man erst
  durch Annehmen (Startseite, Glocke, E-Mail). Offene Einladungen lassen sich zurückziehen.
- Teilen aus der Liste der Personen, mit denen man ein Team teilt (REQ-BOARD-003).
- `TRUST_PROXY` akzeptiert die Anzahl der Proxys oder eine Liste von Proxy-Adressen/Netzen; Hinweis in der
  Administration, wenn Anfragen mit einer Docker-Gateway-Adresse ankommen (REQ-SEC-008). README-Abschnitt
  „Echte IP-Adressen im Protokoll“.
- `ADMIN_NAME` für den beim Start angelegten Administrator.

### Geändert
- **Anmeldung nur mit E-Mail-Adresse** (REQ-AUTH-005). Der bisherige Benutzername ist jetzt ein frei wählbarer,
  nicht eindeutiger Anzeigename (REQ-AUTH-001, REQ-AUTH-008); vorhandene Konten behalten ihren Namen. Konten ohne
  E-Mail-Adresse können sich übergangsweise mit ihrem (eindeutigen) Namen anmelden und werden gebeten, eine Adresse zu
  ergänzen. Registrierung, Profil und Administration fragen „Name“ und E-Mail-Adresse ab.
- **@Erwähnungen** über den Namen; ausgewählte Personen werden per ID mitgeschickt, damit gleichnamige Personen
  unterscheidbar bleiben.
- Boards teilen nur noch per vollständiger E-Mail-Adresse oder aus den eigenen Teams; die Mitgliederliste zeigt
  E-Mail-Adressen nur dem Besitzer.
- Echtzeit-Verbindung hinter puffernden Proxys (REQ-COLLAB-002): 2 KB Füllzeichen und Startnachricht am Anfang des
  Streams (noch vor dem Laden des Boards), Wechsel auf Long-Polling nach 4 statt 8 Sekunden; bleibt der Stream
  stumm, merkt sich der Browser den Wechsel 7 Tage lang (kurze Störungen wie ein Server-Neustart zählen nicht).
- Der beim Start angelegte Administrator braucht `ADMIN_EMAIL` (ohne Adresse wird keiner angelegt) und wird nur noch
  angelegt, solange es keinen aktiven Administrator gibt – so entsteht nach einer Adressänderung kein zweiter Admin.
- Ungültige Einträge in `TRUST_PROXY` werden mit Warnung übersprungen.

### Behoben
- Boards aus Vorlagen, Importen und Kopien bekamen erst nach der ersten Änderung ein Vorschaubild (REQ-IO-004).
- Schriftgrößen-Auswahl von Sticky Notes ohne gesetzte Größe zeigte „undefined“ statt „Auto“.

### Entfernt
- Personensuche `/api/users/search` und direktes Hinzufügen zu Teams (`POST /api/teams/:id/members`).

### Sicherheit
- Keine Suche mehr, über die sich die Konten einer Installation abfragen lassen; Einladungen per E-Mail-Adresse sind
  ratenbegrenzt.
- Die Mitgliederliste eines Boards zeigt E-Mail-Adressen von Personen aus gemeinsamen Teams nur, wenn man das Team
  verwaltet (wie die Team-Ansicht).
- `X-Forwarded-For` wird von rechts ausgewertet; bei einer Liste vertrauenswürdiger Proxys nur, wenn die Anfrage
  wirklich von einem davon kommt.

## [3.8.1] – 2026-10-27

### Geändert
- Virenscan (REQ-UPL-005): Jedes Prüfergebnis wird protokolliert – sauber, aus dem Zwischenspeicher, Fund,
  falscher Dateityp, ohne Scanner abgelehnt bzw. angenommen, Scannerausfall – mit Dateiart, Größe, Kurz-Hash, Dauer und
  Benutzer-ID. Bisher erschienen nur Funde und Ausfälle.
- Sicherheitsprotokoll: abgelehnte Dateitypen und bei Scannerausfall ungeprüft angenommene Dateien werden erfasst;
  Bezeichnungen für Gastlink-Ereignisse ergänzt. Die Administration zeigt ungeprüft angenommene Uploads (30 Tage).

## [3.8.0] – 2026-10-27

### Geändert
- Startseite neu gegliedert (REQ-BOARD-001): Die linke Spalte ist die zentrale Navigation, rechts erscheint nur die
  gewählte Ansicht.
  - Oben links „+ Neues Board“ mit leerem Board, häufigen Vorlagen und „Alle Vorlagen …“ – von jeder Ansicht aus.
  - **Start:** einklappbare, einzeilige Vorlagenleiste, Hinweis auf überfällige bzw. bald fällige Aufgaben und die
    zuletzt bearbeiteten Boards.
  - **Meine Aufgaben** als eigene Seite mit Filtern (offen, überfällig, erledigt, alle); die Zahl offener bzw.
    überfälliger Aufgaben steht in der Navigation.
  - Boards, Ordner und Teams zeigen nur noch ihre Board-Liste. Beim Suchen erscheinen immer die Suchergebnisse.

## [3.7.2] – 2026-10-27

### Geändert
- Startseite: Die Navigation (Alle, Meine, Geteilt, Ordner, Teams) steht als eigene Spalte links oben und bleibt beim
  Scrollen sichtbar, statt erst unter Vorlagen und Aufgaben zu erscheinen. Nach einer Auswahl scrollt die Seite zur
  Board-Liste, falls sie nicht im Blick ist. Auf schmalen Bildschirmen ist sie eine Leiste oben.

## [3.7.1] – 2026-10-27

### Behoben
Gefunden von vier Prüf-Agenten (Board-Oberfläche, Startseite und Verwaltung, Server-Logik, Regressionen):
- **Kommentare:**
  - Antwortete jemand, verlor das eigene Kommentarfeld den Fokus. Weitere Tasten wirkten als Board-Kürzel; die
    Rücktaste konnte den ganzen Thread löschen. Gleiches galt für die Personenauswahl beim Zuweisen.
  - Gleichzeitiges Zuweisen und Antworten konnte Antworten verlieren oder gelöschte Kommentare zurückbringen.
  - „Kommentar hier“ im Kontextmenü legte keinen Kommentar an.
  - Strg+L sperrte Kommentare nur lokal.
  - Ein angefangener Kommentar ging beim Wiederverbinden verloren.
  - Löschen über das Kommentarfenster entfernte keine Stimmen und ließ sich nicht rückgängig machen.
  - Ein Fehler beim Benachrichtigen meldete den bereits gespeicherten Beitrag als gescheitert.
- **Kopieren und Importieren:**
  - Beim Kopieren, Duplizieren (Strg+D) und JSON-Import ins Board verschwanden Kommentare ohne Hinweis. Sie werden
    jetzt bewusst nicht übernommen, wie beim Export, und das wird angezeigt.
  - Board duplizieren und „Version als Board“ übernahmen Zuweisungen und Moderationssperren.
- **Aktivitätsverlauf:**
  - „Ältere laden“ übersprang Einträge und wurde nach 15 Sekunden zurückgesetzt.
  - Mehrere Beiträge und Aufzeichnungen wurden falsch zusammengefasst.
  - Beim Beenden des Servers ging der Puffer verloren.
  - „Letzter Besuch“ ist jetzt das Ende des Besuchs.
- **Moderation:** Bei gesperrtem Bearbeiten ließen sich Timer, Abstimmung und privater Modus weiter bedienen und liefen
  nur lokal.
- **Startseite und Teilen:**
  - Die Startseite übernahm Änderungen aus dem Teilen-Dialog erst nach 30 Sekunden.
  - Ein gelöschter Team-Ordner hinterließ eine leere Ansicht.
  - Teams, in denen man nicht Mitglied ist, erschienen als Abzeichen.
  - „Aus meiner Liste entfernen“ fehlte bei manchen Boards.
  - Nach dem Herabstufen der eigenen Rolle im Team blieben Verwaltungsknöpfe stehen.
  - Sehr lange Namen sprengten das Layout.
- **Gäste:**
  - In der Board-Kopfzeile stand „nullnull“.
  - Die Laufzeiten für Gastlinks ignorierten die Grenze der Administration.
  - Ein erneuter Aufruf des Links legte ein zweites Gastkonto an.
  - Beim Wechsel des Gastlinks blieb das alte Gastkonto bestehen.
  - Die Beitrittsseite enthielt einen Grammatikfehler.
- **Profil:**
  - Konten ohne E-Mail-Adresse konnten ihr Profil nicht speichern.
  - Ein Mailfehler hinterließ einen halb gespeicherten Zustand.
- **Benutzer löschen:** Teams ohne verwaltende Person werden an das dienstälteste Mitglied übergeben, leere Teams
  entfernt.
- **Darstellung:**
  - Ein ausgeblendeter Hinweis mit Knopf fing Klicks auf der Leinwand ab.
  - Auf schmalen Bildschirmen passte der Player nicht ins Fenster, und das Moderationsbanner verdeckte Knöpfe.
  - Lange Hinweistexte brachen nicht um.
- **Sonstiges:**
  - Aufzeichnungen sind auf 100 je Board begrenzt.
  - Gäste erhalten keine gespeicherten Benachrichtigungen mehr, die sie nie lesen könnten.

## [3.7.0] – 2026-10-27

### Hinzugefügt
- **Benachrichtigungen** (REQ-COLLAB-010): Glocke auf der Startseite und im Board für @Erwähnungen, Antworten in
  eigenen Threads und zugewiesene Kommentare – live im Board, optional per E-Mail (höchstens eine je Board alle zehn
  Minuten, nur wenn man gerade nicht im Board ist, im Profil abschaltbar).
- **Aktivitätsverlauf** (REQ-COLLAB-011): wer hat wann was geändert, zusammengefasst je Person und Element; Hinweis und
  Markierung der Änderungen anderer seit dem letzten Besuch.
- **Rolle „Kommentieren“** (REQ-BOARD-002) für Mitglieder, Link-Freigabe und Teams.
- **Moderationsrechte** (REQ-MOD-005): Bearbeiten für Teilnehmende sperren, Timer/Abstimmung/Schätzrunde/privaten Modus
  den Moderierenden vorbehalten, Elemente für Teilnehmende sperren, weitere Moderierende ernennen.
- **Kommentar als Aufgabe** (REQ-PROJ-004) mit Zuständigkeit und Fälligkeit; erscheint im Aufgaben-Panel und unter
  „Meine Aufgaben“.
- **Gastzugang per Link** (REQ-BOARD-006): befristet, nur ansehen oder kommentieren, sperrbar; standardmäßig
  abgeschaltet.
- **Teams und Ordner** (REQ-BOARD-007): Boards für ganze Teams freigeben, persönliche Ordner und Ordner im Team,
  neue Navigation auf der Startseite.
- **Rundgänge aufzeichnen** (REQ-COLLAB-012): Ansicht, Zeiger und Laserpointer, optional mit Ton; Abspielen mit
  Folgen, Pause und Vorspulen.
- Administration: Bereich „Zusammenarbeit“ (REQ-ADMIN-010); Übersicht zählt Teams und Gäste.
- Datenschutz-Vorlage: Aktivitätsverlauf, Benachrichtigungen, Teams, Aufzeichnungen, Gastzugang.

### Geändert
- Kommentare werden über eigene Server-Operationen geschrieben, beantwortet, erledigt, zugewiesen und gelöscht. Der
  Server legt Autor und Zeitpunkt fest; ein gleichzeitiges Verschieben kann keine Antworten mehr überschreiben. Beim
  Tippen von „@“ erscheint eine Vorschlagsliste.
- Ein neuer Kommentar wird erst mit dem ersten Beitrag gespeichert.
- Sicherheits-Header: `media-src 'self' blob:` und `microphone=(self)` für Rundgänge mit Ton.
- Datenbank-Migration 5 (neue Tabellen, Rollen „commenter“ und „guest“). Bestehende Daten bleiben unverändert.

### Sicherheit
- Unabhängiger Review der neuen Rechte vor der Veröffentlichung; dabei geschlossen:
  - Kommentare lassen sich nicht mehr per normaler Änderung anlegen, fälschen oder umschreiben.
  - Moderationssperren gelten auch für das Wiederherstellen von Versionen, das Umbenennen über die Übersicht und
    für gesperrte Kommentare.
  - Die letzte Team-Verwaltung kann sich nicht versehentlich herabstufen.
  - Gäste erhalten keine Anmeldenamen anderer Personen; die Personenliste gibt es erst ab der Rolle „Kommentieren“.
  - Kommentar-Threads sind begrenzt, Kommentare ratenbegrenzt; Gastlink-Tokens werden im Protokoll maskiert.
- Abstimmungen: Element-IDs wie `toString` können keine Eigenschaften des Objekt-Prototyps mehr verändern.

## [3.6.0] – 2026-10-27

### Hinzugefügt
- Über 30 neue Formen (REQ-ELEM-003), alle als eigene Zeichnungen:
  - Flussdiagramm: mehrere Dokumente, manuelle Eingabe und Tätigkeit, Anzeige, interner Speicher, Seitenverweis.
  - UML: Klasse mit Abschnitten (Trennzeile „--“), Knoten, Start- und Endzustand, Gabelung/Vereinigung, Signale.
  - BPMN: Start-, Zwischen- und Endereignis, exklusives, paralleles und inklusives Gateway.
  - Netzwerk & Rechenzentrum: Router, Switch, Load Balancer, WLAN-Access-Point, Internet, Serverschrank, Speichersystem,
    Arbeitsplatz-PC, Smartphone/Tablet, Benutzergruppe; dazu Dienst/Konfiguration und Sicherheit.
  - Container-Plattform (z. B. Kubernetes): Pod, Deployment, Service, Ingress, Node, ConfigMap, Secret, Volume.
  - Herstellersymbole und Logos (etwa von Cisco oder Kubernetes) werden bewusst nicht nachgebildet.
- Neue Vorlagen (REQ-TPL-001):
  - Kategorie UML: Klassen-, Anwendungsfall-, Aktivitäts-, Zustands-, Komponenten- und Verteilungsdiagramm.
  - Kategorie IT-Infrastruktur: Netzwerkplan, Rack-Belegung, Container-Plattform (Cluster).
  - IT-Service-Management: Prozessmodell (BPMN) für die Störungsbearbeitung.

### Geändert
- Die Formenauswahl ist in sieben Gruppen gegliedert; neue Formen erhalten passende Standardgrößen.
- Das Sequenzdiagramm steht jetzt in der Kategorie UML.

### Entfernt
- Neon-Design (eingeführt in 3.5.0). Wer es gewählt hatte, erhält automatisch das dunkle Design.

## [3.5.0] – 2026-10-26

### Hinzugefügt
- Tabellen (REQ-ELEM-009):
  - Zellen und Bereiche auswählen.
  - Formatierung je Zelle: fett, kursiv, unterstrichen, durchgestrichen, Ausrichtung, Schriftgröße, Text- und
    Zellenfarbe.
  - Zeilen und Spalten an der Auswahl einfügen und löschen.
  - Spaltenbreiten und Zeilenhöhen ziehen oder angleichen.
  - Farben für Kopfzeile und Linien.
  - Tastaturbedienung (Pfeile, Enter, Tippen, Entf).
- Unterstrichen und durchgestrichen für Notizen, Formen und Texte; senkrechte Ausrichtung für Notizen und Formen.
- Neon-Design als drittes Design neben hell und dunkel (REQ-CANVAS-006).

### Geändert
- Tabellen werden beim gemeinsamen Bearbeiten zellgenau abgeglichen (neue Operationen `tpatch` und `tstruct`).
  Bisher ersetzte jede Änderung die ganze Tabelle; dadurch konnten gleichzeitige Eingaben verloren gehen und die
  Ansichten auseinanderlaufen. Fügt jemand eine Zeile oder Spalte ein, schreibt eine Person, die gerade eine Zelle
  bearbeitet, in derselben Zelle weiter. Rückgängig nimmt nur die eigenen Zelländerungen zurück.

### Behoben
- Einrasten an Tabellen berücksichtigt individuelle Spaltenbreiten und Zeilenhöhen.
- Spaltenbreiten können beim Ziehen nicht mehr negativ werden.
- Veraltete Zellauswahl nach dem Löschen von Zeilen oder Spalten durch andere wird verworfen.
- Der Zelleditor übernimmt eine geänderte Formatierung sofort und ist im Neon-Design gut lesbar.

## [3.4.0] – 2026-10-26

### Hinzugefügt
- Ausrichten und Größe ändern (REQ-EDIT-002, REQ-EDIT-004, REQ-CANVAS-005):
  - Einrasten an Tabellenlinien, an gleicher Breite/Höhe und an gleichen Abständen, mit Abstandsmarken.
  - Größen- und Positionsanzeige beim Ziehen.
  - Umschalt beschränkt das Verschieben auf eine Achse; Alt ändert die Größe von der Mitte aus.
  - Exakte Werte (X, Y, Breite, Höhe) über die Kontextleiste, auch für mehrere Elemente.
  - Gleiche Breite/Höhe/Größe, lückenlos oder mit festem Abstand aneinanderreihen, am Raster ausrichten.
  - Größe kopieren/übernehmen.
  - Wählbare Rastergröße.
  - Strg+D wiederholt den Versatz der letzten Kopie.

### Behoben
- **Freihandlinien verloren seit 3.2.0 beim Speichern ihre Punkte.** Sie waren nach dem Neuladen bzw. bei anderen
  Teilnehmenden unsichtbar. Ursache war die Prüfung der neuen Story Points auf Karten, die das Feld `points` aller
  Elemente in Text umwandelte. Bereits betroffene Linien lassen sich nicht wiederherstellen.
- Umschalt-/Strg-Ziehen an einem ausgewählten Element wählte es ab, statt es zu verschieben.
- Text: Eckgriffe (Schriftgröße) fehlten bei kleiner Darstellung; wirkungslose Griffe oben/unten entfernt.
- Exakte Werte und „Aneinanderreihen“ verschieben Frames samt Inhalt; „Größe übernehmen“ skaliert Freihandlinien.
- Bei flachen oder schmalen Elementen (z. B. Gantt-Balken) fehlten die Seitengriffe; Breite und Höhe ließen sich nur
  gemeinsam ändern.
- Gantt-Vorlage: Balken liegen genau auf den Wochenlinien.
- Gruppen:
  - Ziehen an einer Verbindungslinie innerhalb einer Gruppe bog die Linie, statt die Gruppe zu verschieben.
  - Beim Verschieben, Kopieren oder Bewegen per Pfeiltaste eines Frames, der nur einen Teil einer Gruppe enthält, fiel
    die Gruppe auseinander.
- Neu: Ein zweiter Klick in eine ausgewählte Gruppe wählt das einzelne Element zum Bearbeiten (z. B. Farbe ändern),
  ohne die Gruppe aufzulösen.

## [3.3.0] – 2026-10-26

### Hinzugefügt
- Verbinder (REQ-ELEM-004):
  - Andocken an beliebiger Stelle des Umrisses, mit Vorschau beim Ziehen.
  - Biegen durch Ziehen an der Linie; Knickpunkte einfügen, verschieben (mit Einrasten) und entfernen.
  - Beschriftung entlang der Linie verschiebbar.
  - 9 Linienenden für Anfang und Ende getrennt.
  - Menü „Verlauf & Andocken“ mit Richtung umkehren und Pfad zurücksetzen.
- Hinweis beim Doppelklick auf gesperrte Elemente.
- Administration: Systemmetriken in der Übersicht (CPU, Arbeitsspeicher inkl. Container-Limit, Ereignisschleife,
  Speicherplatz, Datenbankverbindungen, Laufzeit) mit Verlauf und Warnhinweisen (REQ-ADMIN-002).
- Screenshots in der README.
- Protokollierung mit Stufen (trace bis fatal), Text- oder JSON-Format, Request-ID, Schwärzung von Geheimnissen und
  Laufzeit-Einstellung in der Administration; neue Umgebungsvariablen `LOG_LEVEL` und `LOG_FORMAT` (REQ-OPS-011).

### Geändert
- Ein Klick ohne Ziehen auf ein Element einer Mehrfachauswahl wählt nur dieses Element aus. Bisher blieb nach dem
  Einfügen eines Diagramms alles ausgewählt, und einzelne Elemente ließen sich kaum bearbeiten.

### Behoben
- „Rechtliches“ zeigte beim Öffnen ein leeres Impressum; ein erneutes Speichern hätte es gelöscht.
- Lange Wörter auf Sticky Notes wurden bis zur Unlesbarkeit verkleinert; sie werden jetzt am Bindestrich bzw. notfalls
  im Wort umbrochen.
- Beim Umhängen eines Verbinders ging der gewählte Andockpunkt verloren; das Ende hing immer am automatisch gewählten
  Punkt.
- Verbinder:
  - Bei übereinanderliegenden Linien (z. B. Organigramm) wählt ein erneuter Klick die nächste Linie, statt immer die
    oberste zu treffen.
  - Andocken an Dreiecken, Sechsecken, Parallelogrammen, Sternen usw. erfolgt an der sichtbaren Kante statt am
    umgebenden Rechteck.
  - Pfeiltasten verschieben Knickpunkte mit, wie das Ziehen.
  - „Richtung umkehren“ spiegelt die Lage der Beschriftung.
- Sequenzdiagramme:
  - Blöcke (alt, loop …) verdecken die Lebenslinien nicht mehr.
  - Pfeil und Text einer Nachricht sind gruppiert; Doppelklick auf den Pfeil bearbeitet den Text.
- Beim Duplizieren wurde ein internes Hilfsfeld mitgespeichert.

## [3.2.1] – 2026-10-26

### Behoben
- Verschieben mit der mittleren Maustaste legte unter Linux zusätzlich eine Sticky Note mit dem zuletzt markierten Text
  an (Einfügen der „Primary Selection“).

## [3.2.0] – 2026-10-26

### Hinzugefügt
- Zusammenarbeit:
  - Cursor-Chat (Taste `/`), Namen an der Auswahl anderer und Anzeige „… schreibt“.
  - Randpfeile für Personen außerhalb der Ansicht, Abwesenheitsstatus, Ansichten der anderen in der Minimap.
  - Mauszeiger anderer ausblendbar, „Alle folgen mir“ (REQ-COLLAB-004, -005, -008).
- Privater Modus: verdeckt sammeln, gemeinsam aufdecken; die Inhalte werden auf dem Server geschützt (REQ-COLLAB-009).
- Schätzrunde mit verdeckten Karten mit Fibonacci-, T-Shirt- und Stunden-Deck (REQ-MOD-004).
- Code-Blöcke mit Syntaxhervorhebung (REQ-ELEM-015).
- Diagramm aus Text (Mermaid-Schreibweise) für Fluss- und Sequenzdiagramme (REQ-ELEM-016).
- 12 neue Formen für Flussdiagramme, UML und IT-Architektur (REQ-ELEM-003).
- Karten: Priorität, Story Points, Ticketnummer und Labels (REQ-ELEM-008).
- Aufgaben-Panel im Board, „Meine Aufgaben“ auf der Startseite, Direktlinks auf Elemente (REQ-PROJ-001, -002).
- Versionsverlauf: Versionen sichern, automatisch alle 30 Minuten, wiederherstellen, als Kopie öffnen (REQ-PROJ-003).
  Neue Datenbank-Migration 4.
- Kartenimport aus CSV, Excel, Jira oder Azure DevOps (REQ-IO-005).
- 31 neue Vorlagen in den Kategorien Softwareentwicklung, Projektmanagement und IT-Service-Management (REQ-TPL-001).

### Geändert
- Duplizieren übernimmt keine privaten Elemente anderer Personen.
- Datenschutz-Vorlage um Versionen und Cursor-Chat ergänzt. Bereits veröffentlichte Datenschutzerklärungen bitte in
  der Administration prüfen und anpassen.

## [3.1.0] – 2026-10-26

### Hinzugefügt
- Virenscan aller hochgeladenen Dateien mit ClamAV; Signaturen aktualisieren sich automatisch, Status in der
  Administration, Sperre von Uploads ohne Scanner, Prüfung des Dateityps (REQ-UPL-001 bis 004).
- Versionierung und automatische Upgrades: Versionshistorie in der Datenbank, Sicherung per `pg_dump` vor Migrationen,
  Datenbanksperre während des Upgrades, Downgrade-Schutz, Hinweis „neue Version“ in offenen Boards (REQ-OPS-001 bis 006).
- Upgrade-Test für Datenbank-Migrationen (`npm run test:upgrade`).
- Impressum und Datenschutzerklärung: Pflege in der Administration mit Vorlagen, öffentliche Seiten und Verlinkung
  (REQ-LEGAL-001).
- Anforderungsdokumentation für alle Funktionen (`docs/anforderungen/`), Beitragsregeln (`CONTRIBUTING.md`).

### Behoben
- Vorlagen-Galerie: Bei „Alle“ wurden die Karten in die Fensterhöhe gestaucht und abgeschnitten; die Galerie scrollt
  jetzt.
- Übersicht auf Smartphones: Kopfzeile war breiter als der Bildschirm.

## [3.0.0] – 2026-10-26

### Hinzugefügt
- E-Mail-Bestätigung bei der Registrierung, Bestätigung geänderter E-Mail-Adressen.
- Sperre von Wegwerf-E-Mail-Adressen, eigene Sperr- und Erlaubnislisten.
- Kennwortrichtlinie nach NIST SP 800-63B mit Stärkeanzeige, optional Abgleich mit Pwned Passwords.
- Zwei-Faktor-Anmeldung (TOTP) mit Wiederherstellungscodes, optional Pflicht für Administratoren.
- Geräteübersicht, Sicherheitsprotokoll, Sicherheitsbenachrichtigungen per E-Mail.
- Erweiterte Benutzerverwaltung (Einladungen, Filter, Sitzungen beenden, 2FA zurücksetzen).
- Long-Polling als automatischer Rückfall, wenn Server-Sent Events blockiert werden.

### Geändert
- Umbenennung in **vibeboard** (Cookie, CSRF-Header `X-Vibeboard`, Speicherschlüssel; alle Nutzer werden einmal abgemeldet).
- Stärkere Kennwort-Hashes (scrypt N=2¹⁷) mit automatischer Umstellung beim Login.
- Strenge Content-Security-Policy und weitere Sicherheits-Header; gehärtete Docker-Container;
  Datenbank-Kennwort im Docker-Setup verpflichtend.

## [2.0.0] – 2026-10-26

### Hinzugefügt
- Benutzerkonten mit Registrierung, Anmeldung, Profil und „Kennwort vergessen“.
- Administration: Übersicht, Benutzer, Boards, Einstellungen, Mailserver mit Testmail.
- Boards mit Besitzer, Mitgliedern (Bearbeiter/Betrachter) und Freigabe per Link.
- Datenhaltung in PostgreSQL mit Migrationen; einmaliger Import der dateibasierten Boards.

### Behoben
- 40 Befunde aus einem Code-Review, u. a. gespeichertes XSS über Element-Attribute, Umleitung von Reset-Links über den
  Host-Header, Datenverlust durch ungültige Zeichen, beschädigte Undo-Historie.

## [1.0.0] – 2026-10-26

### Hinzugefügt
- Kollaboratives Whiteboard: unendliche Leinwand, Sticky Notes, Text, Formen, Verbindungen, Freihand, Frames, Karten,
  Tabellen, Mindmaps, Bilder, Sticker, Links, Kommentare.
- Echtzeit-Zusammenarbeit mit Live-Cursorn, Folgen-Modus, Reaktionen und Laserpointer.
- Timer, Abstimmungen, Präsentationsmodus.
- Über 35 Vorlagen, Export als PNG, SVG, PDF und JSON.
