# 044 Artifacts (what people and agents create or upload)

Status: draft, 2026-12-06. Not implemented. Owner asks (pt-BR, 2026-12-06): a screen "Artefatos" listing everything
people and agents created or uploaded; create new (document, sheet, board...) and upload; share with members and
agents; storage on disk by default with an optional S3 service for teams; live editing with several people and agents
at once, showing where an agent is working (that part is spec 045). Ideas only come from a review of another product's
public design (nothing of its code, copy or visuals is taken). Builds on 038 (`artifacts` port) and 043 (kinds,
viewers, `ArtifactStore` read contract).

## Goal

One place, "Artefatos" (en: "Artifacts"), where a person finds, opens, creates, shares and trashes what the work
produced: a report an agent wrote, a sheet, an uploaded picture. Today there are three separate worlds (message
attachments, files in the chat's folder, knowledge pages) and no list that spans them.

## Owner decisions

| # | Decision |
|---|---|
| O1 | The screen and the concept are called Artefatos / Artifacts (code: `artifact`, table `artifacts`, spec folder `044-artifacts`). Never "Drive". |
| O2 | (2026-12-06, final) Default storage is files on disk under the data folder, behind the same `BlobStore` contract. S3 (any S3-compatible endpoint, including a RustFS or SeaweedFS the admin runs) is the optional backend for team servers and for durability off the machine. Zorel does not bundle or supervise an object-store service in this spec. |
| O3 | The screen has "Novo" (create) and "Enviar arquivo" (upload), search, filter, grid/list, group by date, trash. |
| O4 | Each artifact can be shared with members and agents, with a level per row. Only an admin configures S3. An artifact made outside a chat starts private to its creator (D6, confirmed). |
| O5 | Live multi-editor sync with agent presence is wanted (spec 045); this spec leaves the seams for it. |
| O6 | Agent tools are Zorel's own gateway tools (MCP gateway of the turn), never a third-party MCP writing into artifacts. |

## Rules

- The `artifacts` table is an **index**: it points at where the bytes live (attachment, knowledge page, file in a
  chat folder, or a file owned by the artifact itself). It never copies bytes that already have an owner.
- Every read and write goes through one access check on the server (below). Not found and not allowed look the same
  to the caller, so a private chat's file is never confirmed to exist.
- Clients never get storage credentials or a storage path. Bytes come from a server route after the access check.
- Heavy viewers and editors load lazily (spec 043 registry). UI: tokens only, `@zorel/ui` components, no AI icons,
  no focus rings, empty states with `EmptyState`, kebab-case files, comments in English, strings in `packages/i18n`.
- Works on macOS, Windows and Linux; every path parser keeps its `/`, `\`, drive-letter and UNC tests.

## Model

```
artifacts            id, kind, title, excerpt, owner_type (person|agent), owner_id,
                     chat_id?, project_id?, source (attachment|page|file|own), ref,
                     current_version, trashed_at?, thumb_key?, created_at, updated_at, access columns (below)
artifact_versions    artifact_id, n, storage (disk|s3), blob_key, content_type, size, sha256,
                     author_type, author_id, run_id?, created_at         -- only for source "own"
```

- `kind`: document, sheet, board (later), image, pdf, html, diagram, file. Decided by the
  `content-kind` table of 043 for uploads and files; set at creation for artifacts Zorel creates.
- Existing sources stay the owners of their bytes (`attachments`, `pages` + `page_versions`, the chat folder under
  `inside()`); the index row keeps `ref` and a cached title and excerpt. Files in a chat folder are indexed by relative
  path and re-checked with `inside()` on every read.
- Versions with `sha256` exist for artifacts Zorel owns (`source = own`); `page_versions` already versions pages.
- Index rows are created: on upload; when an agent creates one with a tool; when a person creates one with "Novo";
  when an attachment or a chat file is first shown in Artefatos (lazy index), never by scanning the disk.

## Storage

Two kinds of data, two homes (the hybrid split):

| What | Where |
|---|---|
| Index, metadata, search text, permissions, and the live editing state (045: small, frequent writes) | SQLite |
| Bytes Zorel does not edit (uploads, images, PDFs, uploaded xlsx, message attachments) and every saved version of a document or sheet (a snapshot exported from the live state) | `BlobStore` |
| Files of the project folder (a working tree, usually git) | Never Zorel's: they stay on disk, indexed by path, never moved to the store |

```
BlobStore { put(key, stream, {size, sha256}) · get(key, range?) · head(key) · delete(key) · list(prefix) }
  DiskBlobStore  <dataDir>/artifacts/...                           default
  S3BlobStore    Bun S3Client({ endpoint, bucket, credentials })   optional, admin-configured
```

- Message attachments use the same `BlobStore` (D4 decided: one switch, one migration for everything Zorel
  keeps). The chat-file trash stays on disk.
- **Objects are immutable**: a new version is a new key (`<workspace>/<artifact>/<uuid>`), never an overwrite, so nothing
  depends on the service's own versioning. Keys never carry a bare hash; `sha256` is kept in the database and checked
  after a write and on migration.
- **Write order and cleanup**: object first, then the database row. A reconciler job removes objects with no row
  (a crash between the two) and removes trashed artifacts' objects after retention; it never deletes anything younger
  than a grace period. A listing vs database report is available to admins.
- **Streaming**: uploads and downloads stream through the server (access check, size caps, Range support); big uploads
  use multipart. Presigned URLs are only possible with an external endpoint that clients can reach (the managed
  sidecar is loopback), so they stay an optional optimisation with their own review.
- **Disk implementation (decided 2026-12-06: Bun's own APIs, wrapped in Effect)**: `Bun.file` / `file.writer()` /
  `file.slice().stream()` for bytes, `node:fs` for directories and `rename` (the server's existing rule), and Effect only
  at the service boundary (`BlobStore` returns `Effect` with typed errors `NotFound`, `TooLarge`, `Io`, built with
  `Effect.tryPromise`); Effect's `FileSystem` (a `node:fs` adapter on Bun) is not used on the byte path.
  - Write: stream the upload into a temp file inside `artifacts/` (same volume, so `rename` is atomic), hash with
    `sha256` while writing, then `rename` to the final key; a crash never leaves a half object under a real key.
  - Read: `Response(Bun.file(path).slice(start, end + 1))` (zero-copy where the OS allows), `Range` with a small parser
    that has table tests (`bytes=a-b`, `a-`, `-n`, beyond the end, empty, 416), `ETag` from `sha256`, `If-None-Match`.
  - Content type lives in the database with the version, not in a sidecar file. Keys are server-made ids only; the
    key-to-path function refuses anything outside the folder. Folders `0o700`, files `0o600`.
  - Check before phase 3b ships: whether the current `HttpServerResponse.file` (effect/http) takes the zero-copy path
    and handles `Range`; if not, the artifact route returns the `Response` directly. Windows: `rename` over an existing
    file and open-handle behaviour get tests on all three systems.
- Thumbnails are a derived disk cache (`<dataDir>/thumbs`, key = version + chat), safe to delete.

### Managed service (not part of this spec; kept as a note)

Decided against as the default (2026-12-06): on one machine it adds a process, a port, credentials and tens of MB for
no gain over the disk backend (a single-node store is one disk too); the engines are young and miss some platforms.
It would only pay off for a team server that wants S3 features without running its own: then it is an admin-run
service reached as an external S3. The design below is what a bundled option would need, if ever wanted.

- Run by the Zorel server as a supervised child: started before the server accepts artifact traffic, health-checked,
  restarted with backoff, stopped gracefully on exit; logs go to the data folder with the secrets scrubbed.
- Bound to `127.0.0.1` on a free port; admin console off; no listener on any other interface (no firewall prompt, no
  exposure). Root credentials are generated once, kept in `Secrets`, and passed by file or environment, never by a
  command-line argument and never left at the product's built-in defaults.
- Data under `<dataDir>/s3/`. Pinned version; the binary comes from the official release with its checksum verified
  (and the SBOM / provenance kept when the release publishes them). Bundled in the installer or fetched on first use:
  decided in the spike (size and offline behaviour).
- **Fallback**: where no build exists for the platform (or the sidecar fails its self-test at startup), the server
  falls back to `DiskBlobStore` and says so in Settings; the same data can later be moved with the migration below.
- **Backup**: a workspace export contains the SQLite snapshot plus the objects, streamed through the S3 API (a
  consistent point: writes to artifacts pause while the export copies). The store's own data folder is never copied
  raw while the service runs. S3 does not make the server stateless: the SQLite database still needs its own backup.

### External S3 (optional backend)

- An admin configures endpoint, bucket and credentials in Settings (only an admin; credentials in `Secrets`, never in
  the database in clear text, never in logs, never in a workspace export). "Test", then "Activate"; states tested /
  failed / active. Errors to the client never carry the endpoint or credentials.
- Switching backends (managed, external, disk) is a background migration with states (running / failed / done): copy,
  verify `sha256`, then flip the version's `storage`; the source is deleted only after the flip. A failure leaves the
  old backend as the source. Timeouts and bounded retries on every call.

### Engine (only if a bundled service is ever wanted)

Candidates, checked 2026-12-06 from their release pages (not run by us):

| | RustFS | SeaweedFS |
|---|---|---|
| License | Apache-2.0 | Apache-2.0 |
| Release | 1.0.7 (2026-11-26); 1.0 GA in 2026-09 | long-running, current releases |
| Builds | linux x86_64 and aarch64 (gnu, musl), macOS aarch64, windows x86_64 | linux, macOS (amd64 and arm64), windows, freebsd |
| Gaps | no macOS Intel, no Windows ARM build | a larger, multi-component system run as one process |

Not candidates: MinIO (community edition archived, AGPL), Garage (AGPL).
Spike, on macOS, Windows and Linux: cold start time, idle memory, put/get of many small objects and of 100 MB,
Range reads, multipart, `kill -9` then restart (recovery), behaviour with a disk that fills, and whether Bun's S3
client works against it without options. The spike decides the engine; the `BlobStore` contract does not change.
The managed default is only as good as its platform coverage: a platform without a build uses the disk fallback.

## Serving bytes and links

The server serves every byte (disk or S3 behind it); nothing depends on the store being reachable by clients.

- **Authenticated reads** (the app): a route per artifact version, access check first, `Range` supported, `ETag` from
  `sha256`. Today the web fetches with the session header and makes a blob URL; the viewers keep working that way.
- **Member URLs** (thumbnails, `<img>`, pdf, media, iframes, without holding a whole file in memory): the server issues
  a short-lived signed URL (HMAC with a server key; artifact id + version + expiry; minutes), only after the access
  check. The URL carries an id, never a path or key; the server resolves the key from the database.
- **Public link** (later phase, needs the server reachable from outside: a team server behind its public URL, or a
  desktop through the relay): a capability token (random, 128 bits or more), stored only as a hash, tied to one
  artifact and a version or "latest", `view` only, with optional expiry and password. Each request checks the
  database, so a link is revoked at once; use is counted and audited (create, revoke, open), never logging the token.
  Only the creator or an admin creates one, and an admin decides whether links may leave the workspace at all.
- **Response headers** for both: `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox`,
  `Referrer-Policy: no-referrer`, no session cookies on the public route, HTML and SVG only as download or in the
  isolated iframe, rate limit per link and per address. Not found and revoked look the same.
- Deployment: the team server is the Docker image with the `/data` volume (spec 014); `ZOREL_PUBLIC_URL` must be
  reachable from outside for public links. Backing up `/data` covers the database and `artifacts/` (and the S3
  settings, never the credentials).

## Access and sharing

Level per row: `none`, `view`, `edit`. Rows (a dialog "Compartilhar <title>"):

1. The creator (always `edit`, not removable). For a chat's artifact, the people who read that chat are a base row.
2. "Todos no workspace" (everyone in the workspace): `none`, `view` or `edit`; hidden when the artifact lives in a
   channel the whole workspace already reads.
3. "Todos os agentes": `none`, `view` or `edit` (the agents that can reach the artifact, see below).
4. Rows added one by one: a person or an agent, each `view` or `edit`. Roles: Zorel has two, admin and member.
   Admins always edit (row 1 rule); "member" is what "Todos no workspace" already means, so no role rows are added.
   Custom roles do not exist and are not part of this spec.

Rules:
- **Sharing only widens by default**: where it lives, readers keep access. A row set to `none` is the only way to
  narrow, and only on artifacts Zorel owns (a chat attachment never becomes unreachable to its own chat).
- **Admins and the creator always edit.** Only the creator or an admin changes sharing; someone who was shared with
  can see but not pass it on.
- **Agents never widen who sees an artifact.** An agent has a level only where it reaches the artifact (its chat or
  project, or the person behind its run). Naming an agent never opens an artifact to someone who couldn't see it.
  The base "agents: none" hides the artifact from other agents, including their tool lists and search.
- **One gate for writes** (`writable`): a new version, a live editing socket (045) and every agent tool pass through
  it. A person who only views gets 403 `artifact.view_only`; an agent gets the same code with words telling it to ask
  the creator for edit access instead of trying another way.
- A change of level reaches open sockets (the live room re-checks), and is recorded as an audit row with the ids, never
  the title.
- "Copiar link" copies an in-app link (`#/artifacts/<id>`); opening it without access shows the same not-found page.
- "Pedir para editar" (viewer): opens the artifact's chat with a message ready to send mentioning the creator. No new
  request type.
- The dialog saves with Salvar and discards with Cancelar (changes shown in place until then), as the existing
  settings dialogs do.

## Folders (owner request 2026-12-07, built the same day)

Artefatos files things in folders. Decisions (the owner changed the first draft, "folders carry no access", the same day):

- **Tree.** Nested folders, depth 1 to 8, one parent per folder and one folder per artifact (`artifacts.folder_id`; null is the root).
  Names are 1 to 80 characters, trimmed, unique among siblings ignoring case; the server validates (`folder.name_taken`,
  `folder.depth_exceeded`, `folder.cycle`). An inline table follows its document and has no folder of its own.
- **Access (folders have their own).** A folder has the same sharing model as an artifact: a level for the workspace, one for
  agents and a row per person or agent (levels none/view/comment/edit; tables `artifact_folders`, `artifact_folder_shares`).
  **Default: only its creator** ("Apenas eu"); admins keep the admin rule on folders (they see and manage every folder). The
  creator or an admin renames, moves, shares and deletes it.
- **Inheritance.** What is inside a folder inherits the folder's access **in addition to** its own rows: effective level = the
  highest of the artifact's own level, the folder's and every ancestor's (`levels.ts`, the one place; `ArtifactService` stays the
  single gate). The creator of a folder inherits into what is filed in it; the admin rule of folders is not inherited into
  artifacts. An agent gets a folder's level only where it already reaches the artifact (its chat, project, or it made it), like
  an artifact's rows. The artifact's share dialog lists the inherited rows read-only ("herdado de <pasta>").
