---
title: Architecture
parent: Technical specification
summary: The services, how a request flows, and the two front doors.
---
### Services (Docker compose project `weft-core`)

| Service | Built from | What it does |
| --- | --- | --- |
| postgres | `pgvector/pgvector:0.8.7-pg17` | all data, row-level security, LISTEN/NOTIFY, vectors |
| postgrest | `postgrest/postgrest:v16.5` | the API, generated from the `weft` schema |
| svc | `services/svc` (Node) | sign-in (Weft accounts, optionally Cloudflare Access) and live notices over websockets |
| assistant | `services/assistant` (Node, Anthropic SDK) | answers, proposals, provider settings, the embedding worker |
| collab | `services/collab` (Hocuspocus 4.8, Yjs 13) | live co-editing of documents, wiki pages and whiteboards |
| files | `services/files` (Node, pdf.js, mammoth) | uploads, text extraction from PDF, Word and text files, downloads, all as the person |
| office | `onlyoffice/documentserver:9.4` (optional, profile `office`) | the spreadsheet engine: the editor at `/office/`, live co-editing, conversions. Keeps no data; sheets live in the database |
| mcp | `services/mcp` (Node, MCP SDK) | the connector for AI apps: MCP tools at `/mcp` and its own OAuth sign-in, acting as the person |
| web | `services/web` (nginx, React 19, Vite) | the app, and the one entry point for everything above |

### A request

1. The browser signs in at `/auth/`: with an email and password, an invite or reset link, or (if configured) Cloudflare Access's signed header. svc returns a Weft token (HS256, 15 minutes) and, for Weft accounts, sets a session cookie that renews the token before it expires.
2. Every API call sends that token to PostgREST at `/api/`. PostgREST switches to the database role in the token (`weft_user`), runs `weft_private.pre_request()` (the agent fence, 070), and row-level security decides every row.
3. The browser keeps one websocket at `/live`. svc listens to Postgres notices and forwards each one only to members of its space. A notice carries the table, operation, id and space, never content (task and board-column notices add the list's id, poll notices the poll's, form notices the form's, link notices the list's); the browser fetches the row through the API, so the database still decides.
4. Documents open a second websocket at `/collab`. The collab server checks and loads each document as the person, through row-level security.
5. Files go to `/files` (upload, at most `FILE_MAX_MB`, default 25) and come back from `/files/<id>`; the files service does every database step as the person, so row-level security decides. The type is read from the bytes, not trusted from the name, and anything that could run scripts (HTML, SVG, unknown types) always downloads rather than opening.
6. Spreadsheets open the engine's editor in an iframe from `/office/` (same address, so nothing else may frame it). The browser first asks `/files/<id>/editor` for a configuration signed with `OFFICE_JWT_SECRET`, with edit or view decided by row-level security; the engine refuses anything unsigned. The engine fetches the sheet from the files service and posts saves back to it on the private network (`/files/<id>/office-file` and `office-save`, each with its own short-lived Weft token; the web front door never serves them). See **Spreadsheets**.
7. The search box calls `weft.search` through the API (word matches, as the person) and `/assistant/search/related` (matches by meaning, with the person's own token). Besides messages, items and events it covers the apps that are not items (announcements, RSVPs, bookings, shifts, time off, kudos, milestones, journal pages, profiles) through the `weft.records` view, which runs as the person, so nothing is copied and each keeps its own visibility.
8. Questions go to `/assistant/ask`. The assistant reads and searches with a short-lived token minted for the asker, so it can never see more than they can.
9. AI apps (Claude, for one) call `/mcp` with an OAuth token from `/oauth/token`. The connector turns it into a five-minute Weft token for the person who approved the app and calls the API, the meaning search and, for page edits, the collab server's internal edit port (1235, never routed by nginx), so the database decides here too. See **Connector for AI apps**.

### Front doors

- **The app port** (`WEFT_BIND`:`WEFT_PORT`): everything people use. The test sign-in returns 404 here.
- **127.0.0.1:3011**: test sign-in for the `@example.com` accounts, from the server only.

### Libraries

BlockNote 0.57 (documents and wiki), Excalidraw 0.18 with Weft's own Yjs binding (whiteboards), AG Grid Community 36 (tables), FullCalendar 7 (calendar, including repeating events, tasks due, milestones, your shifts, bookings (including weekly ones) and time off, each kind switched on or off and remembered per person), plain React (task lists with repeating tasks, tasks made from a chat message and All my tasks across lists, boards with native drag and drop, polls and forms with closing times, link lists, address books, decision logs, Q and A boards, checklists, expense lists (suggested pay-backs recorded in one press), inventories (with back-by dates), goal sets (key results typed or counted from a task list), retros (with the previous retro's actions and their tasks on top), glossaries, ideas boards (planned ideas become tasks, declined ones keep a reason), announcements (with Got it and a count for editors and owners), kudos, timelines, journals, meetings, RSVPs, bookings, shifts (with copying a day or a week on), time off, away warnings on tasks, shifts and meeting actions, comments on tasks and board cards, meeting decisions sent to a decision log, profiles with who knows what and recent kudos; downloads as CSV, iCalendar and vCard built in the browser by `services/web/src/download.js`, no library), `@anthropic-ai/sdk` (Claude), `@modelcontextprotocol/sdk` (the connector), fflate (reading .xlsx text). All open source under MIT, MPL-2.0 or PostgreSQL licences; none of BlockNote's GPL or commercial packages are used. The optional spreadsheet engine, OnlyOffice Docs Community, is AGPL v3: Weft runs its official image unmodified as a separate service and contains none of its code.
