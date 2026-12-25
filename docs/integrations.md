# Integrations

## Jira and Azure DevOps

Cards can stay in sync with tickets in both directions.

**Set up the connection** under *Administration → Integrations*:

| Service | Address | User | Token |
|---|---|---|---|
| Jira Cloud | `https://company.atlassian.net` | e-mail address | API token |
| Jira Data Center | your instance | empty | personal access token |
| Azure DevOps | `https://dev.azure.com/organization` | empty | personal access token (Work Items: read & write) |

Only administrators decide which board shows which tickets. Everyone who can edit a connected board can read and change the
tickets of its query and create tickets in its project, so limit the token to the projects it needs and check who has access to
the board. *Administration → Integrations* lists all connected boards. Links that were not created by an administrator (possible
before 4.28.1) stay paused until you approve them there.
Tokens are stored in the database like the mail server password, so protect your backups.

**Connect a board** as an administrator with *Export & import → Connect Jira / Azure DevOps*. You need edit access to the board.
Editors can then sync, create tickets and disconnect the board. Enter a JQL or WIQL query. A project is required for
Azure DevOps, and for Jira if you want to create tickets from cards.

**What happens:** The sync runs every five minutes or on demand.

- Query results become cards. Title, description, status, due date, priority and labels sync both ways. Azure DevOps work item
  types without a date field keep their date on the card only, and the sync reports it. A card holds eight labels at most; further
  labels stay on the ticket.
- Assignees sync only from the ticket to the card.
- If both changed, the ticket wins and the sync reports a conflict.
- Jira status changes use allowed transitions. An unreachable status is reported, and the card returns to the ticket's status.
- *Create as ticket* on a card creates a Jira task or an Azure DevOps task.
- A deleted card comes back as long as its ticket matches the query. Tickets are never deleted.

Tested against a replica of the REST calls used, not against real Jira or Azure DevOps instances.

## Office documents

