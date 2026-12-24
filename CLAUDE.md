# Hinweise für Claude Code

vibeboard ist ein selbst gehostetes, kollaboratives Whiteboard (Node.js, PostgreSQL, Frontend ohne Build-Schritt).
Überblick: [README.md](README.md). Anforderungen: [docs/anforderungen/](docs/anforderungen/README.md).

## Verbindliche Regeln bei jeder neuen oder geänderten Funktion

@CONTRIBUTING.md

Kurz: Anforderung in `docs/anforderungen/` ergänzen → Version in `package.json` erhöhen → CHANGELOG → Schemaänderungen
nur als neue Migration (+ Seed in `scripts/test-upgrade.js`, Test muss bestehen) → README/Datenschutz-Vorlage
aktualisieren → testen.

## Technische Eckpunkte

- Server: `server.js`, Module in `lib/`, REST-Routen in `lib/routes/`. Keine Frameworks.
- Datenbank-Migrationen: `MIGRATIONS` in `lib/db.js` (nur anhängen). Upgrade-Ablauf: `lib/version.js`.
- Echtzeit: Server-Sent Events mit Long-Polling-Rückfall (`lib/boards.js`, `public/js/sync.js`).
- Ändernde API-Aufrufe brauchen den Header `X-Vibeboard: 1`; im Frontend immer `api()` aus `public/js/util.js` verwenden.
- Formeln in Tabellen: `public/js/table-formula.js` (eigener Parser, nur beim Anzeigen gerechnet; `npm run test:formula`).
- Feldtypen der Tabellenspalten: `public/js/table-fields.js` (gemeinsam für Browser und Server; der Zellinhalt bleibt immer Text).
- Inhalte für Menschen ohne Zugriff (Einbettung `lib/embeds.js`, Vorlagenlink `lib/template-links.js`): Ob ein Element hinausgeht, entscheidet `boards.isPublic`, nie eine erfundene Kennung in `canSeeElement`. Welche Felder, steht in `lib/public-content.js`. Neue Elementfelder dort unter `SHOWN`, `EDITED` oder `WITHHELD` eintragen, `npm run test:ops` meldet vergessene.
- Einzeiliger Freitext, den andere sehen: `lib/plain-text.js`, keine eigenen Ausdrücke.
- Rechte entziehen: erst schreiben, dann sofort `boards.kickUser`, erst danach aufräumen (`tidyUp`).
- Board-Operationen (Rechte, Umfang der Verteilung) im Speicher prüfen: `npm run test:ops`.
- Visio-Export: `public/js/vsdx-export.js` (`npm run test:vsdx -- datei.vsdx` schreibt eine Probedatei zum Ansehen).
- BPMN-Export: `public/js/bpmn-export.js` (nur BPMN-Formen, Nicht-Abbildbares in `notes` melden statt weglassen). PlantUML: `public/js/plantuml-parse.js` (fester Teil, jede Zeile einmal von links nach rechts, nichts wird nachgeladen). Farbschemata: `public/js/frame-styles.js` rechnet, `frame-style-dialog.js` bedient. `npm run test:diagrams -- datei.bpmn` schreibt eine Probedatei.
- Kartenansichten (Kanban, Zeitleiste, Matrix): `public/js/card-groups.js` ordnet und filtert, `public/js/card-views.js` zeichnet. Organigramm: `public/js/org-parse.js` rechnet, das Ergebnis ist eine Mindmap (`npm run test:cards`).
- Umwandeln, Form in Linie, Lasso: `public/js/convert.js` rechnet (`npm run test:convert`), `public/js/element-tools.js` bedient. Hintergrundfarbe: `boardBackground`/`inkOn` in `public/js/util.js`.
- Abgleich gleichzeitiger Änderungen: `public/js/merge.js` (`npm run test:sync`).
- Abstimmungen: `lib/voting.js` (Zustand, Schwärzung je Person), im Browser `public/js/vote-rules.js` und `collab.js`.
- Inkognito-Modus: Neue Routen (lesend und schreibend) und Operationen sind darin gesperrt, bis `INCOGNITO_READS`, `INCOGNITO_ROUTES` bzw. `INCOGNITO_OPS` in `lib/boards.js` bewusst ergänzt sind; `test:ops` und `test:access` erzwingen die Einordnung. Kennungen aus Browsern (Verbindung, Eingabeschritte) nie an andere Personen weitergeben (`connId`, `forOthers`). Was eine Person nennt, geht über `announce` statt `broadcast` hinaus. Elemente gehen nur in der Form von `ElementForm.tidy` (`public/js/element-form.js`) hinaus; der Vergleichstest in `test:ops` meldet jede Spur. Tests melden sich mit `incognito=1` am Live-Stream an, sonst gelten sie als Fenster von vor 4.39.
- Zustimmungsskala: `lib/scales.js` (Einzelstimmen nur im Sitzungszustand, Ansicht je Person; Stimmen nie mit `schedule` oder `broadcastOps` melden, nur über `sendScaleVotes`; Zeiger und Auswahl hält `isOpenScale` zurück). Wendekarten (`back`, `flipped`) und Klebepunkte (`glue`, `anchor`): `public/js/widgets.js`; gezeichnet und exportiert wird die obere Seite über `faceOf`.
- Alte Stände gehen nur über `versionView` in `lib/boards.js` hinaus (heutige und damalige Sichtbarkeit), im Browser `public/js/replay.js`. Gliederung der Frames: `public/js/outline.js` (`npm run test:cards`). Am Rand Angeheftetes (`edge-pins.js`) steht nur im Browser.
- Gemeinsames Tippen: `public/js/text-ops.js` (Umrechnen), `public/js/text-runs.js` (Formatierung einzelner Wörter), `lib/text-log.js` (Server), `public/js/text-sync.js` (Browser) (`npm run test:text`).
- Browsertests: `scripts/browser/` (`npm run test:browser`, einzeln mit `-- name`), Lasttest: `npm run test:load`.
- Gesperrte Prüfungen: `public/js/review-area.js` entscheidet für Browser und Server, was dazugehört, `lib/review-content.js` führt die Sperren. Neue Wege, Elemente oder ihre Vorschaubilder zu ändern, müssen `reviewContent.held`/`heldDiffers` beachten.
- Kommentare: Aktionen in `lib/comments.js`, persönliche Kennzeichen in `lib/comment-marks.js`, @Name in Elementen in `lib/text-mentions.js`.
- Folgen über Boards: `lib/follow-next.js` antwortet in jedem Fall ohne Recht gleich leer. Profilbilder: `lib/profiles.js`, im Browser immer über `avatar`/`withAvatar` aus `public/js/avatars.js`.
- Board-Elemente werden in `lib/sanitize.js` (Server) und `safeEl()` in `public/js/render.js` (Darstellung) geprüft.
- Abmeldung nach Untätigkeit: `sessions.active_at` ändern nur neue Sitzungen und `POST /api/auth/activity` (`lib/auth.js`, `public/js/idle.js`). Kein anderer Abruf darf sie verlängern. Offene Boards senden `X-Vibeboard-User`; `requireUser` lehnt andere Personen ab (`other_user`). Eigene `fetch`-Aufrufe im Board brauchen `personHeader()`.
- Vorlagenlinks: `lib/template-links.js`; Sammelaktionen: `lib/board-bulk.js` (Rechte je Board, vor jedem Schreiben erneut). Kopien vieler Boards: `lib/copy-queue.js`, ganze Ordner als Vorgang in `lib/folder-copy.js`.
- Bereichsvorlagen: `lib/area-templates.js` (Inhalt wie beim Vorlagenlink, ohne Dateien), Verweise zwischen Boards `lib/board-links.js`, lange Vorgänge `lib/copy-jobs.js`. Vorlagenpakete: `lib/template-package.js` begrenzt und speichert, gerechnet wird nur in `lib/template-package-worker.js`, in einem eigenen Prozess (`lib/side-process.js`): Reicht der Speicher in `JSON.parse` nicht, beendet V8 auch aus einem Thread heraus den ganzen Server (`npm run test:packages`).
- Ton und Video: `MEDIA` in `lib/files.js`; große Inhalte immer über `lib/send-stored.js` ausliefern, Rechte vor jedem Aufruf. Dateien annehmen mit `readRaw(…, { steady: true })` (Mindesttempo statt fester Frist). Sprachnachrichten liegen in `comment_images` (`duration_ms`), im Browser `public/js/voice.js`.
- Fremde Links im Browser immer über `openLink` aus `public/js/open-link.js` öffnen, nie direkt mit `window.open`. QR-Codes: `public/js/qr.js` (`npm run test:qr`).
- Displays ohne Konto: `lib/displays.js` prüft bei jedem Abruf und zusätzlich regelmäßig (`sweep`) Frist, Vorgaben und das Recht der koppelnden Person; der Inhalt geht nur über `embeds.deliver` hinaus. Einbettung und Display zeichnen beide mit `public/js/board-viewer.js`.
- Standardansicht: `cleanStartView`/`fixedStart` in `lib/boards.js`, im Browser `public/js/start-view.js`. Der Fokus ist nur Anzeige, nie Zugriffsschutz.
- Notizen zum Board: `lib/board-notes.js` (Stand über `rev`), `public/js/board-notes.js` (Oberfläche), `public/js/note-state.js` (Zusammenführen, `npm run test:text`). Live geht nur `rev` hinaus, nie der Text. Titel von Verweisen stehen nur in der Anzeige (`data-target`), nie im gespeicherten Text.
- Dokumente auf dem Board (Art `doc`): Der Inhalt hängt unter einem Symbol am Element (`lib/doc-body.js`) und geht nur hinaus, wo ihn jemand mit `plain` oder `pack` ausdrücklich holt; am Element stehen nur Titel, Anfang, Länge und Stand (`docRev`). Lesen und Speichern: `lib/board-docs.js` (über `applyOps`, damit alle Sperren gelten). Aufbau und Markdown: `public/js/doc-format.js` (`npm run test:docs`), Ansicht `public/js/board-doc.js`, Kopien in andere Boards und Exporte im Browser über `bringDocs` in `public/js/doc-copy.js`. Zu Großes lehnt `refusal` ab, gekürzt wird nie; Ausdrücke in `doc-format.js` müssen bei langen Zeichenfolgen gerade wachsen (Laufzeitfälle in `test:docs`).
- Synchronisierte Kopien (Art `synced`): Am Element steht nur `syncRef`, das Ziel nur in `synced_areas`. Inhalt gibt es allein über `lib/synced.js`, je Person und in der Form von `public-content.shown`; ohne Recht fehlt die Kennung in der Antwort, ohne Grund. `lib/synced-watch.js` meldet Änderungen: Was Rechte an einem Board ändert, muss `kickUser`, `kickWhere` oder `kickChanged` aufrufen, auch wenn niemand das Board offen hat. Trennt es niemanden (Kopiersperre, Stufe), dann `syncedWatch.touched(id, true)`. In `read` gilt: rechnen mit Pausen, danach prüfen (`cut`), ab dort kein `await`. `later` nennt nur, was die Person sehen darf. Elemente im Speicher nie an Ort und Stelle ändern, sondern ersetzen: Ihre Prüfsummen hängen am Objekt. Gezeichnet wird Inhalt nur, wo jemand `synced` mitgibt (`renderEnv`, `exportLook`), sonst der Platzhalter.
- Vertraulichkeitsstufen: `lib/board-classes.js`; die Grenzen setzen Trigger in der Datenbank durch (Migration 34). Neue Wege, ein Board zu öffnen oder zu kopieren, dort aufnehmen, Kopien erben die Stufe über `classFrom`.
- Verborgenes auf nicht geladenen Boards: `lib/concealed-rows.js`, nie nur die Lage prüfen. Externe Teammitglieder: Listen von Personen immer durch `lib/externals.js` (`knows`, auf Boards `hiddenOn`) führen; Verfasstes behält seinen Namen. Stufen: Sperren und Reihenfolge stehen bei `change` in `lib/board-classes.js`; was Stufen oder Links schreibt, läuft über `db.again`.
- Neuigkeiten: `lib/board-news.js`. Aktivitätsfeed: `lib/feed.js`, nur Tage, keine Uhrzeiten, nichts aus dem Inkognito-Modus.
- Arbeitsbereiche (Rolle für alle enthaltenen Boards): `lib/workspaces.js`, Oberfläche `public/js/workspaces.js`. In die Rechte fließen sie nur über `ownRole` in `lib/boards.js` ein; SQL, das Rechte nachbildet, nutzt `join`/`reaches` aus `lib/workspace-access.js`, nie eigene Abfragen auf `workspace_members`. Sperrreihenfolge: Board, Arbeitsbereich, Teams und Teammitglieder.
- Verbinden mit einem Board (`/events`): `boards.arriving` vor der letzten Rechteprüfung, danach bis `boards.join` kein `await`. Nach einem `await` in `/ops` zählt `client.ended`.
- Beitritt zu Teams per Domain oder Link: `lib/team-join.js`; `team_left` verhindert die Wiederaufnahme.
- Öffentliche API: `lib/routes/api-v1.js` (Routen), `lib/api-elements.js` (zugesagtes Format, Positivlisten), `lib/api-tokens.js`. Format in `docs/openapi.yaml` und `docs/api.md` mitpflegen.
- Eigene Formen von Personen und Teams: `lib/routes/own-shapes.js` (Rechte, Grenzen), `public/js/own-shapes.js`; auf dem Board liegt immer eine Bild-Kopie, nie ein Verweis auf das Paket. Prüfung einer Portion SVG-Dateien gemeinsam mit den Paketen der Administration: `lib/shape-upload.js` (rechnet in `lib/svg-worker.js`, nie im Server selbst und nie in einer Transaktion).
- Voreinstellungen der Werkzeuge: `lib/tool-presets.js` (Positivliste je Werkzeug), `public/js/tool-presets.js`. Neue Elemente aus Werkzeugen übernehmen Vorgaben über `toolLook` in `public/js/core.js`.
- Zellrahmen: `TableOps.edge` in `public/js/table-ops.js` entscheidet für Board und alle Exporte. Überschriften: `headingLevel` in `public/js/render.js`.
- Bildsuche: `lib/image-search.js` spricht nur mit Hosts des Anbieters, der Browser nie (Test: `scripts/test-link-preview.js`).
- Dateien aus Nextcloud und WebDAV: `lib/cloud-files.js` (Abrufe nur an eingetragene Server über `request`, keine Weiterleitungen, Pfade über `cleanPath`), Zugangsdaten nur über `lib/secret-box.js` (Schlüssel `CREDENTIALS_KEY`, `bind` nennt Person, Server und Adresse); gelöscht werden sie nur über `takeAccounts` + `revokeLater`, `forgetUser` oder `forgetAll`, damit App-Kennwörter widerrufen werden. Private Netze: `resolveListed` in `lib/net-guard.js`, nur für von der Administration eingetragene Server. Nachgebauter Server für Tests: `scripts/fake-cloud.js`, eigene Serverprozesse erreichen ihn als `nextcloud.test` über `scripts/local-cloud.js`, Fälle in `scripts/cloud-files-cases.js` (`npm run test:link`).
- Zugangsdaten zu anderen Diensten: `lib/credentials.js` (wo sie liegen, Bindung, Verschlüsseln beim Start). Neue Geheimnisse dort aufnehmen, vor Gebrauch `assertReadable` bzw. auf `null` prüfen, nie mit leerem Kennwort weitermachen. Fälle in `scripts/credentials-cases.js` (laufen in `test:access`).
- Aufbewahrungspflicht: `lib/legal-hold.js`, durchgesetzt von Triggern (Migration 38). Neue Tabellen mit Inhalten eines Boards brauchen dort einen Trigger (neue Migration) und einen Platz in `lib/legal-export.js`; was eine Person verrät, in `strip` streichen; Kopien von Elementen gehen nur durch `names(…).clean` hinaus. Halb angelegte Boards mit `boards.discard` entfernen. Texte beim Löschen versprechen keine endgültige Vernichtung.
- Visio-Import: `public/js/vsdx-import.js` (Grenzen in `LIMITS`; was je Verwendung einer Schablone anfällt, muss über `spend` gegen das Budget der Datei zählen; Nicht-Abbildbares in `notes` melden statt weglassen), Proben in `scripts/vsdx-samples.js`. `NameU="vb-…"` aus dem Export kennzeichnet die Art für den Wiederimport. Fremdes XML immer mit `public/js/xml-tree.js` lesen, Archive mit den Grenzen von `readZip`.
- Uploads (Bilder als Data-URL) laufen durch `lib/uploads.js` (Dateityp + ClamAV).
- Content-Security-Policy erlaubt keine Inline-Skripte und keine fremden Quellen.
- Texte: Quellsprache Deutsch, im Browser mit `T` aus `public/js/i18n.js` markiert, Wörterbücher in `public/i18n/`
  (`npm run check:i18n`). Server und E-Mails übersetzen beim Ausgeben über `lib/i18n.js`.
- Ohne Build fällt ein vergessener Import erst im Browser auf: `npm run check:names` meldet unbekannte Namen und fehlende Exporte.
