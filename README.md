# vibeboard

**English** · [Deutsch](README.de.md) · [Español](README.es.md) · [Français](README.fr.md)

A self-hosted, collaborative online whiteboard. Several people work at the same time on an infinite canvas: with notes, shapes, connectors, mind maps, comments, votes and more than 75 templates for workshops, retrospectives, strategy
work, software development, project management and IT service management. For development teams there are code blocks,
diagrams from text (Mermaid or PlantUML syntax), estimation rounds and a card import from Jira or Excel exports. For teamwork there
are notifications for @mentions, an activity history, facilitation rights, teams and folders, time-limited guest links
and recorded walkthroughs. In addition there are user accounts with email confirmation and optional two-factor sign-in,
permissions per board and an administration interface. The data is stored in PostgreSQL.

- Runs entirely on your own server: no CDNs, no tracking, no mandatory dependency on external services.
- Uploaded files are scanned for malware with ClamAV.
- Automatic upgrades with backup: new versions update the database themselves on startup.
- All features are documented as requirements: [docs/anforderungen](docs/anforderungen/README.md) (the requirements documents are in German).
- Frontend in plain JavaScript and SVG, without a build step.
- Backend in Node.js with few dependencies (`pg`, `nodemailer`, `uqr`, `pdfjs-dist`, `ldapts`, `@node-saml/node-saml`, optionally `kerberos`).
- Interface in English, German, Spanish and French – the language follows the browser, the default is English.