PDF pages can always be placed on a board. For Word, Excel, PowerPoint and OpenDocument files, run the optional
[Gotenberg](https://gotenberg.dev) service, which converts them to PDF inside your installation:

```bash
docker compose --profile office up -d
```

and set `OFFICE_CONVERTER_URL=http://gotenberg:3000` in `.env`. Gotenberg needs about 1 GB of memory.
It runs in its own network without internet access and is reachable only from vibeboard.

## Encrypted credentials

vibeboard stores credentials for other services: the mail server, LDAP and Keycloak, image search, the AI service, Jira and Azure DevOps, webhook addresses,
and people's Nextcloud and WebDAV accounts. With `CREDENTIALS_KEY` set, they are encrypted in the database (AES-256-GCM).

**Turn it on:** Set `CREDENTIALS_KEY` to at least 32 random characters (`openssl rand -hex 32`) and restart (see below). Existing credentials are
encrypted on startup, new ones when saved. Then:

- Keep the key separate from database backups. A backup without the key doesn't reveal the credentials, and doesn't restore them either.
- **Older backups still contain the credentials in plain text**, including the one made automatically before the upgrade to 4.50.0. Once you
  have switched, change the affected passwords, tokens and webhook addresses at the respective services, and delete old backups you no longer need.

**Change the key:** Set `CREDENTIALS_KEY` to the new key and `CREDENTIALS_KEY_OLD` to the previous one, and restart. Everything is
re-encrypted on the first startup with the new key, and the server log then says `Zugangsdaten verschlüsselt` once, with the number of entries (from log level
`info`; not if no credentials are stored). Only remove `CREDENTIALS_KEY_OLD` after you have seen that line and the overview in the administration shows no
notice about credentials. If the line is missing although credentials are stored, check that the app was restarted with the new key.

**Restart so that the key takes effect:** with Docker Compose `docker compose up -d` (`docker compose restart` doesn't read the `.env` again), on Kubernetes
`kubectl rollout restart` on the deployment. With Helm, changing `auth.credentialsKey` restarts the app by itself.

**Lost key:** The server starts, and signing in with a password keeps working. Mail, LDAP and Keycloak sign-in, image search, AI features, trackers and webhooks
report that their credentials have to be entered again, and *Administration → Overview* lists what is affected. Nothing is overwritten or
deleted until you do: with the right key, everything works again after a restart. For Jira and Azure DevOps, use *Replace token …* under
*Administration → Integrations*; connected boards stay connected. Remove webhooks and set them up again. Keep at least one administrator with a local password.

**Not encrypted:** two-factor secrets, because a lost key would lock everyone out who uses them, and an internal key for element
identifiers, without which no board could be opened. Account passwords and access tokens are stored only as hashes.

**Going back to a version before 4.50.0:** older versions can't read encrypted credentials. Restore the backup made before the upgrade.

## Files from Nextcloud and WebDAV

People put files from their own account on a board. vibeboard only reads and stores a copy; later changes to the original don't
arrive on the board.

1. Set `CREDENTIALS_KEY` (see [Encrypted credentials](#encrypted-credentials)). If it is lost, everyone reconnects their account.
2. Add the servers under *Administration → Integrations* and turn the feature on. For Nextcloud, enter the address of the start page;
   for other WebDAV servers, the folder to use as the top level.
3. On a board, choose *Export & import → File from Nextcloud or WebDAV*. With Nextcloud, people sign in on their own Nextcloud page,
   and vibeboard receives an app password. Alternatively, and with other WebDAV servers, they enter a username and password.

- Tick *internal network* for servers with private addresses or without HTTPS. The machine vibeboard runs on (loopback and its own addresses) and cloud
  metadata addresses stay blocked: a Nextcloud on the same host is reachable only if it has an address of its own, such as a container's. For a certificate from your own CA, point Node.js to it with `NODE_EXTRA_CA_CERTS` ([example for Docker Compose](authentication.md#certificates-from-your-own-ca)).
- vibeboard doesn't follow redirects, so enter the final address. The address of a server can't be changed later; remove the server
  and add it again.
- Size limits, virus scan and storage quota are the same as for uploads. A folder shows up to 2000 entries. SVG files can't be inserted.
- Disconnecting deletes the credentials and revokes an app password issued through the browser sign-in. Removing a server or turning
  the feature off, and deleting or disabling an account, deletes the credentials and revokes such app passwords in the background. If
  Nextcloud doesn't respond, vibeboard tries again about every hour for up to seven days and keeps the app password encrypted until then.
  After that, it can be deleted there under *Settings → Security*. Passwords people entered themselves are never revoked.
- Failed sign-ins are limited to 10 in 15 minutes per server and username, and appear in the security log without the username. To Nextcloud,
  all sign-ins come from vibeboard's address, so its brute-force protection may slow down everyone; if that happens, exempt that address there.

Tested against a replica of the calls used, not against a real Nextcloud or other WebDAV servers.

## AI features

People can have selected content summarized, notes grouped, texts translated, and diagrams or mind maps created from a description. All of
this is off until the administration enters a service. vibeboard doesn't come with a provider, a model or a key.

1. Under *Administration → Integrations → AI features*, choose the interface: *OpenAI-compatible chat interface* (offered by many
   providers and by programs for self-hosted models) or *Anthropic Messages API*.
2. Enter the base address, the model name and, if the service needs one, the API key. For the OpenAI-compatible interface, the address usually ends in
   `/v1`; vibeboard adds `/chat/completions`. For the Anthropic Messages API, enter the address without `/v1/messages`.
3. Save, use *Test saved connection*, then turn the feature on.

**What is sent:** the texts of the selected notes, text elements, shapes, cards (title and description), frames (title), connectors and
tables, or for diagrams the description a person types. Before sending, a dialog shows the host, the model and exactly these texts. Not sent
are names from fields such as author or assignee, person columns in tables, the names of the board and the person, element identifiers, private
and hidden content, synchronized copies, documents, code, files, images and comments. Names that someone wrote into a text are sent with it.

**Who may use it:** people with an account who may edit and copy the board. Guests can't, and neither can anyone on archived boards or in
incognito mode. Owners can turn AI off for a board in the share dialog. Confidentiality levels can forbid it; levels that already
blocked links, guests or copying before 4.54.0 forbid it after the upgrade.

- The server makes the requests, never the browser. The key isn't sent to any browser and doesn't appear in logs; with `CREDENTIALS_KEY` it is
  encrypted in the database (see [Encrypted credentials](#encrypted-credentials)). If the interface or address changes, enter the key again.
- Tick *internal network* for services with private addresses or without HTTPS. The machine vibeboard runs on (loopback and its own
  addresses) stays blocked: a model on the same host needs an address of its own, such as a container's. vibeboard doesn't follow redirects.
- Limits: requests per person and in total per hour, characters per person and in total per day, simultaneous requests, and the longest wait.
  The counters are in memory and start over after a restart. With several people waiting for slow models, raise the read timeout of the
  reverse proxy above the longest wait.
- Answers are checked strictly and only used as plain text. Models still make mistakes, and text on a board can try to
  influence a model: results are always shown first and change nothing until someone inserts them.
- What the service does with the texts is up to its operator. Settle data processing first and extend the privacy policy (template under
  *Administration → Legal*).

Tested against a replica of both interfaces, not against real services.
- Owners can turn AI off for a board under *Share*. This alone is not reliable protection: anyone who may copy the board owns the copy and can allow AI there. Restrict copying as well, or use a confidentiality level.

## draw.io, PowerPoint and Visio

Import `.drawio`, `.pptx` and `.vsdx` files from the board's export menu or as a new board from the home page. Compressed draw.io files
and several pages work. The old `.ppt` format doesn't. PowerPoint charts and SmartArt aren't imported; the count of skipped
items is shown.

The PowerPoint export creates one slide per frame. Exported files open in LibreOffice; PowerPoint itself hasn't been tested.

The Visio import turns each page into a frame with editable shapes, texts and connectors, including position, size, rotation and colors.
Unknown shapes become a rectangle with their text. A dialog lists what is missing or simplified, for example embedded objects,
gradients, hidden layers, background pages and images in other formats than PNG, JPEG and GIF. Macros, embedded objects and external
references are never read. The older `.vsd` format isn't supported. The import was tested with files built to match the format, not with
files saved by Visio.

The Visio export (`.vsdx`) puts the whole board on one page. It has been opened in LibreOffice Draw; Visio itself hasn't been tested.

The BPMN export (`.bpmn`) writes the BPMN shapes of the board, the selected frames or the selection as BPMN 2.0 XML including the
diagram layout. The structure was checked against the BPMN 2.0 XML schema; other BPMN tools haven't been tested. A dialog lists what
couldn't be expressed in BPMN. There is no BPMN import.

The PlantUML import reads a fixed subset of the syntax in the browser. It never runs the preprocessor (`!include`, `!define`) and
contacts no server. Skipped lines are listed with their line numbers.