- **Seeing a folder.** A person sees a folder they reach, and every folder holding something they can read, with its ancestors.
  One seen only through something inside it is **restricted** (`access: "none"`): its name shows with a lock in the breadcrumb and
  the grid, it lists only what they may read, and they cannot share it or file anything in it. Filing in (create, upload, move,
  new subfolder) needs **edit** on the folder.
- **Widening.** Moving an artifact (or a folder, which re-resolves its subtree) under a folder shared with people or agents who
  cannot read it today **widens** access. The engine answers `folder.widens` with who gains; the screen lists them and asks; a
  person repeats the call with `confirm`; it is audited (`artifact.folder_widened`). An agent never widens (no way to confirm).
  Creating inside a folder is not a move: the new item is meant for that folder's people. Deleting a folder widens nothing (its
  children already inherited the parent's access through it).
- **Delete.** A folder's direct artifacts and subfolders move to its parent (a subfolder whose name is taken there becomes
  "Name (2)"); nothing is trashed or lost; the screen confirms. Audited (`artifact.folder_deleted`), as are sharing changes
  (`artifact.folder_share_changed`).
- **Screen.** (Owner 2026-12-07, revised) A folder is a TYPE ("Pasta") in the same listing as artifacts: one grid or list, folders and files mixed and ordered together by the active sort (date groups hold both); a "Pasta" chip (with its count) sits in the type row and "Todos" includes folders. A folder card is the artifact card (one shared `CardFrame`: same size, radius, border, stage height, title and foot rows): a quiet neutral plate with one centred folder glyph (a lock when restricted); meta = folder icon, "Pasta", modified time, creator avatar, a people glyph when shared. The list row is the artifact row (one shared `RowFrame`: same height and columns), its leading slot only the plain kind icon (folder icon for folders), no thumbnail tile; the count ("N itens") sits in the place column. No folder previews or mosaics (decided against). Folders list by the current place while browsing; `artifacts?folder=<id>` with a breadcrumb "Artefatos / A / B"; new artifacts and uploads
  go into the current folder; "Pasta" in the Novo menu and the empty-area menu; the new-folder dialog has "Quem pode abrir"
  ("Apenas eu" or "Pessoas específicas…", which opens the share rows); folder menu Abrir, Renomear, Mover para…, Compartilhar,
  Excluir; "Mover para…" on artifacts too (a radio tree; rows the person cannot file in are disabled) and dragging a card or row
  onto a folder. A search or a type/owner filter spans every folder and returns folders by name; the trash and the document-tables filter hide folders. The folder list response carries `count` (direct children the caller can read, one query path, none for a restricted folder) and `shared`.
