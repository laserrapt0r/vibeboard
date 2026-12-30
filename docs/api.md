# REST API

With personal access tokens, scripts and programs can read and change boards. The API lives under `/api/v1` and is **off by
default**. An administrator turns it on under *Administration → Integrations → Public API*.

The full description of all fields is in [openapi.yaml](openapi.yaml) (OpenAPI 3.1).

## Quick start

1. Open the user menu, *Security & devices*, *New access token …*. Choose a name, the scope and how long it is valid, and
   confirm with your password. The token is shown once. Copy it now.
2. Call the API:

```bash
export VB=https://board.example.org
read -rs TOKEN   # paste the token; it doesn't end up in the shell history

curl -H "Authorization: Bearer $TOKEN" "$VB/api/v1/boards"
```

```json
{
  "items": [
    { "id": "aB3dE5fG7h", "name": "Roadmap", "role": "owner", "owner": "Anna", "tags": ["In progress"], "description": "Plans for 2027", "icon": "🚀", "status": "review", "classification": "Internal", "archived": false, "createdAt": "2026-11-02T08:15:00.000Z", "updatedAt": "2026-12-01T10:30:00.000Z" }
  ],
  "nextCursor": null
}
```

## Examples

```bash
AUTH="Authorization: Bearer $TOKEN"
JSON="Content-Type: application/json"

# Create and rename a board
curl -H "$AUTH" -H "$JSON" -d '{"name":"Weekly report"}' "$VB/api/v1/boards"
curl -X PATCH -H "$AUTH" -H "$JSON" -d '{"name":"Report, week 51"}' "$VB/api/v1/boards/$BOARD"

# Read sticky notes and cards, 100 per page
curl -H "$AUTH" "$VB/api/v1/boards/$BOARD/elements?type=sticky,card&limit=100"

# Add a sticky note and a card
curl -H "$AUTH" -H "$JSON" -d '{"type":"sticky","x":0,"y":0,"text":"Hello"}' "$VB/api/v1/boards/$BOARD/elements"
curl -H "$AUTH" -H "$JSON" -d '{"type":"card","x":300,"y":0,"title":"Check backups","priority":"high","due":"2027-01-15"}' \
  "$VB/api/v1/boards/$BOARD/elements"

# Connect two elements
curl -H "$AUTH" -H "$JSON" -d "{\"type\":\"connector\",\"from\":{\"elementId\":\"$A\"},\"to\":{\"elementId\":\"$B\"}}" \
  "$VB/api/v1/boards/$BOARD/elements"

# Add a table, then change one cell (rows and columns count from 0)
curl -H "$AUTH" -H "$JSON" -d '{"type":"table","x":0,"y":400,"cells":[["Item","State"],["Server","ok"]]}' "$VB/api/v1/boards/$BOARD/elements"
curl -X PATCH -H "$AUTH" -H "$JSON" -d '{"cellUpdates":[{"row":1,"column":1,"text":"down"}]}' "$VB/api/v1/boards/$BOARD/elements/$TABLE"

# Change a text without losing what others added since you read it
curl -X PATCH -H "$AUTH" -H "$JSON" -d '{"text":"Hello team","basedOn":{"text":"Hello"}}' "$VB/api/v1/boards/$BOARD/elements/$ELEMENT"

# Change, remove a field, delete
curl -X PATCH -H "$AUTH" -H "$JSON" -d '{"text":"Hello again","link":null}' "$VB/api/v1/boards/$BOARD/elements/$ELEMENT"
curl -X DELETE -H "$AUTH" "$VB/api/v1/boards/$BOARD/elements/$ELEMENT"

# Read comments
curl -H "$AUTH" "$VB/api/v1/boards/$BOARD/comments"
```

Messages in comments can have images. The API returns their number as `imageCount`, not the images. `voiceMessage` tells whether the message has a voice message, which is not available either. A message with only images or a voice message has an empty `text`.

People who have the board open see changes at once.

## Tokens

- A token starts with `vbp_`. The server stores only its hash, so a lost token can't be shown again.
- **Scope:** *read only* or *read and write*. Choose read only if the program doesn't change anything.
- **Validity:** 30 days unless you choose otherwise, 365 at most. Accounts managed by an external sign-in service get 30 at most,
  because people disabled there only lose access when the token expires. Disable their vibeboard account to end access at once.