![Real-time collaboration: mouse pointers with names, another person's selection and cursor chat](docs/screenshots/zusammenarbeit.png)

---

## Screenshots

| | |
|---|---|
| ![Board overview with “My tasks”](docs/screenshots/uebersicht.png) | ![Sprint planning with task panel and estimation round](docs/screenshots/sprint-schaetzrunde.png) |
| **Overview:** own and shared boards, “My tasks” across all boards | **Sprint planning:** cards with priority and story points, task panel, estimation round with hidden cards |
| ![Architecture diagram with curved connector and bend points](docs/screenshots/architektur-verbinder.png) | ![“Diagram from text” dialog with live preview](docs/screenshots/diagramm-aus-text.png) |
| **Connectors:** attach freely, curve, bend points, line ends | **Diagram from text:** Mermaid and PlantUML syntax becomes editable shapes |
| ![API design with table and code block](docs/screenshots/api-design-code.png) | ![Incident postmortem template](docs/screenshots/incident-postmortem.png) |
| **Software development:** tables and code blocks with syntax highlighting | **IT service management:** e.g. incident postmortem |
| ![Template gallery, category IT service management](docs/screenshots/vorlagen.png) | ![Administration with system metrics](docs/screenshots/administration.png) |
| **More than 75 templates** in 12 categories | **Administration:** overview with CPU, memory, disk space and more |

All content in the screenshots is sample data.

---

## Contents

- [Screenshots](#screenshots)
- [Features](#features)
- [Templates](#templates)
- [Installation](#installation)
- [Configuration](#configuration)
- [Accounts and sign-in](#accounts-and-sign-in)
- [Permissions on boards](#permissions-on-boards)
- [Administration](#administration)
- [Accessibility](#accessibility)
- [Languages](#languages)
- [Virus protection for uploads](#virus-protection-for-uploads)
- [Versions and upgrades](#versions-and-upgrades)
- [Logging](#logging)
- [Security](#security)
- [Data storage and privacy](#data-storage-and-privacy)
- [Architecture](#architecture)
- [License](#license)

---

## Features

### Canvas and navigation
- Infinite canvas with zoom from 1 % to 800 %
- Pan with the right or middle mouse button, space bar, hand tool or trackpad; the mouse wheel zooms; pinch zoom on touch devices
- Minimap, “Show all”, fixed zoom levels
- Dot grid, snap to grid, smart guides when moving
- Light, dark or automatic (follows the system) appearance, stored in the user profile; the view is remembered per board
- **Start view:** Editors set where the board opens for people visiting it for the first time – the current section or a frame.
- **Layers:** Sort content into named layers, order and lock them for everyone. Hiding a layer only affects your own view and isn't access protection; use hidden areas for that.

### Content
| Element | Options |
|---------|---------|
| **Notes** | 16 colors, automatic font size, optionally with the author's name |
| **Text** | Font (standard, serif, typewriter), font size, color, bold, italic, alignment, background; bold, italic, underline, strikethrough, color and highlighter also for single words; links on single words, formatted pasting |
| **Shapes** | 169 shapes in twelve packs: basic shapes, flowchart per ISO 5807, BPMN (events by type, tasks, gateways, pool, lane), UML (class, interface, object, lifeline, fragment and more), ERD, data flow, value stream, architecture, network & data center (router, switch, firewall, load balancer, access point, internet, server, server rack, storage system, PC, smartphone), software & IT, container platform (pod, deployment, service, ingress, node, ConfigMap, secret, volume), wireframe (window, phone, button, input field, tabs, table and more) – all custom drawings, with fill, border, line style and text |
| **Connectors** | straight, angled or curved; attach at any point of the outline (or automatically); dragging the line curves it, bend points can be inserted, moved and removed; movable label; 9 line ends (arrow, diamond, circle, crow's foot, etc.), line style |
| **Quick connect** | Click or drag the dots on a selected element to create connected elements |
| **Freehand** | Pen, highlighter (straight lines with Shift), eraser (whole strokes or only the part you touch) |
| **Frames** | Areas or slides with formats (16:9, 4:3, A4, square, smartphone); the content moves along when the frame is moved |
| **Cards** | Tasks with description, assignee, due date, status, priority, story points, ticket number, labels, color and attached files |
| **Code blocks** | Source code with syntax highlighting for 13 languages, line numbers, light or dark scheme, copy button |
| **Diagram from text** | Enter flowcharts, sequence, state, class and ER diagrams in Mermaid syntax, or sequence, class, activity, state, component and use case diagrams in a subset of PlantUML, with live preview; skipped lines are listed; the result is normal, editable shapes and connectors |
| **Tables** | Select cells and ranges; copy and paste cells, also with spreadsheet programs; per cell bold, italic, underline, strikethrough, alignment, font size, text and cell color; insert and delete rows/columns anywhere; drag column widths and row heights; keyboard control like a spreadsheet; columns as number, currency, percent, progress bar, date, selection or person, with totals and highlighted cells; sort rows for everyone by up to three columns; filter, group and sort just for yourself in the table view, even with view-only access |
| **Mind maps** | Select a node, then **Tab** for a child node and **Shift+Enter** for a sibling node; while typing, **Enter** is enough |
| **Images** | by upload, drag & drop or from the clipboard; large images are scaled down automatically |
| **Stickers** | Emojis as freely placeable elements, plus colored dots that stick to an element and can be counted |
| **Flip cards** | Notes with a front and a back; flipping applies to everyone |
| **Links** | Attach a URL to elements, or link to another element or frame of the same board (a click jumps there, “Back” returns) |
| **Comments** | Threads anywhere or attached to an element (they follow it), @mentions with suggestion list and notification, “Done” status, assign as a task (with due date), comment overview with the “Assigned to me” filter, attached images, follow single or all threads, emoji reactions, labels with filter, mark decisions and collapse threads, pin threads, voice messages (off by default), @all |

Pasting multi-line text into the board automatically creates one note per line.

### Editing
- Multi-select with a selection rectangle or Shift-click
- **Resize:**
  - Side handles change only the width or height, also for flat elements such as Gantt bars.
  - Shift keeps the aspect ratio, Alt resizes from the center.
  - The size is displayed while dragging.
- **Snapping:**
  - to edges, centers and table lines of other elements
  - to equal width/height and to equal spacing (with distance markers)
  - to the grid (10–50 px selectable)
  - Shift moves only horizontally or vertically.
- **Exact values:** enter X, Y, width and height, also for several elements at once.
- **Multi-selection:**
  - Align (left, center, right, top, bottom), distribute evenly, line up seamlessly or with a fixed gap,
    arrange as a grid.
  - Same width, height or size; copy and apply size; align to grid.
- **Smart duplicate:** Ctrl+D repeats the most recently used offset.
- Sort notes into groups by color, tag or author
- **Line jumps:** Optionally, crossing connectors hop over each other with a small arc.
- **Tell notes apart without color:** Optionally, every note shows a symbol for its color.
- **All shapes panel:** Search shapes by name or synonym, even with a typo, jump straight to a category from the search, drag them onto the board, and choose your packs under "Manage shapes". Admins set which packs are available.
- **General icons:** About 4,800 line icons from [Tabler Icons](https://tabler.io/icons) (MIT) as a pack in the panel, sorted into groups such as arrows and navigation, communication, people, files and weather. Search finds shapes and icons together, in German and English, and for common motifs also in Spanish and French. Icons have a line color, a line width and a label, and connectors dock to them. The data loads only when needed, so normal boards do not start slower.
- **IT and engineering symbols:** Kubernetes (the official icon set, Apache-2.0), Affinity (more than 550 network symbols by ecceman, public domain, in nine styles), Red Hat (550 IT symbols, CC BY 4.0), Cisco (289 network icons, free to use unmodified), about 1,700 IT symbols from IBM Carbon (Apache-2.0) for AI and machine learning, cloud, data, security, development, devices, files, finance and UI controls, plus self-drawn electrical symbols after IEC 60617 and process engineering symbols after ISO 10628 (pumps, vessels, heat exchangers, valves, instruments). Electrical and process symbols keep their drawn size and connectors dock at their terminals.
- **Custom shape packs:** Admins import Visio stencils (`.vssx`, `.vss`), SVG files or a ZIP archive, for example the official icon downloads from AWS, Azure or Google Cloud. vibeboard recognises their layout, keeps groups and names, cleans every file on the server and offers the pack to everyone. A preview shows every symbol before saving, for selecting and adjusting, and detects duplicates. vibeboard does not ship these vendor icons; their use is subject to the vendor's terms.
- Working quickly: Tab while typing adds the next note or shape alongside, double-clicking a tool keeps it active, and the shape menu shows recently used shapes. In templates, labels can be edited directly while backgrounds stay locked; retro and brainstorming templates offer their matching flow or timer. Dragging a card into a Kanban column on the board sets its status, and a frame can be deleted together with its content.
- Command palette (Ctrl+K) for commands, settings, frames, templates, board content and other boards by name or content; format painter (brush under *More* in the context bar, Ctrl+Alt+C/V).
- Formulas in tables: `=SUM(B2:B5)`, `=B2*C2`, and more; click a cell to insert its reference, or use Σ on selected cells.
- **Pin to the edge of the screen:** chosen elements stay visible as thumbnails while you move around; a click jumps to the original. Only for you, in this browser
- **Outline:** frames inside frames appear as subsections in the frames panel, with search, filter and multiple selection
- Finding your way: an empty board suggests how to start; the frames panel lists headings and saved views (Alt+1–9); the filter also covers card status. Large boards only draw what is near the view.
- Group, lock, layers (front and back), duplicate (also by Alt-dragging); a second click in a group selects a single
  element for editing
- Copy and paste, also between boards
- Undo and redo, context menu, search (Ctrl+F)
- Extensive keyboard shortcuts (searchable overview with `?`, most common first)
- **Help button** at the bottom left with first steps, a quick guide and shortcuts; also found in the command search
- **Format while typing:** Ctrl+B, Ctrl+I and Ctrl+U apply to the whole element or cell, and the context bar stays usable without closing the editor
- **Tidy header:** board menu next to the name (export, import, history, activity, element list, save as template, duplicate, move, delete), "Facilitate", labeled "Share" and "Present" buttons; whatever does not fit moves to "More"
- **Compact context bar:** color, text, link, comment, lock, more, delete; the "More" menu and the right-click menu share one structure
- **Toolbar by frequency** with custom tooltips (name and shortcut, also by keyboard); key B for table, D for code; color swatches show color names
- **Rotate:** Sticky notes, shapes, text, images, stickers and pen strokes rotate freely with a rotation handle (Shift snaps to 15°), via the context menu (90°, reset) or by entering an angle. Connectors dock to the rotated outline; PNG, SVG, PDF and PowerPoint keep the rotation, PowerPoint and draw.io imports read it.
- **Arranging mind maps:** “Arrange mind map” on a node tidies the whole map to both sides, to the right or downwards; optionally it stays tidy automatically with every change.
- **From item to item with the keyboard:** Ctrl+arrow key selects the neighbour, Alt+Page Down/Page Up follows the reading order, Alt+Enter enters a frame, Alt+Shift+Enter leaves it, Alt+I summarizes the board. This also works with view-only access.
- **Collapsible mind maps:** Collapse branches with the button next to a node, Ctrl+. or the context menu; a counter shows the hidden nodes. Collapsed branches are left out of exports, search expands them on a match. Drag a node onto another to attach its whole branch there.
- **Search and replace:** Board search (Ctrl+F) with match case, whole words and an element-type filter; replace one or all matches in a single undo step. Only elements you may edit are changed, formula cells stay untouched, and other people's simultaneous typing is preserved.
- **Lists in text:** "- ", "* " and "1. " start bulleted and numbered lists in sticky notes, text and shapes; Enter continues, Tab/Shift+Tab changes the level (up to 3), wrapped lines get a hanging indent, also in exports.
- **Accessibility check:** “Check accessibility” in the board menu finds hard-to-read colors, images and files without alt text, and frames without a unique title, and fixes contrast with one click.
- **Accessibility:** Single-key shortcuts can be turned off (WCAG 2.1.4); images and files carry alt text for screen readers, the element list, search and SVG/PowerPoint export.
- **Layers step by step:** Page Up and Page Down move the selection one step forward or backward among the elements it touches.
- **Opacity:** Make notes, shapes, text, images, stickers and pen strokes translucent (10–100 %), also in image and PowerPoint exports.
- **Your own colors:** Save up to 30 colors in the browser and pick colors from the screen (eyedropper, Chromium-based browsers).

### Real-time collaboration
- Changes appear immediately for all participants
- **Live cursors with names:**
  - The selection of others is marked in color and labeled with their name; anyone who is currently typing is shown as
    “✎ Name is writing …”. Moving, resizing and an open card dialog are shown the same way; nothing is locked.
  - People outside your own view appear as an arrow at the edge of the screen; a click jumps to them.
  - Absent people (other tab) are grayed out; everyone's views are shown as frames in the minimap.
  - Other people's mouse pointers can be hidden in the settings.
- **Typing together:** Several people can write in the same note, shape, label or table cell at once, without losing a character. Everyone sees where the others are writing.
- **Cursor chat:** Press `/` to show a short message right at your own mouse pointer, without creating a comment
- Participant list with “Follow” (follow a person's view), “Bring everyone to me” and “Everyone follows me”
- **Private mode:** Everyone collects privately at first – new content is seen only by whoever created it, until it is
  revealed together. The server does not hand out the content to anyone else beforehand. Your own contributions can also be revealed one by one while the mode continues.
- Flying reactions (emojis) and laser pointer
- Automatic reconnection; unsent changes are not lost
- **Save status** in the header: “Saved” only once all your own changes have arrived in the database; otherwise
  “Saving …”, “Offline – n pending” or “Saving delayed”. As long as changes are stuck offline, the browser asks before
  the page is closed.
- **Loading indicator:** When a board is opened, a loading indicator appears after a short time, after a few seconds
  with a hint about a possible proxy. The home page shows placeholders, longer requests a progress bar.
- **No conflicts when editing together:** If several people change the same element at the same moment, everyone ends up with the same result. Changes to different properties (say, colour and text) are both kept; for the same property, the last change to reach the server wins.
- **Also works in restrictive networks:** No WebSockets are needed. Real-time transmission runs over Server-Sent Events
  (plain HTTP). If these are blocked too or buffered by a proxy, vibeboard switches to long polling after four seconds
  at the latest and remembers this in the browser for seven days – the next board then opens without waiting. With
  `?transport=sse` or `?transport=poll` the method can be forced.

  *Why can it take a while behind a forward proxy?* Server-Sent Events are an HTTP response that never ends. Some
  proxies (and virus scanners in proxies) hold back responses until they are complete or a buffer is full – in that
  case nothing arrives at the board at first. vibeboard therefore sends 2 KB of padding at the start (enough for many
  proxies) and detects a hanging stream by a missing start message.

### Teamwork
- **Notifications:** Bell on the home page and in the board for @mentions, replies and assigned comments – live and, if
  desired, by email (at most one per board every ten minutes, can be switched off in the profile).
- **Mentions on the board:** @name in a note, text or shape notifies the person.
- **Follow across boards:** Following continues on the next board if you already know it and may open it; bring single people to your view.
- **Profile picture and short description** for accounts that share a board.
- **Activity history:** who created, changed, deleted or commented what and when – summarized, with a jump to the
  element. On opening, a notice shows the changes by others since your last visit and marks them on the canvas.
- **“Comment” role** between view and edit – for business units, customers or reviews.
- **Teams and folders:** Share boards with a whole team (edit, comment or view), personal folders and folders in the
  team. New members are **invited** by email address and must accept the invitation (home page or bell); team admins
  see open invitations and can withdraw them.
- **Workspaces:** Keep related boards on one overview page with a description and freely ordered sections. People and
  teams get one role there (view, comment, edit or manage) that applies to every board inside. Before a board is added,
  you see who will gain access.
- **Invitation without an account:** Boards and teams can also be shared with addresses that are not yet registered.
  After a confirmation prompt an invitation email is sent; after registering via the link, the board is shared or the
  person is in the team.
- **Guest links:** People without an account view or comment on a single board – time-limited, can be blocked at any
  time, switched off by default. With the optional “Contributions” level, guests also add their own notes and change
  only those.
- **Record walkthroughs:** View, mouse pointer and laser pointer, with audio and your camera picture if desired (camera off by default, enabled by the administration); start and end can be trimmed afterwards; others play the walkthrough
  and can navigate on their own while doing so.
- **Reactions:** Emojis directly on notes, cards & co. – with count and names, also for viewers (right-click).
- **Tags and filters:** Tag notes, cards and shapes; the filter fades out everything else (by tag, color,
  person, reactions, action items) – only in your own view.
- **File attachments:** Place PDF, Word, Excel, PowerPoint, OpenDocument, text, CSV and JSON files on the board; PDFs
  with a preview of the first page and a viewer (pdf.js), all with virus scan and as a download. A list shows every file on
  the board with its size, origin and places, and lets you delete it.
- **Files on cards:** Attach documents, images, audio and video directly to a card (up to 20) and open them there, also as a viewer or guest. The server removes location and device details from images.
- **Audio and video:** Place MP4, WebM, MOV, MP3, M4A, OGG and WAV on the board and play them there. Nothing starts by itself and nothing is converted: what plays depends on the browser. Permissions are checked for every part of a file.
- **Insert from a web address:** The server fetches a public picture or document and puts it on the board. Off by default.
- **Embed boards in other pages:** Show a board or a single frame on your intranet, view only and without an account, with expiry and revocable at any time. Off by default; the administration names the allowed sites.
- **Conference for a board:** Add a video conference address or create a randomly named room on your own server (for example Jitsi). It opens in a new tab; no external scripts, no names passed on. Off by default.
- **Boards on displays:** Open `/display` on a meeting room screen and enter the code it shows at the board. The screen needs no account, can only view this one board, and shows only what an embedded board would show. Limited to 24 hours at most and can be disconnected at any time. Off by default.
- **Image search (off by default):** Search Pixabay from the board. The server makes the requests with your own API key, and a checked copy lands on the board.
- **Files from Nextcloud and WebDAV (off by default):** Connect your own account, browse your folders and put a file on the board as a checked copy. The administration lists the servers; your credentials are stored encrypted, and only you see your files. Read only. Tested against a replica, not against real servers.
- **AI features (off by default):** Summarize selected content, group notes by theme or mood, translate texts, and create a diagram or mind map from a description. The administration enters its own service: an OpenAI-compatible interface, including self-hosted models, or the Anthropic Messages API. Before anything is sent, a dialog shows the texts and where they go; results are a preview until you insert them. Private and hidden content is never sent. Tested against a replica, not against real services. See [AI features](docs/integrations.md#ai-features).
- **Custom shapes:** Upload your own SVG drawings for yourself or your team and place them from the shapes panel. Every file is sanitized; the board receives a copy.
- **Headings:** Mark texts as heading 1 to 5. The outline, screen readers, SVG, PowerPoint and PDF bookmarks use them.
- **Cell borders:** Color and line style per cell, row, column or for the whole table.
- **Tool presets:** Save settings of pen, highlighter, notes, shapes and text under a name and choose a default font size.
- **Color schemes for frames:** Eight schemes recolor a frame with its notes, shapes, texts and lines, with preview and a single undo step. Locked items stay as they are.
- **Layout blocks:** Ready-made, grouped arrangements such as timeline, comparison or key figures.
- **Connections as a list:** Ctrl+. lists where the lines of an element lead and jumps there, also for screen readers.
- **Link previews and embedded content:** Pasted web addresses become cards with title, description and picture; content from hosts allowed by the administration, such as videos, opens right on the board after a click. Both are switched off by default.
- **Chat integration (webhooks):** Notifications to your own chat (Microsoft Teams, Slack, Matrix or JSON), team
  channels for new team boards and retro summaries. Switched off by default, with protection against calls into the
  internal network.
- **Board chat:** Permanent messages per board in the side panel, with replies, reactions, @mentions and an unread counter. Everyone who may comment can write, including guests; can be switched off in the administration.
- **Public API:** Scripts and other programs read and change boards and elements through `/api/v1` with personal access tokens. Off by default; guide: [docs/api.md](docs/api.md), description: [docs/openapi.yaml](docs/openapi.yaml).
- **Search in board contents:** The search field of the overview also finds notes, texts, cards, tables and comments in all boards you can access and jumps to the spot.
- **Follow board changes:** On request, the bell reports other people’s changes to a board while you are away, bundled and with a choice of how often emails arrive.
- **Restore deleted elements:** Bring back single deleted elements to their old place from the activity history, as long as the trash retention period lasts.
- **Favorites and board tags:** Star boards for yourself and find them in their own view; label boards with up to 8 tags and filter the overview by them.
- **Description, icon and status:** Boards show what they are about and whether they are a draft, in review, approved, done or outdated; filter the overview by status. Frames can carry a status, too.
- **QR code for links:** The share dialog shows board, guest and template links as a QR code, generated in the browser.
- **Confidentiality levels:** The administration defines levels that mark boards and can block link sharing, guests, copying and AI features, even for existing shares. Copies inherit the level.
- **Legal hold:** The administration puts individual boards or people on hold. Nothing on those boards is permanently deleted while it lasts, and a board can be exported with checksums for an investigation. The state at the start is preserved too; later intermediate states only in versions.
- **External team members:** External members work on a team's boards but do not see other external members in lists or suggestions and cannot invite anyone to team boards. People who are on a board at the same time remain visible.
- **News per board:** A timeline with new members, reviews and your own status updates, to subscribe to and to print as a PDF.
- **Activity feed:** On request, the start page shows new boards, status updates and ongoing sessions on shared boards, without times or any analysis of individuals. Off by default.
- **Template links:** Anyone with an account who has the link gets their own copy of a board after confirming, without access to the original. Expiring, revocable, off by default.
- **Templates for whole areas:** Save a folder with up to 30 boards as one template and create all of them again in one go. Links between the boards then lead to the new ones.
- **Template packages:** Export your own templates as a file and import them into another installation. Files are checked like uploads, no service is involved.
- **Warning about external links:** On request, the real destination is shown before an external site opens; the administration can enforce it. Off by default.
- **Archive boards:** Archived boards are read-only for everyone and leave the normal views; they can still be read, exported and copied, and the owner can bring them back at any time.
- **Clean up unused boards:** On request, vibeboard moves boards nobody has used for a long time to the archive or the trash. Owners and co-owners are notified beforehand and can keep them. Off by default.
- **Passwords for links:** Protect link sharing and guest links with an additional password; the administration can require one for new links. Changing it locks out everyone who came in through the link.
- **Shared management:** Owners can let editors manage participants, and set who may copy and export a board's content (no technical copy protection, as the browser receives the content for display).
- **Co-owners:** Several people can be responsible for a board; only the owner can delete it, transfer it or appoint co-owners.
- **Storage quota:** The administration can limit how much storage the files, images and voice messages in comments, recordings and area templates of one account use; everyone sees their own usage in the profile.
- **Sharing rules:** The administration sets the highest level for link sharing, ends link shares nobody uses, and chooses the suggested role for invitations.
- **Team invitation links:** Team admins create links with an expiry and a maximum number of joins. People join after signing in and confirming, always as plain members. Off by default.
- **Teams by email domain:** The administration assigns domains to a team; people with a confirmed address of that domain become members when they sign in.

### Facilitation
- **Facilitation rights:** Lock editing for participants, reserve timer/vote/estimation round/private mode for
  facilitators, lock individual elements (e.g. template backgrounds) for participants. Further facilitators can be
  added via the avatar menu. The server enforces all locks.
- **Timer** for all participants, with pause, extension and signal tone
- **Votes** with an adjustable number of votes per person; the votes stay hidden until the end, after which there is a results list
- **Focused votes:** limited to a frame and element types, points or approve/reject, “I’m done”, automatic end, reopening, result as an image
- **Incognito mode:** nobody sees who is here or who made new contributions, optionally only during a vote; no anonymity towards the server administration
- **Spotlight and handover:** spotlight an area for everyone, hand a running presentation over to someone else
- **Agreement scale:** everyone rates a statement on a scale; only the number of votes is visible until the result, then only the distribution
- **Interactive stickers and note stacks:** stickers change state when clicked, participants take single notes from a stack
- **Sounds and pen:** quiet timer music, sounds when others change something, draw with pen only (all optional)
- **Estimation round** with hidden cards for one card or a queue of several (progress visible to everyone, “Next card”): Fibonacci, T-shirt or hours deck; the values stay hidden until
  revealed. Afterwards average, median and range appear, and the result can be applied as story points.
- **Group work in frames:** Assign everyone present to frames, randomly or by hand. Each person jumps to their frame, optionally with the view held there; at the end everyone returns to where they were.
- **Presentation mode**: Frames become slides (full screen, arrow and space keys, surroundings hidden)
- **Present to everyone:** participants follow the slides automatically in a reduced view, latecomers join in, and "Look around myself" and "Follow again" keep the choice with them; unfinished input is never interrupted
- **Hidden areas:** Facilitators cover a frame; participants see only a cover until it is revealed. The server does
  not hand out the content beforehand.
- **Raise hand:** All participants, including viewers and guests, can ask to speak; facilitators and presenters see the order, and facilitators can lower hands.
- **Hide slides:** Presentations and PDFs skip hidden frames; PowerPoint receives them as hidden slides.
- **Speaker notes:** Notes per frame that only people who can edit the board can see; while presenting, a separate presenter window shows them with the next slide and the elapsed time.
- **Default view:** Board owners choose what a board opens with: canvas, frame, kanban, timeline, matrix or outline, optionally in focus mode with only that content. Focus is a display setting, not access protection.
- **Board notes:** A side panel for formatted text about the whole board, with references to elements, shared editing and printing to PDF.
- **Documents on the board:** Longer formatted texts with headings, lists, checklists, quotes, code and links. A card on the board shows the title and the beginning; the text opens in its own view with an outline, shared editing, Markdown import and export, and printing to PDF.
- **Synchronized copies:** Show an element, a selection or a frame with its content again on the same or another board. The copy follows the original and is edited there. Everyone sees only what they may open at the source; others see a neutral placeholder. “Detach” turns the copy into normal elements.

### Retrospectives
- **Guided flow** (🔁 button): Check-in → Look back → Collect → Reveal → Group → Vote → Discuss → Action items →
  Wrap-up. At each step vibeboard sets up the matching tools (hidden, optionally anonymous collecting, timer, vote on
  topics, discussion, polls).
- **Topic groups:** Select contributions → “Create topic group”; voting is then done on topics.
- **Discussion mode:** Topics in the order of the votes, the current one is highlighted for everyone, a timer per topic
  and the prompt “Keep discussing? 👍 ✋ 👎”.
- **Anonymous contributions:** Without names even after the reveal – none is stored.
- **Quick polls:** Mood meter, Fist of Five, ROTI, team health check, custom question – anonymous, with a trend across
  the retro series.
- **Activities:** Word cloud, scale, group ranking, quiz with a correct answer and 2×2 matrix – anonymous, with the result placed on
  the board as editable elements on request.
- **Action items with follow-up:** Contribution → “Record as action item” (person, due date) – appears under “My
  tasks”. “Create next retro” carries over the structure; there the look back shows the open action items from the last
  retro to tick off or carry over.
- **Summary** as Markdown, PDF, by email to those involved or to the team channel.
- **Wheel of fortune and speaking order** – everyone sees the same result.

### Project work
- **Task panel** per board:
  - All cards as a list, grouped by status, with story point totals.
  - Filters “Open”, “Assigned to me”, “Overdue”; a click jumps to the card.
- **My tasks** on the home page: all cards assigned to me from all my boards, sorted by due date.
- **Assignment notices and reminders:** Anyone assigned on a card or in the person column of a table is told via the bell and by email. Once a day vibeboard reminds people of cards, assigned comments and table rows that are due soon; how far ahead is set in the profile.
- **Several assignees:** Up to three people per card; it shows up under “My tasks” for each of them.
- **Version history:**
  - Save snapshots, automatic versions every 30 minutes during editing.
  - Play the saved versions as a time lapse (1× to 4×) and copy elements from an old version into the current board.
  - Restore earlier snapshots (the current one is saved first) or open them as a copy.
- **Import cards** from CSV, Excel, Jira or Azure DevOps:
  - Columns such as Summary, Assignee, Status, Due Date, Story Points, Priority, Labels are recognized.
  - Optionally the cards are arranged as Kanban columns by status.
- **Direct links** to individual elements: `/board/<id>#el=<elementId>`

### Reviews and work items
- **Review documents on the board:** Put all pages of a PDF on the board as a frame, then comment and draw on them. Office files work with the optional converter.
- **Reviews:** Submit frames and files to reviewers. Approving needs only the comment role, changes invalidate an approval, and the status shows on the element. Open reviews appear under “To review” in “My tasks”, and every round stays available with its reasons. “Accept with changes”, an optional content lock until the decision, a reminder after the deadline and the approved frame as PDF.
- **Kanban, timeline and matrix:** Other views of the same cards, usable without a mouse. Each column has a “+” for quick entry and shows its story point total; “Blocked by” links cards, with arrows on the timeline. All views group and filter by status, person, priority and custom fields; Kanban also has rows, and the matrix arranges cards by two properties such as team and sprint.
- **Org chart:** From indented text or a CSV file with name, role and manager; it arranges itself and can be rearranged and collapsed like a mind map.
- **Custom card fields:** Each board can define its own fields (text, number, date, choice), show them on the card and group Kanban by a choice field. Search, CSV and the API include them.
- **Quick entry for cards:** The card tool lets you type the title directly on the card, details are under “Edit card”.
- **On phones:** “Select several” for multiple selection by touch; banners collapse for participants and messages appear at the top.
- **Jira and Azure DevOps:** Cards and tickets stay in sync in both directions.
- **Automatic layout and swimlanes:** Arrange connected elements or a mind map with one click.
- **Charts from tables:** Bar, line and pie charts that follow the table.
- **Merged table cells:** Headings across several columns or rows; no content is lost when merging.
- **Convert and clean up:** Turn notes, shapes, texts and cards into each other or into frames, put a frame around the selection, narrow a selection to one type of item, insert a shape into a line, lasso selection, zoom to an area, clear the contents of several elements, corner radius for rectangles.
- **Board background:** One color for everyone, with matching grid and text colors, also in exports, presentations and embeds.
- **Images and sketches:** Borders, rounded corners and circles, crop, extract a part as a copy, replace, scale to the original size; pen pressure, turn sketches into clean shapes.

More: [docs/integrations.md](docs/integrations.md).

### Export and import
- PNG (whole board or selection) and SVG
- Selected frames on their own as PDF or PNG
- PowerPoint: one slide per frame, with editable text and shapes and the frame title in the slide's title field
- Visio drawing (`.vsdx`) of the whole board with editable shapes, lines, texts and tables; opened in LibreOffice Draw, not tested in Visio itself
- BPMN 2.0 file (`.bpmn`) of the board, selected frames or the selection, with layout; a dialog lists what BPMN cannot express. Checked against the BPMN schema, not tested in other tools
- Import from draw.io, PowerPoint and Visio (`.vsdx`): shapes, texts, connectors and pages as frames; a dialog lists what couldn’t be carried over. Tested with files built to match the format, not with files from Visio itself
- PDF file with one image page per frame in frame order and size, frame titles as bookmarks, generated in the browser; “Print to PDF” keeps text selectable
- JSON file with all elements; import into the board or as a new board. It does not contain file attachments, images and voice messages in comments, or speaker notes; vibeboard tells you what is missing. For a full backup, back up the database
- Cards from CSV/tables, diagrams from text (see above)
- Tables from Excel (.xlsx), OpenDocument (.ods) and CSV files
- Voting results as CSV or as a table on the board
- CSV: the board, a selection or a single table, protected against formula injection
- Copy the selection to the clipboard as an image or plain text

### Overview
- Navigation on the left: “+ New board”, Home, My tasks, all/own/shared boards, own folders, teams
  (with folders as a filter); only the selected view appears on the right
- Home: collapsible template bar, notice about due tasks, recently edited boards
- Own and shared boards with thumbnails
- Search, sorting, sharing, renaming, duplicating, deleting, leaving a board
- Cards or list, sorted by last change, creation, name or last visit; the choice is saved with your account
- Select several boards and move, tag, download, archive or delete them together; duplicate a folder with its boards
- **Trash:** Deleted boards can be restored for 30 days (adjustable), then they are deleted permanently. Select several or all to restore or delete them together.
- New board directly from a template – also from **your own templates** (save a board or selection as a personal or
  team template)
- **Installable app (PWA):** can be used in its own window via “Install app” (account menu) in the browser
- “My tasks” across all boards (cards and assigned comments)
- Bell with notifications
- Transfer ownership of a board to a member or a person from your teams; the previous owner stays as editor.
- Request access: anyone signed in who opens a board without permission can ask the owner for access (with desired role and message); viewers and commenters can request more rights. The owner accepts or declines in the share dialog. Can be turned off in the administration.

---

## Templates

| Category | Templates |
|-----------|----------|
| Brainstorming | Brainstorming, Mind map, Six perspectives, Crazy 8s, Pros & cons |
| Meetings & retros | Start · Stop · Continue, Mad · Sad · Glad, 4L, Sailboat, Starfish, DAKI, Timeline retro, Hot-air balloon, Speedcar, Open topics round, Team radar, Daily stand-up, Check-in / Icebreaker |
| Agile & projects | Kanban, Eisenhower matrix, Impact/effort matrix, Project canvas, Product roadmap, Timeline, Gantt chart, User story map, Weekly planner |
| Strategy | SWOT analysis, Stakeholder map, Business Model Canvas¹, Lean Canvas¹, OKR planning, Decision matrix |
| Design & UX | Customer journey map, Empathy map, User persona, Moodboard, Wireframe |
| Software development | Sprint planning, Development Kanban with WIP limits, Definition of Ready & Done, Architecture (C4 context), ER diagram, Event Storming, Bug triage, Tech debt matrix, Release planning, API design, Architecture decision (ADR) |
| UML | Class diagram, Use case diagram, Activity diagram, State diagram, Component diagram, Deployment diagram, Sequence diagram |
| Project management | Project kick-off, Risk matrix, RAID log, Project status, Milestone plan, RACI matrix, Cross-team planning, Lessons learned |
| IT service management | Incident postmortem, Major incident command center, Problem analysis (Is / Is not), Change request & CAB, Service blueprint, SIPOC, Value stream analysis, Service catalog, On-call handover, Runbook, SLA / service review, Process model (BPMN): Incident |
| IT infrastructure | Network diagram, Rack layout, Container platform (cluster) |
| Diagrams | Flowchart, Org chart, Ishikawa (fishbone), 5 Whys method |

¹ Adaptation of a work under CC BY-SA 3.0, see [License](#license).

---

## Installation

### With Docker (recommended)

```bash
git clone https://github.com/laserrapt0r/vibeboard.git
cd vibeboard
cp .env.example .env            # set POSTGRES_PASSWORD to a long, random password
docker compose up -d --build    # starts PostgreSQL, ClamAV and vibeboard
```

After that, vibeboard is available at http://localhost:3000. The port is set by `PORT` in the `.env`.

Here is how to continue:
1. On the first visit the registration opens. **The first account automatically becomes administrator.**
2. Under **Administration → Mail server** enter the SMTP access. Only then can further people register, because every
   registration needs an email confirmation.
3. Under **Administration → General** enter the public address if vibeboard is reachable via a domain name.
4. Recommended: set up two-factor sign-in in the profile under “Security & devices”.

Alternatively, `ADMIN_EMAIL`, `ADMIN_PASSWORD` and optionally `ADMIN_NAME` in the `.env` create the administrator on
startup (you sign in with the email address).

ClamAV needs about 1.5 GB of memory. On the first start it downloads the virus signatures for a few minutes; until then,
uploads are rejected with a notice.

Useful commands:

```bash
docker compose logs -f app                                        # log
docker compose down                                               # stop (data is kept)
docker compose exec -T db pg_dump -U vibeboard vibeboard > backup.sql  # back up the database
docker compose --profile mailtest up -d                           # additionally a test mail server (Mailpit)
```

With the `mailtest` profile, enter the SMTP server `mailpit`, port `1025`, encryption “none” in the administration. All
emails then appear at http://localhost:8025, reachable only on the computer running Docker.

The bundled database runs under a user with full rights over that PostgreSQL server. Its port is not published, so only the
app reaches it. If you use a shared or existing server, create a separate user that owns only the vibeboard database.

### Without Docker

Requirements: Node.js ≥ 20.15, PostgreSQL ≥ 13, ClamAV (`clamd`) for uploads and `pg_dump` for backups before upgrades.

```bash
npm ci
DATABASE_URL=postgres://benutzer:kennwort@localhost:5432/vibeboard \
CLAMAV_HOST=127.0.0.1 BACKUP_DIR=/var/backups/vibeboard node server.js
```

The tables are created and migrated automatically on startup.

---

### On Kubernetes

Use the [Helm chart](deploy/helm/README.md) or the manifests in [deploy/kubernetes](deploy/kubernetes/README.md). The app must run with exactly one replica.

## Configuration

Environment variables (with Docker in the `.env`). ¹ Fixed in the container: with Docker, an entry in the `.env` has no effect, use a
`docker-compose.override.yml` instead ([example](docs/authentication.md#certificates-from-your-own-ca)):

| Variable | Default | Meaning |
|----------|----------|-----------|
| `PORT` | `3000` | HTTP port |
| `HOST` ¹ | `0.0.0.0` | Bind address |
| `POSTGRES_PASSWORD` | – (required) | Database password in the Docker setup |
| `POSTGRES_DB`, `POSTGRES_USER` | `vibeboard` | Database name and user in the Docker setup |
| `DATABASE_URL` | `postgres://vibeboard:vibeboard@localhost:5432/vibeboard` | Database connection without Docker (alternatively `PGHOST`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`, `PGPORT`) |
| `PUBLIC_URL` | – | Public address for links in emails, e.g. `https://board.example.de` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | – | Creates this administrator during initial setup – only if there is no active administrator yet and no account with that address (`ADMIN_USERNAME` is still accepted as the name) |
| `TRUST_PROXY` | `0` | Reverse proxy in front: `1` (one proxy), `2` … (several in a row) or a list of proxy addresses/networks, e.g. `127.0.0.1, 172.16.0.0/12`. Then evaluates `X-Forwarded-For` and `X-Forwarded-Proto` – see “Real IP addresses” |
| `CLAMAV_HOST`, `CLAMAV_PORT` | `clamav`, `3310` (Docker) | clamd service for the virus scan; empty = no scanner |
| `CLAMAV_TIMEOUT` | `30000` | Longest wait for the scanner per file in milliseconds |
| `BLOCKED_NETWORKS` | – | Your own networks with public addresses that link previews, inserting from a web address and webhooks must never reach, comma-separated; private networks are always blocked, for webhooks only while the administration does not allow internal targets (doing so also lifts this list for webhooks) |
| `CREDENTIALS_KEY` | – | Encrypts the credentials for other services in the database (mail server, LDAP, Keycloak, image search, AI service, Jira and Azure DevOps, webhooks, Nextcloud and WebDAV); at least 32 random characters (`openssl rand -hex 32`). Without it, they are stored in plain text and files from Nextcloud and WebDAV stay off. It isn’t in the database or its backups: keep it separately. See [Encrypted credentials](docs/integrations.md#encrypted-credentials) |
| `CREDENTIALS_KEY_OLD` | – | Only while changing the key: the previous `CREDENTIALS_KEY` |
| `OFFICE_CONVERTER_URL` | – | Gotenberg service for Office files, see [integrations](docs/integrations.md) |
| `KRB5_KTNAME` ¹ | `/etc/krb5.keytab` | Keytab for Kerberos, see [sign-in](docs/authentication.md) |
| `BACKUP_DIR` ¹ | `/backups` (Docker) | Directory for backups before database upgrades; empty = no backup |
| `BACKUP_KEEP` | `10` | Number of upgrades whose backups are kept |
| `APP_MEMORY_LIMIT` | `0` | Memory limit for the app container, e.g. `2g` (`0` = none, Docker Compose only). The limits for large requests at the same time follow it. 1 GB is enough for files up to 100 MB, for larger ones 2 GB is better |
| `DB_MEMORY_LIMIT`, `CLAMAV_MEMORY_LIMIT`, `GOTENBERG_MEMORY_LIMIT` | `0`, `4g`, `3g` | The same for the database, virus scanner and conversion service (Docker Compose only) |
| `APP_NODE_OPTIONS` | – | Switches for Node.js, e.g. `--max-old-space-size=3072` (Docker Compose only, otherwise `NODE_OPTIONS`) |
| `BOARD_CACHE_MB` | 40 % of the Node.js heap | Memory for loaded boards in MB; above it, unused boards are unloaded earlier |
| `DB_POOL_SIZE` | `10` | Database connections |
| `DB_STATEMENT_TIMEOUT` | `600` | Longest duration of a single database statement in seconds, `0` = unlimited; migrations, backups and cleanup are exempt |
| `BACKUP_BEFORE_UPGRADE` | `1` | `0` skips the backup (not recommended) |
| `ALLOW_DOWNGRADE` | `0` | `1` allows an older version to start on a newer database (not recommended) |
| `LOG_LEVEL` | `info` | Log level: `trace`, `debug`, `info`, `warn`, `error`, `fatal`, `silent`; can be changed at runtime in the administration |
| `LOG_FORMAT` | `text` | `text` (readable) or `json` (one JSON line per entry, e.g. for Loki, Elasticsearch, Graylog) |
| `DATA_DIR` ¹ | `./data` | Folder with JSON boards of an earlier file-based version for a one-time import |

Docker keeps container logs without a size limit unless told otherwise. Set a limit for all containers in `/etc/docker/daemon.json`, or per service in your own `docker-compose.override.yml` (example at the top of `docker-compose.yml`). vibeboard sets nothing here, so a log driver you have already configured stays in place.

You make all further settings in the administration.

---

## Accounts and sign-in

- **Sign in with the email address.** The name is only a display name: it may contain spaces, does not have to be
  unique and can be changed in the profile at any time. Older accounts without an email address can temporarily sign in
  with their name (only if it is unique) and are asked on the home page to add an address.
- **Registration** with name, email address and password.
  - The account only becomes active once the **confirmation link** from the email has been opened (valid for 48 hours).
  - The confirmation email can be requested again on the sign-in page.
  - Accounts that were never confirmed are removed automatically after 14 days.
- **Disposable email addresses** are blocked: a list of around 10,000 known providers, subdomains included.
  Additionally, the admin can block their own domains or allow only certain domains, e.g. the company domain.
- **Registration mode:**
  - *open*: After the email confirmation the account is active.
  - *with approval*: After the confirmation an admin activates the account. Admins are informed by email.
  - *closed*: Only admins create accounts or invite by email.
- **Password rules** according to NIST SP 800-63B:
  - Minimum length 12 characters (adjustable)
  - Rejected are the 10,000 most common passwords, known words with appended digits, keyboard sequences,
    repetitions and passwords that contain the name or email address.
  - Optionally also a check against “Have I Been Pwned” (k-anonymity).
  - A strength indicator helps with the choice. Forced special characters are deliberately not required.
- **Two-factor sign-in (TOTP):**
  - Set up via QR code with any common authenticator app
  - 10 recovery codes for emergencies
  - Can be made mandatory for administrators or for all accounts that sign in with a password
- **Forgot password** via an email link (valid for one hour).
- **Profile:**
  - Display name and color
  - Email address; a new address is only adopted after confirmation, the old one receives a notice
  - Change password; other devices are signed out in the process
- **Security & devices:** Overview of all signed-in devices with last activity. Individual or all other devices can be
  signed out.
- **Notifications** by email for security-relevant changes: password changed, email address changed,
  two-factor sign-in turned on or off, registration attempt with an address that is already in use.

### External sign-in

Besides local accounts, vibeboard can use **Keycloak**, **SAML**, **LDAP/Active Directory** and **Kerberos single sign-on**, and accounts can be managed through **SCIM**. All are optional and configured under *Administration → Sign-in*; LDAP is preset for Active Directory. Several methods can be active at once, and local administrators always keep an emergency access. Setup: [docs/authentication.md](docs/authentication.md).

## Permissions on boards

- Boards belong to the person who created them. The owner can
  - invite people as *editors*, *commenters* or *viewers*, optionally with an invitation email. Invitations go to the
    **exact email address** or from the list of people you are in a team with. A search across all accounts is
    deliberately not offered – nobody can use it to query the users of the installation. If there is no account for the
    address, vibeboard offers an invitation email after a confirmation prompt (valid for 30 days; only if registration
    is open and a mail server is set up).
  - share the link with all signed-in users for *viewing*, *commenting* or *editing*,
  - assign the board to a **team** – all members then receive the chosen role,
  - create **guest links** for people without an account (only if an admin has switched on guest access),
  - manage members, rename the board and delete it.
- **Viewers** see the board live and can vote, estimate, send reactions, and use cursor chat and the laser pointer.
  The version history is visible only to editors.
- **Commenters** may additionally comment, assign and resolve comments, and record walkthroughs.
- If a role applies from several sources (membership, team, workspace, link), the highest one counts. Permission changes take
  effect immediately.
- **Guests** see only the board of their link – no home page, no other boards, no profile or team features. When the
  link expires or is blocked, their accesses are deleted; their contributions are kept with their names.
- **Guests with “Contributions”** (off by default) may also add notes and edit, move and delete their own notes, up to
  a set number per guest. Everything else stays read-only for them. The server decides what belongs to a guest.
- **Administrators** have access to all boards.

## Administration

At `/admin`, for administrators only:

- **Overview:**
  - Users, share with two-factor sign-in, unconfirmed accounts
  - failed sign-ins in the last 24 hours
  - Boards, active connections, database size
  - Notices about pending approvals and missing settings
  - **System metrics**, updated every 5 seconds, with a history of the last 10 minutes:
    - CPU load of vibeboard and of the host, system load
    - Memory of vibeboard and of the container or host
    - Response time of the event loop
    - free disk space for the application and backups
    - Database connections and cache hit rate
    - Real-time connections, uptime, Node.js version
    - Tiles with bottlenecks are highlighted in red.
- **User management:**
  - Search and filters (pending, unconfirmed, deactivated, admins, without two-factor)
  - Create users, preferably by invitation email so that the person sets their own password
  - edit, activate, deactivate, grant admin rights
  - Resend the confirmation email or confirm the email manually
  - Create a password link, reset two-factor, end all sessions
  - delete, either transferring or deleting the boards as well; the last administrator is protected
- **Boards:** all boards with owner, members and sharing; change owner, move to the trash, restore from the trash or delete permanently
- **Workspaces:** all workspaces with managers and the number of members and boards; open and manage any of them
- **General:** Instance name, public address, registration mode
- **Security:** Minimum password length, check against “Have I Been Pwned”, disposable addresses, blocked or
  allowed domains, mandatory two-factor for admins or for all accounts with a password, sign-out after inactivity (off by default)
- **Collaboration:** Emails for mentions, team invitation links (off by default), teams by email domain, guest access (off by default) and its maximum validity, the “Contributions”
  guest level (off by default) and its note limit, who may create
  teams and workspaces, allow recordings and their maximum duration, camera picture in recordings (off by default), file attachments and maximum file size, audio and video (on by default) and their maximum size, voice messages in comments (off by default) and their maximum length, retention in the trash,
  webhooks (off by default) and whether internal webhook targets are allowed, link previews and inserting from web addresses (both off by default), custom shapes of people and teams (on by default), image search (off by default, needs your own key), files from Nextcloud and WebDAV and AI features (both off by default, under “Integrations”) and the hosts whose
  content may be embedded (none by default), embedding boards in other sites (off by default), showing boards on displays (off by default), conferences (off by default) and the rule for cleaning up unused boards with a preview (off by default)
- **Legal hold:** Put boards or people on hold, lift the hold, and export a board for an investigation. The export also contains private and hidden content that the administration can’t see otherwise, and is recorded in the security log. Every administrator can read any board in full this way; the security log is the control. Once a hold is lifted, owners can permanently delete the board right away: the 7-day grace period only stops automatic cleanup
- **Mail server:** SMTP host, port, encryption (STARTTLS, SSL/TLS, none), sign-in, sender,
  certificate check; test email also before saving
- **Design & templates:** logo, header color, welcome text and own help link, accent and palette colors, central templates, available shape packs, and custom shape packs (import Visio stencils, SVG or ZIP with a preview, rename, add, delete)
- **Legal:** Edit and publish the legal notice and privacy policy (see below)
- **Announcements:** Short notices for everyone or certain teams, for example before a maintenance window, with a start and an end; they appear on the home page and on open boards
- **Log:** Security log of the last 12 months with search, period and a filter for several events, also as a CSV file. It contains
  - sign-ins and failed attempts,
  - password, email and two-factor changes,
  - admin actions with IP address.

### Legal notice and privacy policy

- Under **Administration → Legal** both texts are maintained and published. The editor supports simple formatting
  (headings, paragraphs, lists, bold, italic, links) and shows a live preview.
- **Templates** to insert:
  - a legal notice according to § 5 DDG
  - a privacy policy tailored to vibeboard's actual data processing (account, board content, session cookie,
    security log, emails, optionally Pwned Passwords, data subject rights)

  Placeholders are in [square brackets]. The templates are not a substitute for legal advice.
- The pages `/impressum` and `/datenschutz` are reachable **without signing in**.
- They are linked on the sign-in and registration page, in the board overview, in the account menu of the boards
  and in the administration.
- Empty texts are not published; their links then disappear automatically.
- The texts are displayed without HTML. Entered markup appears as plain text, links are allowed only with http(s),
  mailto and tel.

---

## Accessibility

vibeboard aims for WCAG 2.2 AA outside the canvas, in the light and dark themes: full keyboard use of dialogs and menus, visible focus, skip links, screen reader announcements and reduced motion. On a board, the *Element list* offers the content as text; a chosen element can be moved with the arrow keys. Free drawing and arranging on the canvas remain visual. Automated checks with axe-core pass, but a test with real screen readers is still open.

## Languages

The interface, templates, error messages and emails are available in English, German, Spanish and French.

- The language follows the browser settings (first supported language); otherwise English applies. There is no
  separate selection in the application.
- Emails are sent in the recipient's most recently used language; invitations to addresses without an account in the
  language of the inviting person.
- Templates are created in the language of the person who inserts them; board content is not translated.
- The templates for the legal notice and privacy policy are in German because they refer to German law. The
  operator is responsible for these texts and enters them under Administration → Legal themselves.
- The dictionaries are in `public/i18n/`; `npm run check:i18n` checks them. The source language in the code is German.
  The requirements documents under `docs/anforderungen/` are in German.

## Virus protection for uploads

- **What is checked:** Every uploaded file, before it is stored or distributed to others:
  - Images via upload, drag & drop or clipboard
  - Images in imported boards
  - Thumbnails
  - File attachments, images and voice messages in comments, profile pictures, audio tracks, and images in template packages
  - SVG files for the administration’s shape packs and for custom shapes, Visio stencils in their original form
- **How it is checked:**
  - With ClamAV via the clamd protocol. In the Docker setup ClamAV runs as its own service and updates its
    signatures on its own several times a day (`freshclam`).
  - In addition, the file content must match the stated image type (PNG, JPEG, GIF, WebP, SVG).
- **On a detection:**
  - The file is not stored and is removed again from the uploading person; they see a message with the
    name of the detection.
  - The event is recorded in the security log.
- **Without a scanner:**
  - If no scanner is set up or it is not reachable, uploads are rejected by default. Both can be set in the
    administration under “Security”.
- **Log:** Every check result is in the application log (`[uploads]`, with result, file type, size,
  short hash, duration and user ID – never the content). Detections, rejected file types and files accepted unchecked
  during a scanner outage are additionally in the security log.
- **In the administration:** Status and signature state are in the overview, along with blocked and unchecked
  accepted uploads of the last 30 days. If the signatures are older than three days, a warning appears.

## Versions and upgrades

- **Version numbers:** vibeboard follows [Semantic Versioning](https://semver.org/). The version is in
  `package.json`, all changes in the [CHANGELOG](CHANGELOG.md).
- **Automatic upgrade on startup:** When a new version is started, it updates the database itself –
  even across several versions:
  1. A database lock prevents parallel upgrades by several instances.
  2. If migrations are pending, a **backup** with `pg_dump` is created first (Docker: volume `backups`, those of
     the last 10 upgrades are kept). If it fails, the database stays unchanged and startup is aborted.
  3. The migrations run one after the other, each in its own transaction; an error is rolled back
     completely.
  4. Version, predecessor and backup are recorded in the version history (Administration → Overview).
- **Downgrade protection:** An older version does not start on a database that has already been used by a newer one.
- **Open boards** receive the notice “Reload” after an update.
- **Update in the Docker setup:** `git pull && docker compose up -d --build`.
- **Restoring a backup** replaces everything currently in the database. Back up the current state first if you still need it.

  ```bash
  docker compose stop app
  docker compose run --rm app node lib/restore.js                            # list backups made before upgrades
  docker compose run --rm app node lib/restore.js FILE.dump                  # restore one of them
  docker compose run --rm -T app node lib/restore.js - < backup.sql          # or a backup of your own
  docker compose up -d                                                       # start again, unless you go back to an older version
  ```

  Afterwards everybody signs in again. Everything else is as it was at the time of the backup: check accounts disabled, passwords and roles changed,
  and shares, access tokens and guest links revoked since then.
  Both `pg_dump` formats work. If the file is incomplete or a step fails, the database stays as it was.
  The old and the new state need disk space at the same time. To go back to an older version, restore the backup with the new version
  first, then start the older one instead
  (`git checkout`, then `docker compose up -d --build`). Kubernetes: see [deploy/](deploy/).
  Versions before 4.50.0 can’t read encrypted credentials: to go back, restore the backup made before the upgrade. That backup contains
  the credentials in plain text.

---

## Logging

- **Levels** according to the usual scheme:

  | Level | Content |
  |---|---|
  | `fatal` | Errors that end operation (e.g. startup failed) |
  | `error` | Errors someone should fix (e.g. sending email, saving, unexpected server errors with stack trace) |
  | `warn` | Anomalies without failure (e.g. upgrade without backup, rejected uploads, slow requests over 2 s) |
  | `info` | important processes (startup, upgrades, changed log level) – **default** |
  | `debug` | additionally every request (method, path, status, duration) and rejected requests |
  | `trace` | everything |

- **Setting:**
  - Via `LOG_LEVEL`, or in the administration under “General → Logging”.
  - The setting in the administration applies immediately and is kept across restarts.
- **Format:**
  - `LOG_FORMAT=text` produces readable lines with timestamp (UTC), level, component and fields.
  - `LOG_FORMAT=json` writes one JSON line per entry, for log collection systems.
  - Errors and warnings go to stderr, everything else to stdout.
  - View in the Docker setup: `docker compose logs -f app`.
- **Request ID:**
  - Every request receives an ID. It is in the header `X-Request-Id` and in all log entries of that request.
  - On server errors the browser also receives the ID, so that an error can be found again in the log.
  - An upstream proxy can supply its own ID.
- **Data minimization:**
  - Passwords, tokens, cookies and keys are redacted automatically.
  - IP addresses, email addresses, query parameters and board content are not logged.
  - Security-relevant events are kept separately in the security log of the administration.

## Security

**Accounts**
- Passwords: scrypt with N=2¹⁷, r=8, p=1 (OWASP recommendation) and salt; constant-time comparison, also for
  unknown user names. Older hashes are renewed automatically at the next login.
- At most two hash computations at the same time, so that mass sign-in attempts cannot overload the server.
- Rate limits for sign-in, registration, two-factor codes, “Forgot password” and confirmation emails.
- TOTP codes cannot be reused; recovery codes are stored only as hashes.
- Protection against account enumeration:
  - “Forgot password” and “Resend confirmation email” always respond the same way.
  - A registration with an email address that is already in use looks from the outside like a normal registration.
    The owner of the address is informed by email instead.
- One-time links (confirmation, reset, invitation) are random (256 bits), time-limited and usable only once.
  Only their hash is in the database.

**Sessions**
- The session cookie is `HttpOnly`, `SameSite=Lax` and, under HTTPS, `Secure` with the `__Host-` prefix. Only a
  SHA-256 hash of the token is in the database.
- Sessions expire after 30 days or after 14 days without activity. Optionally, the server signs people out after a short time without input, with a warning beforehand; background requests do not count.
- Password change, deactivation and sign-out also end open live connections.

**Web**
- Strict Content Security Policy: only own scripts, no inline scripts, no third-party sources, no embedding in
  frames. The only exception is the view-only page for embedded boards, and only for the sites the administration allows.
- Further headers: HSTS (under HTTPS), `X-Frame-Options: DENY`, `X-Content-Type-Options`,
  `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, `Referrer-Policy`, `Permissions-Policy`
  (microphone only for the site itself, for walkthroughs with audio; camera only on the board page and only if the administration allows it for walkthroughs; no location).
- CSRF protection: Modifying API calls need the header `X-Vibeboard: 1`.
- Permissions are checked on the server, for the REST API and the real-time channel – including comment, facilitation
  and team permissions. Guest access is rejected by every interface that does not explicitly allow it.
- Board elements are checked on the server and when rendering (color whitelist, numbers enforced, images only
  embedded). This way no markup or script can be injected.
- Links in emails are built only from the configured public address or from addresses of this machine. A
  forged `Host` header cannot redirect them.
- Timeouts against slow connections (Slowloris), size limits for requests.

**Operation**
- The application's Docker container runs as a normal user with a read-only file system, without Linux capabilities
  and with `no-new-privileges`.
- Without a database password set, docker-compose does not start.
- For operation on the internet, a reverse proxy with HTTPS belongs in front (e.g. Caddy, nginx, Traefik). Then set
  `TRUST_PROXY=1` and `PUBLIC_URL`.
- The reverse proxy must accept large uploads. **nginx refuses everything over 1 MB unless told otherwise**, so always set `client_max_body_size 40m;` there. If you raise the limit for audio and video (25 MB by default) or attachments, raise this value too, and the limits of ClamAV (`StreamMaxLength`, `MaxFileSize`). Walkthroughs with camera picture take about 2.5 MB per minute and up to 88 MB per request: allow `client_max_body_size 100m;` for them, or shorten the longest recording. Uploading them needs a connection of at least 1.3 Mbit/s.

### Real IP addresses in the log

If the log shows the same private address such as `172.20.0.1` for all requests, vibeboard is not seeing the users'
address but that of the Docker network (gateway). This happens when

- a **reverse proxy on the host** (nginx, Caddy, Apache) forwards to `localhost:3000` – Docker then passes the
  connection on through its helper process `docker-proxy`, or
- users access via **IPv6** or from the server itself – this also goes through `docker-proxy`.

Remedy:

1. **With a reverse proxy (recommended):** The proxy must set the header `X-Forwarded-For` (Caddy and Traefik do this
   on their own, with nginx `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` and
   `proxy_set_header X-Forwarded-Proto $scheme;`). Then set `TRUST_PROXY=1` in the `.env`.
   Important: The application's port must then be reachable **only by the proxy**, otherwise callers could set the
   header themselves and fake an address. To do this, set `PORT=127.0.0.1:3000` in the `.env` –
   docker-compose then publishes the port only on the host itself.
2. **Without a reverse proxy:** For IPv4 access from outside, vibeboard sees the real address if Docker does not use
   the `docker-proxy`: enter `{ "userland-proxy": false }` in `/etc/docker/daemon.json` and restart Docker.
   For IPv6 the Docker network must support IPv6, otherwise only the reverse proxy remains.

The administration (overview) shows a notice if your own request arrives with a Docker gateway address or with
`X-Forwarded-For` but without `TRUST_PROXY`.

## Data storage and privacy

All data is stored in your own PostgreSQL database:

| Table | Content |
|---------|--------|
| `users` | Accounts with role, status, confirmation time, password hash, two-factor key, hashed recovery codes |
| `sessions` | Sign-in sessions (token hash, device, IP address, last activity) |
| `tokens` | One-time links for confirmation, invitation and password reset (only as a hash) |
| `audit_log` | Security log, kept for 12 months |
| `settings` | Instance settings, including SMTP access |
| `boards`, `board_members`, `board_visits` | Boards, sharing, recently opened boards (for “since your last visit”) |
| `board_cleanup` | Boards marked for cleanup, since when, and which owners were notified |
| `elements` | One record per board element; images are embedded scaled down |
| `board_versions` | Saved snapshots of boards |
| `notifications` | Notifications (mention, reply, assignment), kept for 90 days |
| `board_activity` | Activity history, summarized, 90 days or at most 2000 entries per board |
| `guest_links` | Guest links (only as a hash) with role and expiry; guest accesses are accounts with the role `guest` |
| `board_embeds` | Embeds of a board or frame (only as a hash) with expiry |
| `display_codes`, `board_displays` | Codes of waiting displays and paired displays (only as hashes) with expiry |
| `element_owners` | Which guest a note belongs to; deleted together with the guest access |
| `anon_deleted` | Deleted anonymous notes, so that undo keeps them anonymous after a restart |
| `server_secrets` | Server-generated secret used to verify element IDs; created on first start |
| `shape_packs`, `shape_pack_icons` | Custom shape packs: name, source and licence note, cleaned drawings (never the uploaded file) |
| `own_shape_packs`, `own_shapes` | Custom shapes of people and teams: name, source, cleaned drawings |
| `tool_presets` | Tool presets of a person |
| `reviews`, `review_people`, `review_rounds`, `review_round_people` | Reviews, reviewers and their decisions, earlier rounds with reasons |
| `board_classes` | Confidentiality levels: name, color, ranking, limits |
| `board_news` | Status updates of boards with their author |
| `teams`, `team_members`, `folders`, `folder_boards` | Teams, memberships, folders |
| `workspaces`, `workspace_sections`, `workspace_boards`, `workspace_members` | Workspaces: overview, sections, members, boards |
| `synced_areas` | Synchronized copies: which part of which board a copy refers to, without content |
| `board_recordings` | Recorded walkthroughs with time track and optional audio or camera track |
| `team_invitations`, `pending_invites` | Open invitations to teams or to addresses without an account (address, role, inviting person; at most 30 days) |
| `team_domains`, `team_links`, `team_left` | Email domains and invitation links (only as a hash) of teams; who left or was removed, so that nobody is added again automatically |
| `board_files` | File attachments (content, name, type, size, PDF preview); removed after 7 days without a reference |
| `board_polls` | Results of quick polls (only totals, no individual votes) |
| `user_templates` | Own and team templates |
| `area_templates` | Templates for whole areas (several boards each) |
| `template_links` | Template links of boards (only as a hash) with expiry and number of copies |
| `webhooks` | Chat integrations (address, format, events, last status) |
| `board_chat`, `board_chat_reactions`, `board_chat_reads` | Board chat: messages, reactions, read position per person |
| `api_tokens` | Personal access tokens for the API (only as a hash) with name, scope, expiry and last use |
| `api_replays` | Repeated requests to the API: hashes of the key and content, and the id of what was created; removed after about 24 hours |
| `board_favorites` | Which boards a person has starred |
| `comment_images` | Images and voice messages in comments; removed after 7 days without a reference |
| `comment_follows` | Which comment threads a person follows |
| `comment_marks` | Threads a person has pinned or marked as unread |
| `user_avatars` | Profile pictures |
| `board_follows` | Who follows changes to which board |
| `link_unlocks` | Who has entered the password of a protected board link, and when |
| `deleted_elements` | Deleted elements that can be restored; same retention as the trash, at most 500 per board |
| `slide_notes` | Speaker notes per frame, readable only by people who can edit the board |
| `board_notes` | Notes on the board as a whole |
| `cloud_servers`, `cloud_accounts` | Nextcloud and WebDAV servers added by the administration, and each person’s credentials for them, encrypted with `CREDENTIALS_KEY` |
| `cloud_revokes` | App passwords still to be revoked in Nextcloud, encrypted; removed after 7 days at most |
| `unfinished_copies` | Copies of a folder still in progress; the next start moves leftovers to the trash |
| `announcements`, `announcement_teams`, `announcement_seen` | Announcements by the administration, the teams they are for, and who has hidden them |
| `due_told` | Which due tasks someone has already been reminded of (no content) |
| `legal_holds`, `legal_hold_boards`, `legal_archive` | Legal holds, the boards they cover, and copies of what was deleted there meanwhile |

- Outgoing connections exist only to the configured mail server and, if enabled, to the Pwned Passwords API and
  to the webhooks set up by users and to pasted web addresses (link previews and inserting files, public addresses only) and to Pixabay for the image search, plus to the Nextcloud and WebDAV servers and the AI service added by the administration. If hosts for
  embedded content are allowed, the browser connects to them directly, but only after a click.
- In the browser, vibeboard stores only view settings (zoom, a copy of the chosen appearance, tool options) in `localStorage`;
  the service worker of the installable app keeps the interface and scripts for offline use (no board data).
- The repository contains no user data: `data/`, `.env` and database files are excluded in `.gitignore`.

---

## Dependency updates

Dependabot watches npm packages, GitHub Actions and the Docker base image. Security updates arrive at once; other updates wait seven days, so that a compromised release can be discovered first. Patch and minor updates are merged automatically once all checks pass; major updates need a review. Updates reach your server only with your next `git pull` and rebuild. Pull the other images with `docker compose pull`. They follow moving tags; to pin a version, enter its digest (`name@sha256:…`).

## Requirements and contributing

- [docs/anforderungen](docs/anforderungen/README.md) describes all features as requirements with permanent IDs
  and acceptance criteria (the requirements documents are in German).
- [CONTRIBUTING.md](CONTRIBUTING.md) defines what belongs to every new feature:
  - Add the requirement
  - Increase the version
  - Update the CHANGELOG
  - Migration plus upgrade test

---

## Architecture

```
server.js              HTTP-Server, Seiten-Routing, Sicherheits-Header, CSRF-Schutz, Timeouts
lib/
  db.js                PostgreSQL-Pool, Schema-Migrationen
  auth.js              Kennwort-Hashes, Sessions, Einmal-Tokens, Zwei-Faktor-Tickets, Rate-Limits
  password.js          Kennwortrichtlinie (Länge, Listen, Muster, optional HIBP)
  email.js             E-Mail-Prüfung, Wegwerf-Domains, Sperr-/Erlaubnislisten
  totp.js              Zeitbasierte Einmalcodes (RFC 6238), Wiederherstellungscodes
  audit.js             Sicherheitsprotokoll
  audit-search.js      Sicherheitsprotokoll durchsuchen und als CSV-Datei ausgeben
  announcements.js     Ankündigungen der Administration
  version.js           Versionsverwaltung, automatisches Upgrade, Sicherung, Downgrade-Schutz
  virusscan.js         ClamAV-Anbindung (clamd), Dateityp-Prüfung
  uploads.js           Prüfrichtlinie für hochgeladene Dateien
  boards.js            Zugriffsrechte, Board-Cache, verzögertes Speichern, Echtzeit-Räume, Long-Polling,
                       privater Modus, Schätzrunden, Versionen, Moderation
  comments.js          Kommentar-Operationen (Autorschaft, Erwähnungen, Zuweisung)
  comment-images.js    Bilder und Sprachnachrichten in Kommentaren (Prüfung, Grenzen, Aufräumen)
  board-follows.js     Änderungen an Boards abonnieren und gebündelt melden
  comment-follows.js   Kommentar-Threads folgen
  comment-marks.js     Angeheftete und als ungelesen gemerkte Threads
  text-mentions.js     @Name in Elementen
  follow-next.js       Folgen über den Boardwechsel hinweg
  profiles.js          Profilbild und Kurzbeschreibung
  review-content.js    Geprüfter Inhalt: Fingerabdruck und Sperre
  notify.js            Benachrichtigungen (Glocke, live, E-Mail)
  activity.js          Aktivitätsverlauf (zusammengefasst)
  deleted-elements.js  Gelöschte Elemente aufbewahren und wiederherstellen
  link-policy.js       Vorgaben für Link-Freigaben: höchste Stufe, Ablauf ohne Nutzung
  slide-notes.js       Sprechernotizen zu Frames
  board-notes.js       Notizen zum ganzen Board
  search.js            Suche in den Inhalten aller zugänglichen Boards
  guests.js            Gastlinks und Gastzugänge
  embeds.js            Einbettungen: Verwalten und Inhalt für fremde Seiten
  displays.js          Boards auf Displays: Code, Kopplung, Prüfung bei jedem Abruf
  conference.js        Konferenzadresse eines Boards
  teams.js             Teams und Ordner
  workspaces.js, workspace-access.js  Arbeitsbereiche und ihre Wirkung auf die Rechte an Boards
  synced.js, synced-watch.js  Synchronisierte Kopien: Rechte und Inhalt je Person, Meldung bei Änderungen
  ai.js, ai-provider.js  KI-Funktionen: Rechte, Inhalt und Prüfung der Antwort; Abrufe an den eingetragenen Dienst
  team-join.js         Teams nach Domain und Einladungslinks für Teams
  board-bulk.js, board-info.js, folder-copy.js  Sammelaktionen, Beschreibung und Status, Ordner duplizieren
  template-links.js    Vorlagenlinks (eigene Kopie eines Boards per Link)
  area-templates.js, board-links.js, copy-jobs.js  Vorlagen für ganze Bereiche, Verweise zwischen Boards, lange Vorgänge
  template-package.js, template-package-worker.js  Vorlagenpakete ausgeben und einlesen
  side-process.js      Rechnen mit fremden Daten in einem eigenen Prozess mit Speicher- und Zeitgrenze
  send-stored.js, gate.js  Dateien stückweise ausliefern, gleichzeitige Vorgänge begrenzen
  budget.js            Vorrat an Arbeitsspeicher für Anfragen und Antworten, je Person und gesamt
  branding.js          Erscheinungsbild: Logo, Kopfzeile, Willkommenstext, Hilfe-Link
  recordings.js        Aufgezeichnete Rundgänge (webm.js: Kamerabild und Ton neu verpacken und kürzen)
  sanitize.js          Prüfung von Board-Elementen
  settings.js          Einstellungen der Instanz
  mail.js              E-Mail-Versand
  setup.js             Admin aus Umgebungsvariablen, Import alter Boards, Aufräumen
  routes/              REST-API: auth.js, boards.js, collab.js, admin.js, legal.js
  data/                Liste der Wegwerf-Domains und häufigen Kennwörter
scripts/test-upgrade.js  Upgrade-Test für Datenbank-Migrationen (npm run test:upgrade)
docs/anforderungen/      Anforderungsdokumente
public/
  auth.html            Anmelden, Registrieren, Bestätigen, Kennwort  → js/auth.js
  legal.html           Impressum, Datenschutzerklärung (öffentlich)  → js/legal.js, js/markdown.js
  index.html           Board-Übersicht                               → js/dashboard.js, js/notifications.js
  guest.html           Beitritt per Gastlink                         → js/guest.js
  join.html            Beitritt zu einem Team per Link               → js/join.js
  use.html             Kopie über einen Vorlagenlink                 → js/use.js
  embed.html           Eingebettetes Board, nur ansehen              → js/embed.js
  display.html         Board auf einem Display, nur ansehen          → js/display.js (Betrachter: board-viewer.js)
  board.html           Board-Editor                                  → js/main.js (core, ui, collab, render, sync, …)
                       teamwork.js (privater Modus, Schätzrunde), planning.js (Aufgaben, Versionen, CSV-Import),
                       moderation.js, activity.js, recording.js, recording-camera.js, notifications.js, banners.js (Arbeiten im Team),
                       diagram-parse.js / diagram-text.js (Diagramm aus Text), highlight.js (Code-Blöcke),
                       templates.js / templates-tech.js / templates-diagrams.js / template-kit.js (Vorlagen)
  admin.html           Administration                                → js/admin.js
```

**Real-time:**
- Each client receives changes via Server-Sent Events (`/api/boards/:id/events`) and sends its own changes
  bundled via POST.
- If no greeting arrives over the stream within 4 seconds, the client uses long polling
  (`/api/boards/:id/poll`). For testing this can be forced with `?transport=poll`.
- The server keeps active boards in memory, distributes changes immediately and writes them to the
  database in batches.
- If two people change different properties of the same element at the same time, both changes stay. For the same property, the
  last change wins. Text typed together is merged, tables are reconciled
  cell by cell, comments via their own operations (the server adds author and time).

---

## License

vibeboard is licensed under the [MIT License](LICENSE).

Exceptions and third-party content, details in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md):

- **Business Model Canvas**: Adaptation of the “Business Model Canvas” by Strategyzer AG (strategyzer.com), licensed under
  [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).
- **General icons**: [Tabler Icons](https://tabler.io/icons) by Paweł Kuna, npm package `@tabler/icons` 3.50.0, [MIT License](public/vendor/icons/LICENSE). Brand logos from the set are not included.
- **Kubernetes icons**: [Kubernetes Icons Set](https://github.com/kubernetes/community/tree/main/icons) by The Kubernetes Authors, [Apache License 2.0](public/vendor/symbols/LICENSE-APACHE-2.0). The Kubernetes logo is not included.
- **IT and engineering**: [IBM Carbon icons](https://github.com/carbon-design-system/carbon/tree/main/packages/icons), npm package `@carbon/icons` 11.91.0, [Apache License 2.0](public/vendor/symbols/LICENSE-APACHE-2.0). IBM products and third-party logos are not included.
- **Affinity**: [network symbols](https://github.com/ecceman/affinity) by ecceman, public domain ([Unlicense](public/vendor/symbols/LICENSE-UNLICENSE)).
- **Red Hat**: [Red Hat Icons](https://github.com/RedHat-UX/red-hat-icons) 2.3.1 by Red Hat, Inc., [CC BY 4.0](public/vendor/symbols/LICENSE-CC-BY-4.0). A selection with translated names. The Red Hat logo is not included. vibeboard is not affiliated with Red Hat.
- **Cisco**: [Network Topology Icons](https://www.cisco.com/c/en/us/about/brand-center/network-topology-icons.html), © Cisco Systems, Inc. They may be used unmodified and only in network diagrams, see the [Cisco terms of use](https://www.cisco.com/c/en/us/about/brand-center/copyright-use.html). They are not covered by the MIT license. vibeboard is not affiliated with Cisco.
- **Electrical and process engineering symbols**: drawn for vibeboard after IEC 60617 and ISO 10628-2, MIT like vibeboard.
- **Lean Canvas**: Adaptation of the “Lean Canvas” by Ash Maurya (leanstack.com), based on the Business Model Canvas,
  licensed under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).
- **Icons**: partly from or after [Lucide](https://lucide.dev) (ISC) and [Feather](https://feathericons.com) (MIT).
- **Disposable domains**: [disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains) (CC0).
- **Common passwords**: [SecLists](https://github.com/danielmiessler/SecLists) (MIT).

Product and method names mentioned (e.g. Jira, Azure DevOps, Excel, Microsoft Teams, Slack, Mattermost, Rocket.Chat,
Matrix, Kubernetes, Mermaid, PlantUML, UML, BPMN, Nextcloud, Visio) belong to their respective owners and serve only as description; this does not
imply any connection or endorsement. vibeboard is an independent open-source project with no connection to Vibe, Inc. or
its products. There is no warranty; see [LICENSE](LICENSE).