- **List.** `GET /api/artifacts?folder=<id|root>`; absent lists every folder (so the phone and agent tools keep working; the
  screen always sends one while browsing). Folder routes: `/api/artifact-folders` (list, create, name, parent, share, delete);
  `PUT /api/artifacts/:id/folder`. Left out: an agent tool for folders, dragging folders, dragging onto breadcrumb crumbs.

## Screen "Artefatos"

- Header: title, subtitle "Tudo o que você e os agentes criaram ou enviaram.", buttons Lixeira, **Novo** (menu),
  **Enviar arquivo** (primary).
- **Novo** menu: Documento, Planilha, and the other kinds as they ship (Quadro later). Creating opens the
  artifact in the side panel / full view with the title in edit.
- Search field (shortcut `/`), Filtro (kind, owner person or agent, chat or project, date), view switch Grade / Lista
  with sort by date (default) or name.
- Grouped by date (Hoje, Esta semana, Este mês, Mais antigos) with counts. Card: preview thumbnail, kind badge,
  title, owner (person or agent face) + chat or project, relative time. Hover uses the standard hover token.
- Virtualised with `@legendapp/list`; thumbnails load when a card nears the viewport (a bounded queue, 2 at a time).
- Trash: per artifact, restore, and permanent delete after retention (7 days, as chat file trash). Empty states use
  `EmptyState`; filtered-empty offers "Limpar filtros".