- Each person can have 10 valid tokens. Guests can't create tokens.
- Creating a token needs your password. Accounts without a vibeboard password need a sign-in from the last 15 minutes instead.
- You get an e-mail when a token is created, if mail is set up. Creating and revoking are recorded in the audit log.

**A token stops working at once when**

| Event | Effect |
|---|---|
| You or an administrator revoke it | revoked |
| Your password is changed or reset | all your tokens are revoked |
| An administrator ends all your sessions | all your tokens are revoked |
| Your account is disabled or deleted | all your tokens are revoked; enabling the account doesn't bring them back |
| An administrator turns the API off | tokens are kept but don't work until the API is turned on again |

*Sign out all other devices* in your own account keeps your tokens. They are listed right next to it and can be revoked one by one.

Treat a token like a password. Don't put it in a URL, a repository or a board. If it leaks, revoke it.

## What a token may do

A token has the rights of its owner, checked again on every request. It never sees or changes more than that person can in the
browser. Private notes of others and the content of hidden areas don't appear, and asking for them returns `404`, as does a board you can't access.
Editing blocked by a facilitator is blocked for the API too. Tokens of administrators reach the same boards as administrators do
in the browser; the board list shows only their own, shared, team, workspace and visited boards.

Tokens work **only** for `/api/v1`. They don't open account settings, the administration or any other address of vibeboard. In
the other direction, a browser session doesn't work for `/api/v1`.

**Restricted copying:** the owner of a board can limit copying and exporting to editors or to themselves. Reading elements or
comments through the API is an export, so without that right these requests return `403 copy_restricted`. Reading the board itself
(name, role, dates, but not `cardFields`, `layers` and `background`) and changing elements still work, and the answer to a change contains the element you changed. This setting is a
rule, not technical copy protection.

**Links with a password:** a board you reach only through a protected link doesn't exist for the API (`404`, missing from the list)
until you have entered the password in the browser, and again after the owner changes it.

This version can't delete boards, manage sharing or write comments. Do that in the browser.

## Elements

| Type | Create | Change |
|---|---|---|
| `sticky`, `text`, `shape`, `frame`, `card`, `code`, `emoji`, `connector` | yes | all listed fields |
| `table` | yes, with `cells` | position, colors; content through `cellUpdates`; column types are read-only (`columnTypes`) |
| `image` | yes, with `src` as a data URL | all but `src` |
| `link` | yes, with `url` | all but `src` |
| `pen` | no | position, rotation, lock |
| `file` | no | position, size, `alt` |
| `chart` | no | position, size, `title` |
| `synced` | no | position, size, lock. A synchronized copy; the API returns only this placeholder, never the source or its content |
| `scale` | yes | all listed fields |
| `doc` | yes, with `markdown` | position, size, `title` |

- `PATCH` changes only the fields you send. `null` removes an optional field. Unknown fields are refused, not ignored.
- A text you send replaces the current one. To keep what others wrote since you read the element, add `basedOn` with the text you started from,
  for example `{"text": "Hello team", "basedOn": {"text": "Hello"}}`. The server then applies only your change; the response contains the merged
  text. It works for `text`, `title`, `description` and `label`, each only together with a new value. If the merged text is too long, you get
  `400 invalid_field` and nothing changes.
- `opacity` (0.1 to 1) exists on `sticky`, `text`, `shape`, `emoji` and `image`; on `pen` it can only be read.
- `stack: true` on `sticky` makes it a stack of notes from which participants take single notes; `null` turns it back into a note.
- `backText` on `sticky` gives the note a back (up to 10,000 characters), `flipped: true` means the back is on top. `backText: null` removes the back together with `flipped`. The back is not hidden: everybody who sees the note can read it.
- `scale` is an agreement scale with `title`, `lowLabel`, `highLabel`, `min` (0 or 1), `max` (3 to 10) and `color`. The API returns neither votes nor results. Changing `title`, `lowLabel`, `highLabel`, `min` or `max` discards the votes and the result.
- `doc` is a document with formatted text. `markdown` (up to 80,000 characters) sets the text when creating and is returned only when reading a single element; lists contain `excerpt` and `length`. The text can't be changed through the API afterwards. HTML, images and tables in Markdown stay plain text.
- `states` on `emoji` lists two to six characters the sticker cycles through when clicked. `char` is the current state. `tapByCommenters: true` lets people who may only comment switch it.
- While a board is in incognito mode, changes through the API are recorded without a name, and new elements stay anonymous for good. Others may still guess from an element's fields that it came from a program.
- `image` can have a border (`borderColor`, `borderWidth` 0 to 40, `borderOpacity` 0.1 to 1), rounded corners (`cornerRadius` 0 to 500) or a
  circular outline (`mask`: `circle`). `null` removes each of them.
  Cropping and the circle only hide the rest: `src` always returns the whole picture, unless the rest was removed when cropping.
