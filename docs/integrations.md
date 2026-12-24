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

## Files from Nextcloud and WebDAV

People put files from their own account on a board. vibeboard only reads and stores a copy; later changes to the original don't
arrive on the board.

1. Set `CREDENTIALS_KEY` to at least 32 random characters (`openssl rand -hex 32`) and restart. vibeboard encrypts the stored
   credentials with it. Keep it separate from database backups. If it changes, everyone reconnects their account.
2. Add the servers under *Administration → Integrations* and turn the feature on. For Nextcloud, enter the address of the start page;
   for other WebDAV servers, the folder to use as the top level.
3. On a board, choose *Export & import → File from Nextcloud or WebDAV*. With Nextcloud, people sign in on their own Nextcloud page,
   and vibeboard receives an app password. Alternatively, and with other WebDAV servers, they enter a username and password.

- Tick *internal network* for servers with private addresses or without HTTPS. The machine vibeboard runs on (loopback and its own addresses) and cloud
  metadata addresses stay blocked: a Nextcloud on the same host is reachable only if it has an address of its own, such as a container's. For a certificate from your own CA, point Node.js to it with `NODE_EXTRA_CA_CERTS`.
- vibeboard doesn't follow redirects, so enter the final address. The address of a server can't be changed later; remove the server
  and add it again.
- Size limits, virus scan and storage quota are the same as for uploads. A folder shows up to 2000 entries. SVG files can't be inserted.
- Disconnecting deletes the credentials and revokes an app password issued through the browser sign-in. Removing a server or turning
  the feature off, and deleting or disabling an account, deletes the credentials and revokes such app passwords in the background. This is
  tried once: if Nextcloud doesn't respond, the app password remains and can be deleted there under *Settings → Security*. Passwords people
  entered themselves are never revoked.
- Failed sign-ins are limited to 10 in 15 minutes per server and username, and appear in the security log without the username. To Nextcloud,
  all sign-ins come from vibeboard's address, so its brute-force protection may slow down everyone; if that happens, exempt that address there.

Tested against a replica of the calls used, not against a real Nextcloud or other WebDAV servers.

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