- Opening an artifact uses the 043 viewer registry; editable kinds open an editor (045). Side panel first, with the
  existing "open full" expand, as task sessions do.
- Entry points: the activity bar, the palette, and a link from a chat's Files panel ("Ver em Artefatos").

## Agent tools (gateway, `turn-tools/artifacts.ts`)

`zorel_artifact_list`, `zorel_artifact_read` (by range / section, with a cap), `zorel_artifact_create` (kind, title,
content), `zorel_artifact_update` (a version of content the agent owns or may edit), `zorel_artifact_share` (the
agent shares what it can, only through the same dialog rules; any widening goes through an approval card). Every tool:
access check first, classified read / approve like the rest, summarised in the trace. Reads return a version id; an
update must send the version it read and gets the current text back on conflict. Content from outside (an email, a
page) saved by an agent keeps an `untrusted` flag and is shown to models inside the existing outside-data envelope.

## Security

- SVG never inline; HTML only in a sandboxed `srcdoc` iframe without `allow-same-origin` and with a CSP meta, after the
  desktop CSP is set (043 F2). Zip checks before xlsx/docx. Pixel and concurrency caps on thumbnails.
- All paths by real path (043 phase 0 fixes). Cache keys per workspace and chat.
- The share dialog and the S3 settings are admin / creator only and recorded in the audit log.
- Never a stack trace to the client; errors are typed (`artifact.view_only`, `artifact.sharing_forbidden`,
  `artifact.access_invalid`, `artifact.not_found`, `artifact.too_large`).