- `shape` with `rect` or `roundrect` takes `cornerRadius` (0 to 500); other shapes drop it. `null` returns to the shape's own corners.
- `background` of a board is its background color as `#rrggbb`, or `null`. It is read-only and comes only with `GET /boards/{id}`.
- `font` (`serif` or `mono`) exists on `sticky`, `text`, `shape` and `card`; `null` returns to the standard font. The fonts come from the viewer's device.
- Setting `link` replaces a link to another element of the same board that was made in the browser. Such links, hidden slides and
  the board's start view aren't part of this version; changing an element through the API keeps them.
- Coordinates are board units; `x` and `y` are the top left corner.
- `textRuns` on `sticky`, `text` and `shape` formats single words, for example `[{"start":0,"end":5,"bold":true}]`. Positions count UTF-16 code units, like string indexes in JavaScript. If you change `text` alone, the formatting moves with it; to replace both, send both.
- Locked elements return `409 locked`. Send `{"locked": false}` first. With `"locked": "text"`, texts can still be changed, except on cards.
- While a review with a content lock is running, the reviewed file or frame and everything in it returns `409 locked`, too. `locked` on the element stays `false`; lift the lock in the browser.
- `fields` on `card` holds the values of the board's custom fields, for example `{"fields": {"cf_ab12cd34": "High"}}`. `GET /boards/{id}` lists the
  fields in `cardFields` with their type and choices. Values are strings: numbers as `12.5`, dates as `2026-01-31`, choices exactly as listed.
  `PATCH` changes only the fields you name, `null` removes a value. A value that doesn't fit the field returns `400 invalid_field`. Fields can only be set up in the browser.
- `attachments` on `card` lists the attached files with `name`, `mime` and `size`, read only. It is missing if there are none. Files can only be attached and opened in the browser.
- `layerId` puts an element on one of the board's `layers`; without it, or after `null`, it is on the base layer. Elements on a locked layer can't be changed, deleted or moved
  there (`409 locked`); unlock the layer in the browser. Whether somebody has hidden a layer in their own view doesn't matter to the API.
- Deleting an element also deletes the connectors attached to it. The answer lists all deleted ids.
- Moving a frame doesn't move what is inside it. Text height isn't adjusted to longer text.
- `blockedBy` entries that don't exist, that you can't see or that would form a circle are dropped. Compare the answer with what you sent.
- `private: true` marks your own note while private mode is running. Others see it only after it is revealed.
- `link` is a card for a web address with `title`, `description`, `siteName` and an optional picture in `src`. The API never requests the address, so send what the card should show. `embed: true` offers the content on the board if the administration allows the host.
- Images are checked like uploads in the browser. Image data (`src`) and pen `points` are only returned when you read a single element.

A change is in effect when you get the answer. It is written to the database about a second later.

## Paging

Lists return `items` and `nextCursor`. Pass `nextCursor` as `cursor` until it is `null`. `limit` is 1 to 200, 50 by default. Pages with
very large content can be shorter than `limit`. Items are ordered by id, not by date, so paging never skips or repeats an item
that exists the whole time.

```bash
cursor=""
while :; do
  page=$(curl -sf -H "$AUTH" "$VB/api/v1/boards/$BOARD/elements?limit=200${cursor:+&cursor=$cursor}") || break
  jq -c '.items[]' <<<"$page"
  cursor=$(jq -r '.nextCursor // empty' <<<"$page")
  [ -n "$cursor" ] || break
done
```

## Safe retries

If the connection breaks while you create something, you can't tell whether it worked. Send an `Idempotency-Key` header with a value of
your own, for example a UUID, and repeat the request with the same key:

```bash
KEY=$(uuidgen)
curl --retry 3 -H "$AUTH" -H "$JSON" -H "Idempotency-Key: $KEY" -d '{"type":"sticky","x":0,"y":0,"text":"Hello"}' \
  "$VB/api/v1/boards/$BOARD/elements"
```

