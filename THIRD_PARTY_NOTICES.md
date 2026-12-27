# Hinweise zu Inhalten Dritter

vibeboard steht unter der MIT-Lizenz (siehe `LICENSE`). Einige Bestandteile stammen von Dritten oder basieren auf
Arbeiten Dritter. Für sie gelten die folgenden Lizenzen.

## Icons

Ein Teil der Icon-Pfade in `public/js/util.js` stammt aus den Icon-Sets **Lucide** (https://lucide.dev) bzw.
**Feather** (https://feathericons.com) oder ist an sie angelehnt.

Die Allgemeinen Symbole in `public/vendor/icons/tabler-outline-3.50.0.json` stammen unverändert aus **Tabler Icons**
(https://tabler.io/icons, npm-Paket `@tabler/icons` 3.50.0, nur Umrissvarianten). Die Datei erzeugt `scripts/build-icons.js`,
das Skript prüft dabei die Lizenz des Pakets. Die Kategorie „Brand“ und weitere Marken und Figuren fehlen mit Absicht (`NAME_OUT` im Skript): Das sind Logos Dritter, an denen die
MIT-Lizenz keine Markenrechte einräumt. Der Lizenztext liegt in `public/vendor/icons/LICENSE` und wird mit ausgeliefert.

Die Fachsymbole unter `public/vendor/symbols/` erzeugt `scripts/build-symbols.js`. Das Skript prüft dabei die Lizenz der Quellen
und schickt jede Zeichnung durch dieselbe Bereinigung wie hochgeladene Dateien (`lib/svg-clean.js`). Die Zeichnungen sind
inhaltlich unverändert, nur als Baumstruktur gespeichert und mit gekürzten Zahlen.

- **Kubernetes** (`kubernetes-….json`): [Kubernetes Icons Set](https://github.com/kubernetes/community/tree/main/icons),
  Copyright The Kubernetes Authors. Lizenziert wahlweise unter Apache-2.0 oder CC-BY-4.0; vibeboard nutzt sie unter der
  **Apache License 2.0** (Text: `public/vendor/symbols/LICENSE-APACHE-2.0`). Übernommen sind alle Symbole in der beschrifteten
  Fassung, ergänzt um Ersatzschriften für das Kürzel. Das Kubernetes-Logo ist nicht enthalten: Es ist eine
  eingetragene Marke der Linux Foundation und nicht Teil des Symbolsatzes.
- **IT und Technik** (`carbon-….json`): [IBM Carbon Icons](https://github.com/carbon-design-system/carbon/tree/main/packages/icons),
  npm-Paket `@carbon/icons` 11.91.0, Copyright IBM Corp., **Apache License 2.0** (Text: `public/vendor/symbols/LICENSE-APACHE-2.0`).
  Nur ausgewählte Kategorien. Logos, Symbole für IBM-Produkte und Symbole mit Namen fremder Marken fehlen mit Absicht
  (`CARBON_OUT` im Skript): Die Lizenz räumt keine Markenrechte ein.
- **Affinity** (`affinity-….json`): [Affinity-Netzwerksymbole](https://github.com/ecceman/affinity) von ecceman, Stand 48d4a4f,
  gemeinfrei unter der **Unlicense** (Text: `public/vendor/symbols/LICENSE-UNLICENSE`). Übernommen sind alle Motive in allen neun
  Stilen, ohne eine doppelte Datei. Überzählige Punkte der Umrisse sind entfernt, Bezeichnungen und Suchwörter
  stammen von vibeboard.
- **Red Hat** (`redhat-….json`): [Red Hat Icons](https://github.com/RedHat-UX/red-hat-icons) 2.3.1 (Satz „standard“, Stand d4f3eaa),
  Copyright Red Hat, Inc., Zeichnungen unter **[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)** (Text:
  `public/vendor/symbols/LICENSE-CC-BY-4.0`). Änderungen: Auswahl ohne veraltete und doppelte Symbole, neu gruppiert, deutsche Namen und
  Suchwörter ergänzt, technisch umgewandelt wie oben beschrieben. Das Red-Hat-Logo und die Marken-Symbole der Quelle („social“) sind
  nicht enthalten. Red Hat ist eine Marke von Red Hat, Inc.; der Name nennt nur die Herkunft. vibeboard steht in keiner Verbindung
  zu Red Hat und wird von Red Hat weder unterstützt noch empfohlen.
- **Cisco** (`cisco-….json`): [Cisco Network Topology Icons](https://www.cisco.com/c/en/us/about/brand-center/network-topology-icons.html),
  Copyright Cisco Systems, Inc. **Nicht unter einer freien Lizenz und nicht unter der MIT-Lizenz von vibeboard.** Cisco erlaubt die
  Nutzung der Netzwerksymbole durch die Allgemeinheit in unverändertem Format ohne weitere Genehmigung
  ([Copyright Use and Policies](https://www.cisco.com/c/en/us/about/brand-center/copyright-use.html), Abschnitt „Networking Element
  Icons“, abgerufen am 27.12.2026) und nur in Netzwerkplänen, nicht als Schmuck. Von 296 Dateien (PMS 3015, EPS) sind 289 enthalten,
  ohne defekte, doppelte und solche mit eingedruckten Notizen. Form und Farbe sind unverändert, nur das Dateiformat ist umgewandelt und
  leerer Rand entfernt (`scripts/convert-cisco.sh`). Das Cisco-Logo ist nicht enthalten. Cisco ist eine Marke von Cisco Systems, Inc.;
  der Name nennt nur die Herkunft. vibeboard steht in keiner Verbindung zu Cisco. Wer vibeboard ohne diese Symbole weitergeben will,
  löscht die Datei und die Einträge des Pakets in `public/js/symbol-files.js` und `public/js/shape-catalog.js`. Symbole auf vorhandenen
  Boards erscheinen dann als leerer Rahmen.
- **Elektrotechnik** (`electrical-….json`) und **Verfahrenstechnik** (`process-….json`): für vibeboard selbst gezeichnet nach
  IEC 60617 und DIN EN ISO 10628-2 (PLT-Stellen nach DIN EN 62424), ohne Vorlagen aus anderen Symbolbibliotheken. Quelle in
  `scripts/symbols/`, Lizenz wie vibeboard (MIT).

Symbole von Herstellern wie AWS, Microsoft Azure, Google Cloud oder VMware sowie Produktbilder von Cisco liefert vibeboard **nicht** mit. Die
Administration kann sie als eigene Formenpakete importieren. Für ihre Nutzung gelten dann die Bedingungen des jeweiligen
Herstellers, die der Betrieb selbst prüft.

### Tabler Icons – MIT License

```
MIT License

Copyright (c) 2020-2026 Paweł Kuna

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Lucide – ISC License

```
ISC License

Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT).
All other copyright (c) for Lucide are held by Lucide Contributors 2022.

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```

### Feather – MIT License

```
The MIT License (MIT)

Copyright (c) 2013-2017 Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Datenlisten

| Datei | Quelle | Lizenz |
|-------|--------|--------|
| `lib/data/disposable-domains.txt` | [disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains) – Liste bekannter Wegwerf-E-Mail-Domains | CC0 1.0 (gemeinfrei) |
| `lib/data/common-passwords.txt` | [SecLists](https://github.com/danielmiessler/SecLists), `Passwords/Common-Credentials/10k-most-common.txt` | MIT, Copyright (c) 2018 Daniel Miessler |

### SecLists – MIT License

```
MIT License

Copyright (c) 2018 Daniel Miessler

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Vorlagen

Die Vorlagen geben bekannte Arbeitsmethoden wieder (z. B. SWOT, Kanban, Eisenhower-Matrix, Ishikawa-Diagramm).
Methoden sind nach unserer Kenntnis frei nutzbar; ihre Namen können Marken ihrer Inhaber sein. Text, Gestaltung und
Umsetzung der Vorlagen sind, soweit nicht anders angegeben, eigene Arbeit.

Zwei Vorlagen sind Adaptionen von Werken unter **Creative Commons Namensnennung – Weitergabe unter gleichen
Bedingungen 3.0 Unported** (CC BY-SA 3.0, https://creativecommons.org/licenses/by-sa/3.0/):

| Vorlage | Original | Änderungen |
|---------|----------|------------|
| Business Model Canvas | „Business Model Canvas“, Designed by: Strategyzer AG, https://www.strategyzer.com | Übersetzungen, an das Original angelehnte Leitfragen, digitales Layout |
| Lean Canvas | „Lean Canvas“ von Ash Maurya, https://leanstack.com (Abwandlung des Business Model Canvas von Strategyzer AG) | Übersetzungen, an das Original angelehnte Leitfragen, digitales Layout |

Diese beiden Vorlagen (die Funktionen `bmc` und `lean` in `public/js/templates.js` und die daraus erzeugten
Board-Inhalte) stehen deshalb ebenfalls unter CC BY-SA 3.0. Die Namensnennung erscheint auch auf dem Board.

Produkt- und Methodennamen gehören ihren jeweiligen Inhabern. Ihre Nennung dient nur der Beschreibung.

## Laufzeit-Abhängigkeiten

Diese Pakete sind nicht im Repository enthalten. Sie werden bei der Installation über npm bezogen.

| Paket | Lizenz |
|-------|--------|
| [pg](https://github.com/brianc/node-postgres) (inkl. pg-pool, pg-protocol, pg-types, pg-connection-string, pgpass, postgres-array, postgres-bytea, postgres-date, postgres-interval, xtend, pg-cloudflare) | MIT |
| split2, pg-int8 | ISC |
| [nodemailer](https://nodemailer.com) | MIT-0 |
| [ldapts](https://github.com/ldapts/ldapts) | MIT |
| [@node-saml/node-saml](https://github.com/node-saml/node-saml) mit xml-crypto, xml-encryption, xml2js, xmlbuilder, xpath, @xmldom/xmldom, @xmldom/is-dom-node | MIT |
| strict-event-emitter-types (von ldapts) | ISC |
| [kerberos](https://github.com/mongodb-js/kerberos) (optional, verwendet die Bibliothek MIT Kerberos) | Apache-2.0 |
| node-addon-api, prebuild-install und dessen Abhängigkeiten (von kerberos, zum Bauen) | MIT, ISC, BSD, Apache-2.0 |
| [uqr](https://github.com/unjs/uqr) (QR-Codes für die Zwei-Faktor-Einrichtung) | MIT |
| [acorn](https://github.com/acornjs/acorn), acorn-walk (nur Entwicklung: Prüfung der Übersetzungen) | MIT |
| [@tabler/icons](https://github.com/tabler/tabler-icons) (nur Entwicklung: Quelle der Symboldatei, im Betrieb nicht nötig) | MIT |
| `@napi-rs/canvas` (optional von pdfjs-dist; wird im Docker-Image nicht installiert) | MIT |
| [pdfjs-dist](https://mozilla.github.io/pdf.js/) (Mozilla pdf.js – Vorschau von PDF-Anhängen im Browser; der Server liefert die Dateien `build/pdf.min.mjs` und `build/pdf.worker.min.mjs` unverändert unter `/vendor/pdfjs/` aus, der Lizenztext liegt im Paket; Copyright Mozilla Foundation, https://www.apache.org/licenses/LICENSE-2.0) | Apache-2.0 |

Die Docker-Konfiguration verwendet die öffentlichen Images `node` (Node.js, MIT), `postgres` (PostgreSQL License),
`clamav/clamav` (ClamAV, GPL-2.0) und optional `axllent/mailpit` (MIT). Das Anwendungs-Image enthält zusätzlich die
PostgreSQL-Clientprogramme (`pg_dump`, PostgreSQL License) aus den Alpine-Paketquellen. ClamAV läuft als eigenständiger
Dienst und wird über das Netzwerkprotokoll angesprochen; es ist nicht Teil des vibeboard-Codes. Für diese Images gelten
die Lizenzen ihrer Herausgeber.

## Externe Dienste

Optional (in der Administration abschaltbar, standardmäßig aus): Abgleich neuer Kennwörter mit der Datenbank von
[Have I Been Pwned](https://haveibeenpwned.com/Passwords) über die Pwned-Passwords-API. Übertragen werden nur die
ersten fünf Zeichen eines SHA-1-Hashs (k-Anonymität).

## Schriften und Emojis

vibeboard liefert keine Schriftdateien aus. Texte und Emojis werden mit den Schriften des Betriebssystems bzw.
Browsers dargestellt.

## Diagramm aus Text, Methoden und Vorlagen

- **Diagramm aus Text** versteht die Schreibweise der Diagrammsprache von [Mermaid](https://mermaid.js.org/)
  (Open-Source-Projekt, MIT-Lizenz). vibeboard enthält keinen Code von Mermaid; Parser und Layout sind eine eigene
  Umsetzung. Der Name wird nur genannt, um die unterstützte Schreibweise zu beschreiben.
- Die Vorlagen bilden allgemein bekannte Methoden nach, die nach unserer Kenntnis frei nutzbar sind (z. B. Schätzrunden mit
  verdeckten Karten, RACI, SIPOC, Event Storming, C4-Kontextdiagramm, Service Blueprint, Ist/Ist-nicht-Analyse). Inhalte, Texte und
  Gestaltung sind eigene Werke. Die Begriffe der Prozesse (z. B. Incident-, Problem- und Change-Management) folgen dem
  allgemeinen Sprachgebrauch; es werden keine Inhalte aus lizenzpflichtigen Rahmenwerken übernommen.
- Die Formen (Server, Container, Firewall usw.) und Programm-Symbole sind eigene Zeichnungen. Symbole von Herstellern
  sind nur enthalten, wenn deren Lizenz die Weitergabe erlaubt (siehe Fachsymbole oben).