## Tests

- contracts: kind table, access types, errors. server: access matrix (creator, admin, member, viewer, agent in/out of
  chat, agent base none), not-found equals not-allowed, sharing never widens through an agent, version `sha256`,
  BlobStore contract tests run on disk and on an S3-compatible fake, migration with a failure midway, trash retention,
  index created lazily from attachments and chat files, symlink escape. web: screen states (loading, empty, filtered,
  failed), share dialog (rows, levels, save/cancel), Novo menu, virtualised grid, keyboard.
- An integration test against a local S3-compatible server is wanted; confirm one can run in CI before relying on it.

## Plan (ordered; each phase sized for one agent)

1. **Index + access**: contracts, tables, access check and errors, lazy index from attachments and chat files, list/get
   routes. Gate: access matrix tests.
2. **Screen (read)**: Artefatos screen with grid/list, groups, search, filter, open in viewers (needs 043 phase 1),
   trash and restore. Gate: web tests, screenshots in the QA app.
3. **Create and upload**: Novo (document, sheet as 043 allows) and Enviar arquivo, `DiskBlobStore`, versions with
   `sha256`, thumbnails (Bun.Image; PDF cover after 043 phase 4).
4. **Sharing**: dialog, levels, audit, "Pedir para editar", copy link.
5. **Agent tools** on the gateway, with approval for widening. **Member signed URLs** (earlier if the viewers need them).
5b. **Public link** by capability token (after 4 and when a reachable server exists).
3b. **Storage backend (before 3 ships bytes)**: `BlobStore` contract tests, `DiskBlobStore`, reconciler job.
6. **External S3**: `S3BlobStore` (tested against an S3-compatible server in CI),: settings, test/activate, migration between backends.
7. Spec 045 (live editing, presence, boards) after these.

## Decisions (recommended defaults, applied 2026-12-06 after research; the owner may flip any)

| # | Decision | Why / flip |
|---|---|---|
| D1 | Artifacts made by the person's "Novo" or by `zorel_artifact_create` live in the `BlobStore` (`<dataDir>/artifacts/`); "Salvar na pasta do projeto" copies one into the project folder on request. A file an agent writes into the project with its file tools stays a project file and is indexed by path. | Keeps git clean and works on a team server where the project folder sits on the host. Flip: write into the project by default. |
| D2 | Levels none / view / edit; people and agents; roles are admin and member. | Decided with the owner. |
| D3 | Bytes stream through the server; member signed URLs (HMAC, minutes) for previews and media; public link by revocable capability token later. Zorel has no presigned-URL feature today (the web fetches with the session and makes a blob URL); S3 presigned URLs stay out unless an external endpoint is reachable by clients. | Works the same on disk and S3. |
| D4 | Message attachments use the same `BlobStore`; chat-folder files and their trash stay on disk. | One switch, one migration. |
| D5 | **Slides are out for now** (owner, 2026-12-06): no `slide` kind, no tools, no viewer. If they come back, the recommended shape is Markdown with `---` page breaks plus a sidecar, with .pptx export only (PptxGenJS, MIT). | Revisit in a later spec. |
| D6 | The screen lists everything the person can see; "Novo" outside a chat starts private to its creator; inside a chat it follows that chat. | Owner confirmed. |
| D7 | **Board** (Quadro), a collaborative whiteboard, light and fast: an owned small canvas engine (Canvas 2D, retained scene, Yjs-native), built in its own spec after 045's collaboration core. An off-the-shelf open-source whiteboard editor (MIT) stays the fallback if the owned engine proves too costly. Not in 044. | An off-the-shelf editor is heavy, has its own hand-drawn look and state model, and fights our tokens; the owned model is also what agents can read and write cheaply. See Appendix A. |
| D8 | **Sheet editing** (045): one workbook per artifact (all tabs in one live document); rows and columns are ordered id arrays, cells a map keyed `rowId:colId`, formulas stored canonical with id references, values computed by our own engine on client and server. See plan.md section 9 (replaces the earlier `row:col` numeric keys). | Numeric keys break on concurrent row inserts and force formula rewrites. |
| D9 | Live editing: Tiptap Collaboration + CollaborationCaret over Yjs (all MIT, checked on GitHub) with our own WebSocket room on the Bun server; no hosted provider. | Local-first; agent presence is awareness state. |
| D10 | No continuous disk/S3 mirroring; migration is one-way per version and reversible. | A different feature with conflict handling. |
| D11 | Configuring S3 is admin only. | Owner decided. |
| D12 | Image thumbnails with `Bun.Image` (`maxPixels` set explicitly to 64 MP, not the ~268 MP default; widths 96/480/960; 2 concurrent decodes; WebP). | Documented option in Bun; caps memory. |
| D13 | S3 backend uploads use the Bun S3 writer (multipart, 5 MiB parts, retry 3, bounded queue); single objects up to 5 GiB. | Taken from Bun's own limits. |
| D14 | Sheet filters and the menu's sort are a per-person, per-tab VIEW (2026-12-07): rows are hidden or reordered on screen only, row numbers keep their original numbers, nothing is written to the shared doc, the server and agents never see it; kept in `localStorage` per artifact and tab; "Limpar" resets it. The destructive sort stays in the menus as "Ordenar os dados". | Owner decision: a filter must not change what teammates and agents see. |