- It works for `POST /boards` and `POST /boards/{boardId}/elements`. Changing and deleting don't need it.
- A repeated request creates nothing new. It returns `201` with the board or element as it is now, and the header `Idempotency-Replayed: true`.
- Your access is checked again each time. If the board or element has been deleted since, the answer is `404`.
- The same key with a different body or for another board is refused with `idempotency_key_reused`.
- A key has 1 to 255 visible ASCII characters. It belongs to one token and is remembered for 24 hours, up to the latest 10,000 keys per token.
- If creating failed, you can use the same key again with the same body.

## Errors

```json
{ "error": { "code": "insufficient_scope", "message": "This access token is read-only.", "requestId": "…" } }
```

Rely on `code`. The message follows `Accept-Language` and can change. Administrators find the request in the server log by its `requestId`.

| Status | Code | Meaning |
|---|---|---|
| 400 | `invalid_request` | not valid JSON, an invalid address or no change |
| 400 | `invalid_field`, `unknown_field` | a field is missing, invalid or can't be set |
| 400 | `invalid_idempotency_key` | the header `Idempotency-Key` is empty, too long or has other characters |
| 401 | `unauthorized` | the token is missing, invalid, expired or revoked |
| 403 | `forbidden` | your role on the board doesn't allow this |
| 403 | `insufficient_scope` | the token can only read |
| 403 | `api_disabled` | the API is turned off |
| 403 | `mfa_setup` | two-factor sign-in is mandatory and the owner of the token hasn't set it up yet |
| 403 | `copy_restricted` | the owner has restricted copying and exporting, so content can't be read |
| 403 | `moderation_locked`, `concealed` | blocked by a facilitator, or the place is a hidden area |
| 403 | `archived` | the board is archived and read-only for everyone. Reading still works |
| 404 | `not_found` | doesn't exist, or you have no access |
| 405 | `method_not_allowed` | this address doesn't support the method |
| 408 | `timeout` | the request arrived too slowly, see [Limits](#limits) |
| 409 | `locked`, `conflict` | the element is locked, or the change wasn't applied. `conflict` can also mean that someone changed the same thing at the same moment: try again |
| 409 | `doc_space` | the documents of this board would exceed 2 million characters together |
| 413 | `too_large` | more than 1 MB, or 12 MB when creating an element. Also when an element would become larger than a board accepts |
| 422 | `idempotency_key_reused` | this `Idempotency-Key` belongs to a different request |
| 422 | `upload_rejected` | the image was refused by the upload check |
| 413 | `too_many_parts` | the JSON consists of too many single values or is nested too deeply |
| 429 | `rate_limited` | too many requests |
| 429 | `busy` | the server has no memory to spare right now, nothing was carried out. Try again after `Retry-After` seconds |
| 503 | `restarting` | the server is restarting, nothing was carried out. Try again after `Retry-After` seconds |
| 500, 503 | `internal` | an error on the server. If it is temporary, `message` gives the reason |

## Archived boards

The board list includes archived boards; they have `"archived": true`. You can read them, but every change is refused with `archived`
until the owner restores the board in the web interface. The administration can have unused boards archived or moved to the trash automatically;
reading or changing a board through the API counts as use, listing boards doesn’t. `tags`, `description`, `icon`, `status` and `classification` belong to the board and are
read-only in the API. `classification` is the name of the confidentiality level or `null`. `status` is `draft`, `review`, `approved`, `done`, `outdated` or `null`; frames have the same field, and there you can change it.

## Limits

- 120 requests per minute and token. Then the API answers `429` with a `Retry-After` header in seconds.
- 360 requests per minute and person, across all of that person's tokens.
- 60 requests per minute and IP address with an invalid token. Valid tokens aren't affected.
- A request has to arrive within 60 seconds. Creating an element may take longer, as long as at least 64 KB per second keep coming. Otherwise the
  server closes the connection with status `408`, possibly without a JSON body.

## Use from web pages

The API sends no CORS headers, so other websites can't call it from the browser. This is intended: a token in a web page can be
read by everyone who opens it. Call the API from a server or a script.

## Stability

Within `/api/v1`, fields and codes aren't renamed or removed. New fields, element types and error codes can be added, so ignore
what you don't know.