## Open questions (none block phases 1 to 3)

- Team server: quota and retention for versions and trash.
- Whether an agent's artifact made in a private chat is visible in Artefatos to the chat's readers only (assumed yes).
- Board and sheet-editing choices above are confirmed in 045 after their spikes.

## Verified and not verified (2026-12-06)

Verified: licenses on GitHub (the fallback whiteboard editor, PptxGenJS, Marpit, Yjs, y-prosemirror, Tiptap: MIT; RustFS and SeaweedFS:
Apache-2.0); `Bun.Image` exists in the local Bun 1.4.4 (the Docker image pins the same version); Bun docs: `Bun.Image`
`maxPixels`, S3 writer multipart limits (5 MiB parts, 5 GiB single object), `file.slice().stream()` and sendfile.
Not verified: `Bun.Image` on the Linux and Windows builds; whether `HttpServerResponse.file` is zero-copy and honours
`Range`; `rename` semantics on Windows; Bun S3 presigned URLs and behaviour against RustFS or SeaweedFS; the fallback editor's
bundle weight and WebKitGTK behaviour; Yjs per-cell sheet performance; nothing in this spec is built.

## Appendix A. Board architecture (sketch for its own spec; nothing built, nothing measured)

Goal: a collaborative whiteboard (stickies, text, shapes, connectors, freehand, frames, images, pan/zoom, live cursors,
agent presence) that opens fast and stays smooth. Targets (goals to verify, not measurements): lazy chunk under
~100 KB gzip without images; smooth pan/zoom with thousands of elements; no React in the render loop.

**Layers**
```
packages/board-core   pure TS, no DOM: scene model, geometry, hit-testing, spatial index, commands (undo units),
                      connector routing, auto-layout, SVG export, outline for agents. Table-driven tests.
apps/web (lazy)       renderer + input: Canvas 2D, pointer/keyboard handling, DOM overlay only for text editing;
                      the toolbar and panels are @zorel/ui components (React) outside the render loop.
apps/server           the board is a Yjs room like documents (045): same sync, access gate and awareness; saved
                      versions are a JSON scene + an SVG preview in the BlobStore; thumbnails come from the SVG.
```

**Data model (Yjs)**: `elements: Y.Map<id, Y.Map>` with `type` (sticky, text, rect, ellipse, diamond, line/arrow,
freehand, frame, image), `x y w h rotation`, `style` (tokens, not free colours), short `text` (last-writer-wins
string; a shared text type only while editing), `z` as a fractional index string (concurrent inserts merge),
`frameId`, and connector ends bound to an element id plus a side. Images reference an image artifact id, never
bytes. Undo is per author (`Y.UndoManager` with a tracked origin), so an agent's moves are not undone by the person.

**Rendering efficiency**
- Retained scene with a spatial grid; each frame draws only elements in view (culling).
- A static layer cached as a bitmap and redrawn only for dirty regions; a thin interactive layer (selection,
  handles, cursors) on top. Level of detail: below a zoom threshold, text becomes bars and strokes simplify.
- Pointer events coalesced and applied once per animation frame; a drag is one transaction, with live updates to
  other clients throttled (about 15 to 30 Hz) and a final exact one.
- Images decode to `ImageBitmap` with downscaled variants (the thumbnail route); off-screen ones are not decoded.
- Later, if needed: `OffscreenCanvas` in a worker. Not first.

**Renderer decision (researched 2026-12-06)**: Canvas 2D first, behind a small `Renderer` interface so a GPU backend
(WebGL or WebGPU, own or PixiJS) can be added without touching the model or the input code.
- Why Canvas 2D: a whiteboard scene is hundreds to a few thousand elements; at that size culling plus a cached static
  layer is enough, it costs no dependency, and it behaves the same in WKWebView, WebView2 and WebKitGTK (GPU APIs
  are not guaranteed everywhere; unverified).
- Confirmed by the owner (2026-12-06): our own Canvas 2D engine with `rbush` (R-tree) as the spatial index for hit
  testing, culling and marquee selection. The off-the-shelf editor stays the fallback.
- Why not DOM/SVG: cost grows with nodes and mutations (a reference whiteboard SDK hides off-screen shapes with
  `display: none`); fine for hundreds, worse as counts and edits grow.
- GPU path (what the design-tool leaders do: a C++ tile engine on WebGL, now with a WebGPU backend) pays off at tens of
  thousands of elements or heavy effects, at the price of text rendering (atlas or SDF), antialiasing and a larger
  engine. Not the first target.
- Gate before any GPU work: a benchmark harness with synthetic boards (1k, 5k, 20k elements, text-heavy and
  image-heavy) run on all three WebViews, with budgets for frame time during pan/zoom and drag, memory, and time to
  first frame. Only a missed budget justifies the GPU backend.
- Practices adopted: spatial index + viewport culling; static layer cached as a bitmap and a thin interactive layer;
  dirty regions; batch by style and avoid runtime shadows and blur; cache text measurements and render text as bars
  at low zoom; cap device pixel ratio (about 2) and canvas size; one animation-frame update per burst of input;
  `ImageBitmap` with downscaled variants; no React in the loop; `OffscreenCanvas` in a worker only if measured.

**Agents** work on structure, not pixels, through gateway tools over the same commands (every write passes the
`writable` gate): `zorel_board_read` (a compact outline: ids, kinds, text, frame membership, connections, rough
positions, capped), `zorel_board_add` / `update` / `connect` / `arrange` (auto-layout of a set: grid, tree, flow) /
`delete`, with batch size limits. Presence: awareness carries `{ who, cursor, selection, working-on ids }`; an agent
shows as a named, coloured cursor and a highlight on the elements it is changing.

**Board format (proposed 2026-12-06)**
- Live state: the Yjs document (`elements` map, see above), kept in SQLite.
- Saved version (and export file): our own versioned JSON, `{ "format": "zorel-board", "version": 1, "background",
  "elements": [...] }`, a flat array in ascending z order (the same idea as other open canvas formats), written
  deterministically (stable key order) so `sha256` and diffs mean something. Each element: `id`, `type`, `x y w h`,
  `rotation`, `frameId`, `style` (tokens, not free colours), `text`, and type fields (arrow ends `{ shape: id, side }`
  or a point; image and file elements carry an artifact id, never bytes). No stored connector geometry.
- Preview: an SVG generated from the JSON by `board-core` (same function server and client), rasterised for thumbnails.
  Export: PNG and SVG. Read by agents as the compact outline, never the raw JSON.
- Migrations: pure functions `vN -> vN+1` with fixtures; an unknown newer version opens read-only with a notice.
- Interop (later, optional): import and export of JSON Canvas (MIT, nodes text/file/link/group and edges) covers a
  subset (no pen, shapes or notes), so it is an exchange option, not our format. importing other whiteboards' files is a later idea.

**Agent presence comes first (owner, 2026-12-06)**: the first slice of the board is presence, not the full editor.
- Awareness state per participant: `{ kind: person | agent, id, name, color, cursor?, selection[], working?: { ids[],
  action: adding | moving | editing | connecting, since } }`. Name and colour come from the agent already (`Agent.color`).
- An agent has no pointer: its cursor is synthetic. When a board tool runs, the server joins the room as that agent
  (one virtual awareness client per run), sets `working` first, then applies the change; the cursor glides to the
  element being changed and the element gets an outline in the agent's colour with a name chip ("Ada · editando").
  It is cleared when the run ends or after a short idle time.
- Reduced motion: no glide, the cursor jumps. Screen readers get a polite live-region line ("Ada está editando
  Notas").
- Batches from an agent are applied in small steps so people see elements appear, with a cap on how long this takes.
- First slice (builds on the 045 sync room and awareness): render notes, text and rectangles read-only plus pan/zoom,
  `zorel_board_add` / `update` / `read`, the virtual agent client, the cursor and highlight, person cursors. The full
  editor (selection, resize, pen, connectors UI) follows. Gate: a scripted agent run with two browsers open shows the
  same cursor and highlight in both; presence clears on disconnect; works with reduced motion.

**Images in the board (proposed 2026-12-06)**
- Enter by drop, paste (clipboard bytes) or "choose an image artifact". Dropped or pasted bytes go through the normal
  upload route and become an image artifact; the element stores `artifactId`, `version`, natural size (`nw nh`), an
  optional crop (fractions of the natural size) and alt text. Never bytes, never a remote URL (remote pictures stay
  off, as in chat). Raster only (PNG, JPEG, WebP, GIF as its first frame); SVG is refused.
- An image artifact created from a board has the board as its parent and inherits its access, so sharing the board
  shares its pictures (otherwise a viewer would see broken images). One that already existed keeps its own access;
  a viewer without access sees a "sem acesso" placeholder and never the bytes.
- Loading: the renderer asks for the variant that fits the on-screen size (96, 480, 960 px; original only when zoomed
  past that), through member signed URLs; decodes with `createImageBitmap` off the main thread into an LRU cache with
  a memory budget; off-screen images are not decoded and evicted first. A tiny low-quality preview stored with the
  artifact metadata paints first.
- Limits: the upload cap of the artifact route, `maxPixels` 64 MP, EXIF orientation applied. Thumbnails are
  re-encoded, so metadata (location) is not in them; the original keeps its own.
- Export: PNG renders images at the resolution needed; the JSON references artifact ids, so a board moved to another
  workspace needs "export package" (board JSON + its images in one archive), a later feature. Copy and paste between
  boards of one workspace copies the elements with their ids.
- Agents place an image by artifact id (one they may read), with a position; they never fetch URLs. Image generation
  and its "pending" placeholder element are not in the first version.

**What an agent sees and does (proposed 2026-12-06)**: storage stays JSON; the agent never works on the raw JSON.
- `zorel_board_read` returns a compact text outline, by frame, with short stable aliases (`n1`, `n2`, ...) instead of
  uuids, relative positions instead of raw coordinates, and arrows as `n1 -> n2 "label"`:
  ```
  board "Roadmap" v12 · 38 elements · frames 3
  [f1 "Ideias" 4 items]  n1 note(yellow) "Login social"  n2 note(blue) "Exportar PDF" ...
  [f2 "Fazendo" 2 items] n5 note(green) "Quadro ao vivo"
  arrows: n1 -> n5 "depende"
  free: i1 image "mockup" (right of f2)
  ```
  Filters: by frame, by text match, by region, by kind; a hard cap with "N more, ask for frame X".
- Writes are semantic operations, not coordinates: `add(kind, text, near | inside | below: alias)`, `update(alias,
  fields)`, `connect(a, b, label?, route?)`, `move(aliases, to: frame | beside alias)`, `arrange(aliases, layout:
  grid | tree | flow | columns)`, `delete(aliases)`. The engine places and avoids overlaps; the agent may give
  coordinates only when it really needs to. A batch has a size cap and returns the new version plus what it created.
- Optimistic: a write names the version it read; a conflict returns the current outline of the touched area.
- To check its own work an agent can ask for a rendered preview image of a frame or the whole board (vision), with a
  size and call cap; the outline remains the default because it costs far fewer tokens.
- Rough sizing (estimates, not measured): raw JSON is on the order of 60 to 100 tokens per element, an outline line
  about 10 to 20, so a 500-element board is tens of thousands of tokens raw against roughly ten thousand as outline.

**Screens and menus (prototype 2026-12-06, Doop page "Artefatos")**
- Screens: list, doc, sheet, board, doc with the chat panel open (the agent edits live; its reply lists the changes and
  offers "undo all"), doc with the version history drawer.
- Version history: right drawer, banner over the doc while an old version is shown, inline diff, actions restore, make a
  copy, name a version. Agent edits are versions attributed to the agent.
- Context menus exist for: list item, empty list area, trash item, "New" button, doc selection, doc block, doc image,
  doc link, doc table cell, sheet cell, sheet column header, sheet row header, sheet tab, board element, board
  background, agent chat reply, agent avatar in the header, access level of a person or agent, header "..." menu.
  Destructive rows are last and red; no icons in rows.

**Scope for a first version**: select, move, resize, multi-select, sticky, text, three shapes, arrow connectors
bound to elements, freehand, frames, image drop, pan/zoom, undo/redo, cursors and agent presence, export to PNG.
Left out at first: rotation of groups, comments, voting, templates, stamps, snapping beyond basic guides.

**Risks**: an owned engine is a large body of work (earlier research put the reference's canvas at thousands of
lines); text editing and connector routing are the usual time sinks; touch and trackpad gestures differ across
WebViews. If the first spike is not clearly lighter than the off-the-shelf editor's measured weight, fall back to it.

**Manual elbow routes (owner request 2026-12-07, built)**: a selected elbow connector shows a soft accent halo along its path, a white
round handle with an accent ring at each end, and an accent pill (light ring, long side along the segment) on the middle of every
segment at least 28 screen px long (hit area 24 px across, cursors `ew-resize` / `ns-resize`). Dragging a pill moves that segment
across its direction; neighbours stretch and stay orthogonal; a segment touching an end keeps the anchor and gets a jog (a new bend,
at most 20 world units from the anchor), so a glued end still leaves along its side.
- Stored: optional `via` on the arrow, a flat `[x0, y0, ...]` of the interior corners of the path (world units, rounded to 0.01, 1 to 16
  corners, even length). Absent = automatic route (which keeps avoiding the glued boxes). Same bytes in `zorel-board` JSON and as one
  Yjs key `via` (replaced whole). Version stays 1: an optional field, so every v1 file opens and re-saves unchanged; if a later version
  needs a different shape, the step goes in `MIGRATIONS` (json.ts). Read drops invalid values.
- Rendering: `routeArrow` follows `via` for `route: "elbow"` only (`RouteResult.manual`); a pair of corners that is no longer aligned
  (a shape moved) gets one corner so the path stays orthogonal. Rounded corners as before.
- Cleared by: dragging an end handle (re-attach), double click on a pill, the menu row "Redefinir rota" (trait `routed`), and an agent
  `bend` op. One drag = one undo step; Esc cancels; people see a drag live through the draft write like any other.
- Pure core in `packages/board-core/src/segments.ts`: `segmentHandles`, `moveSegment`, `tidy` (drops zero-length and collinear
  points), `viaOf`, `viaPoints`, `throughVia`.
- Labels already existed (`text` + `labelAt`, double click edits): with no `labelAt` an elbow's label now sits on the middle of its
  longest segment; a stored `labelAt` still wins. There is no UI to drag a label along the line.
- Left out: the manual route does not follow a moved shape (the stored corners stay, only the ends move); the Z middle segment is no
  longer stored as `bend` by the pill (`bend` still drives the automatic Z and curved knobs); no obstacle avoidance for a manual route;
  not exposed to agent ops; a visual browser check was not run.
