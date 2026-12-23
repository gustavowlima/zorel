# 044 Artifacts: architecture review and build plan

Status: W0-W11 built; W12 integration review run 2026-12-07 (gates green, see .agent/memory/artifacts.md). Drafted 2026-12-06. Covers spec 044 (artifacts), the live editing core planned as spec 045, documents, sheets
and the board (spec 044 Appendix A). Written so that **one agent owns one workstream** and
several agents work at once without editing the same files.

Read first: `spec.md` (this folder), `specs/043-renderer-registry/spec.md`, `specs/038-module-architecture/spec.md`,
`.agent/memory/artifacts.md`, `.agent/memory/desktop-tauri.md`. Prototype: Doop canvas `QCZDK_vZug`, page
"Artefatos" (list, doc, sheet, board, doc + chat panel, doc + version history, 19 context-menu frames).

## 1. Review: what the code has today (surveyed 2026-12-06)

| Area | Today | Consequence for the plan |
|---|---|---|
| Artifacts, `ArtifactStore`, `BlobStore` | Not in code; specs only. Closest: `attachments` table (`schema.ts:430`), upload `POST /api/chats/:id/attachments`, `GET /api/attachments/:id` (`file-routes.ts`), `fs-ops.ts` guards, `storage.ts` cleanup, `transfer.ts` export | Core server work starts from zero, but it reuses the attachment route's headers and the storage/cleanup patterns |
| Module architecture (038) | Draft, not built: no `ZorelModule`, no `modules/` folder | Artifacts do **not** wait for 038. They are core by 038's own test (they enforce access). Build an `ArtifactService` with a port-shaped interface so 038 can wrap it later |
| Renderer registry (043) | Phase 0 done; phase 1+ not built (no `content-kind.ts`, no viewer registry) | 043 phases 1 and 2 are a prerequisite workstream (W3), not an afterthought |
| Contracts | Effect Schema, flat files in `packages/contracts/src` (`api.ts`, `entities.ts` 797 lines, `events.ts`) | New contracts go in new files (`artifacts.ts`, `content-kind.ts`, `doc.ts`, `sheet.ts`, `board.ts`, `live.ts`), never into `entities.ts` |
| DB | Drizzle, all tables in one `schema.ts` (707 lines); repo per domain in `repo/*.ts` | New tables go in `src/schema/artifacts.ts` (and `schema/live.ts`), re-exported; `drizzle.config.ts` points at the folder. Avoids a 1k+ file and merge conflicts |
| Versions | `page_versions`, `routine_versions` (with `baseVersion` conflict check), `agent_versions`, `memory_versions`, restore routes | Same shape for `artifact_versions`; the history drawer becomes one shared component used by all of them later |
| Realtime | effect/rpc over one WebSocket (`/rpc`, `ZorelRpc` in `events.ts`); raw sockets for `/api/browser` and `/api/terminals`; Tauri bridges raw sockets with `engine_socket_open/send/close`; `changes` PubSub with a fixed list name set | Live editing uses a **raw binary socket** `/api/live/:artifactId` (same path as terminals and browser, already bridged in Tauri). `ListChanged` gains `"artifacts"` |
| Agent tools | `TurnToolModule {defs, handle}` per family in `turn-tools/*.ts`, listed in `MODULES` (`turn-tools/open.ts:39`); approvals via `rt.askApproval`; stale write check `staleWrite` | One tool module per feature: `artifacts.ts`, `docs.ts`, `sheets.ts`, `boards.ts`. Version-checked writes reuse the `staleWrite` idea |
| Rich text | Tiptap 3.35 only in `apps/web/src/screens/memory` (`page-editor.tsx`, `extensions.ts`, `markdown.ts` 506 lines, `prose.ts`, `editor.ts`); canonical Markdown | Extract to a pure package (`packages/doc-core`) so the memory editor, artifact docs **and the server** (agent edits, outlines, diffs) share one schema and one Markdown codec |
| Collaboration libs | None (no Yjs, y-prosemirror, rbush, grid or sheet lib) | New dependencies, each justified in its workstream: `yjs`, `y-protocols`, `@tiptap/extension-collaboration`, `@tiptap/extension-collaboration-caret`, `rbush`, SheetJS CE (043) |
| UI kit (`@zorel/ui`, React Aria) | Has Menu (dropdown), Popover, Dialog, Tooltip, Tabs, EmptyState, Page, SearchField, Segmented, AgentFace, Skeleton | Missing pieces exist **only as screen-local copies**: right-click `ContextMenu` in `screens/chat/panels/overlays.tsx`; three drawers (`crew-drawer.tsx`, `routine-sheet.tsx`, `account-sheet.tsx`); `Splitter` in chat panels; no person avatar, no presence, no toolbar |
| Side panel + chat | `Panels` + `Splitter` (resizable, keyboard); `ChatScreen({ chatId, embedded })` already embeds; `MessageBox` standalone | The doc chat panel embeds `ChatScreen` instead of building a new chat |
| Routing / state | react-router lazy screens in `routes.tsx`; `useResource` + `changes`; context per screen; strings in `@zorel/i18n` (`en.ts`, `pt-BR.ts`) or a screen's `messages.ts` | New screen `screens/artifacts`; editors are lazy chunks. Strings in feature-local `messages.ts` to keep `en.ts`/`pt-BR.ts` from becoming a merge hotspot |
| Board base | `@xyflow/react` behind `FlowCanvas` (routines) | Not the board engine (owner: own Canvas 2D + rbush). FlowCanvas stays for routines |
| File sizes | No file over 600 lines in `apps/web/src` or `packages/ui/src` | Keep it so: every new file stays under ~400 lines; split by responsibility |

### Problems found in the specs (fix as part of W0)

1. **044 phase order is wrong**: phase 3b (BlobStore) must come before phase 3 (create/upload). Fixed in the waves below.
2. **"Write" was out of scope in 043 and 044**, but the prototype edits docs, sheets and boards live. Live editing is
   its own core (W5), and each kind plugs into it through one adapter (section 3). 044 stays the index, storage,
   access and screen; 045 is the live core.
3. **Formulas**: the sheet prototype shows `=SOMA(C2:C6)`, but 043 says "no formula engine" and rules out the known
   engines. Researched in section 9 (Q1).
4. **The artifact chat** (doc + Conversa) has no data model: which chat answers when "Conversa" opens? Proposed in
   section 3.6 (decided: the person chooses, Q3).
5. **Agent edits and undo**: "Desfazer tudo" needs every agent run to leave a version tagged with `run_id`
   (`artifact_versions.run_id` already exists in the spec model; the live core must cut a version at run start and end).

## 2. Target architecture

```
packages/contracts   artifacts.ts  content-kind.ts  doc.ts  sheet.ts  board.ts  live.ts    (Effect Schema, pure)
packages/doc-core    ProseMirror schema, Markdown codec, outline, ops, text diff            (pure TS, web + server)
packages/sheet-core  workbook model, refs, ops, formula engine, outline, diff                (pure TS, web + server)
packages/board-core  scene model, geometry, rbush index, commands, outline, SVG export      (pure TS, web + server)
packages/ui          shared visual components (section 4), no feature logic
packages/client      api/artifacts.ts (+ live socket opener on the Transport)

apps/server/src
  schema/artifacts.ts, schema/live.ts          tables
  artifacts/                                   index, access, versions, routes, lazy index, thumbs, reconciler
  artifacts/blob-store/                        contract, disk, s3, contract tests
  artifacts/kinds/                             KIND_ADAPTERS table + doc.ts, sheet.ts, board.ts, file.ts
  live/                                        rooms, persistence, socket route, awareness, agent presence
  turn-tools/artifacts.ts docs.ts sheets.ts boards.ts

apps/web/src
  screens/artifacts/                           list, filters, trash, share dialog, Novo/upload
  artifacts/shell/                             artifact frame: header, presence, side panels, banner, open/expand
  artifacts/editors/registry.ts                EDITORS table: kind -> lazy editor module
  artifacts/editors/doc/ sheet/ board/         one lazy chunk each
  components/viewers/                          043 read-only viewers (shared with the chat Files panel)
```

Dependency rule (enforced by import paths, checked in review and later by a lint): `*-core` packages import only
`contracts` and their own libs (never React, never the server); `ui` imports nothing from features; an editor imports
its `*-core`, `ui`, `yjs` and the shell's props, **never another editor**; screens import editors only through the
registry; server kinds import their `*-core`, never the web.

## 2b. Design rules (owner: modular, componentised, SOLID)

| Principle | How it applies here |
|---|---|
| Single responsibility | One reason to change per file: the service checks access and orchestrates, a store keeps bytes, an adapter knows one kind, an editor edits one kind, the shell frames, a `@zorel/ui` component only draws. Files stay under ~400 lines; one component per file |
| Open/closed | A new kind (or a new menu, a new tool family) is added by a new file plus one entry in a lookup table (`KIND_ADAPTERS`, `EDITORS`, an editor's `menus`, `MODULES`); the service, the shell and the screen are not edited |
| Liskov | Every implementation of a contract passes the same contract test suite: `blob-store.contract.ts` (disk and S3), `kind-adapter.contract.ts` (doc, sheet, board), `editor-module.contract.ts` (mounts read-only and editable, exposes menus and Diff). A failing implementation is not registered |
| Interface segregation | Small interfaces: `BlobStore` (bytes only), `ArtifactService` split into `ArtifactReader` and `ArtifactWriter`, `EditorProps` with four fields, ui components with data + callbacks only, one tool module per feature |
| Dependency inversion | High-level code depends on interfaces from `packages/contracts` (or a `Context.Tag` in the server), never on an implementation: the server wires `DiskBlobStore` or `S3BlobStore` through an Effect `Layer`; editors get the room and the artifact through props; `*-core` packages are pure and know nothing of React, the server or storage |

Component rules (web):
- `@zorel/ui` components are presentational: props in, callbacks out, no fetching, no engine, no feature words.
- Feature containers (screen, shell, editor) own data and behaviour through small hooks (`use-artifacts`,
  `use-artifact`, `use-live-room`, `use-versions`, `use-selection-context`); a hook does one thing and is tested alone.
- Context menus, toolbars and filters are **data** (`MenuEntry[]`, tool specs) built by pure functions, rendered by the
  shared components; no chains of conditions on a tag (lookup tables).
- Composition over flags: a variant is a prop of an enum or a slot, never a growing list of booleans.

## 3. The seams (the contracts every workstream codes against)

W0 writes these types and empty registrations first; after that, each workstream fills its own entries only.

### 3.1 Kind adapter (server), one table, no chains

```ts
// apps/server/src/artifacts/kinds/index.ts
interface KindAdapter<K extends EditableKind> {
  kind: K
  empty(): Uint8Array                                   // Yjs update for a new artifact
  toSnapshot(doc: Y.Doc): { bytes: Uint8Array; contentType: string }            // a saved version
  outline(doc: Y.Doc, query: OutlineQuery): string      // what agents read (compact, capped)
  apply(doc: Y.Doc, ops: ReadonlyArray<KindOp<K>>, who: Author): Effect<Applied, OpError>   // agent writes
  preview?(doc: Y.Doc): Effect<Preview, KindError>      // only the board (SVG); docs and sheets use the excerpt
}
const KIND_ADAPTERS: Readonly<Record<EditableKind, KindAdapter<any>>> = { document: doc, sheet, board }
```

Files that are not editable (image, pdf, file, uploaded xlsx) have no adapter: they are bytes in the `BlobStore` and
open in the 043 viewers.

### 3.2 Editor module (web), one table

```ts
// apps/web/src/artifacts/editors/registry.ts
interface EditorModule {
  Editor: ComponentType<EditorProps>                    // fills the shell body
  menus: Readonly<Record<string, (ctx: MenuCtx) => MenuEntry[]>>   // context menus by target, data only
  Diff: ComponentType<{ from: Snapshot; to: Snapshot }> // what the version drawer shows
}
interface EditorProps {
  artifact: ArtifactMeta
  room: LiveRoom | null          // null = read-only (viewer, old version, no edit access)
  readOnly: boolean
  onSelection(ctx: SelectionContext | null): void      // what "Pedir ao agente" and the chat panel send to the turn
}
const EDITORS: Readonly<Record<EditableKind, () => Promise<{ default: EditorModule }>>> = {
  document: () => import("./doc"), sheet: () => import("./sheet"), board: () => import("./board")
}
```

The shell owns everything around the editor (header, presence, share, version drawer, chat panel, banner, menus
rendering). An editor never draws a header or a side panel.

### 3.3 Live room (shared by every editable kind)

- Socket `GET /api/live/:artifactId` (binary, `y-protocols` sync + awareness), opened through the `Transport`
  (browser: WebSocket with the session; desktop: `engine_socket_open`). One room per artifact in memory, loaded from
  SQLite (`live_updates`, compacted into a `live_state` row), unloaded when empty.
- Every socket passes `writable` (read-only sockets get sync without write); a change of access re-checks open sockets
  and drops write.
- Saved versions: the room cuts a snapshot through `KindAdapter.toSnapshot` into the `BlobStore` on idle (debounced),
  on close, and **at the start and end of every agent run** (`run_id`), so "Desfazer tudo" restores the start version.
- Awareness shape (in `packages/contracts/src/live.ts`; messages are plain `y-protocols`, no wrapper package): `{ kind: person|agent, id, name, hue, cursor?, selection?, working?: { target,
  action, since } }`. Agents have virtual clients created by the server when a tool runs (044 Appendix A).

### 3.4 Agent tools (one module per feature, all through `writable`)

| Module | Tools | Shape |
|---|---|---|
| `turn-tools/artifacts.ts` | `zorel_artifact_list`, `_read` (snapshot/outline, capped), `_create`, `_share` (widening asks approval) | generic, uses `KIND_ADAPTERS` for read |
| `turn-tools/docs.ts` | `zorel_doc_read` (outline by heading, section text), `zorel_doc_edit` (ops: `replace_section`, `insert_after`, `replace_text`, `append`) | ops through `doc-core` on the live room |
| `turn-tools/sheets.ts` | `zorel_sheet_read` (range, headers outline), `zorel_sheet_write` (cells/range, insert/delete rows and columns, sort) | ops through `sheet-core` |
| `turn-tools/boards.ts` | `zorel_board_read`, `_add`, `_update`, `_connect`, `_arrange`, `_delete` | 044 Appendix A |

Every write names the version it read; on conflict it gets the current outline of the touched area. Every write shows
the agent's presence first, then applies in small steps.

### 3.5 Version history (one model, one drawer)

- Server: `artifact_versions` (spec model) + `GET /api/artifacts/:id/versions`, `.../versions/:n`, `POST .../restore`,
  `POST .../name` (a named version), `POST .../copy`.
- UI: `VersionHistoryDrawer` in `@zorel/ui` takes plain data (rows: author kind, name, hue/initials, label, time,
  current, named, selected) and callbacks; the diff body comes from `EditorModule.Diff`. Later the same drawer replaces
  the per-screen history of pages, routines and agents (follow-up, not in these workstreams).

### 3.6 Artifact chat (decided, Q3)

- The person chooses the chat (Q3). The panel header is a picker: the artifact's own chat (default when it was made
  in a chat), "Nova conversa sobre este artefato" (creates a chat linked to the artifact, `artifact_chats` row), or any
  chat the person can read; and the agents taking part. The artifact remembers the last chat used per person.
- The panel is `ChatScreen({ chatId, embedded: true })`. The shell adds a context chip ("Plano de lançamento",
  "Seleção") to the composer `bar`; on send, the turn gets `artifactId`, version and `SelectionContext` as structured
  context (not pasted text), and the agent's tools are pre-scoped to that artifact.
- The reply's change card ("2 mudanças · Desfazer tudo") is built from the run's start/end versions (3.3).

## 4. Reusable components (`@zorel/ui`), built once, used by every editor

Each one: own file (kebab-case), tokens only, React Aria where interaction exists, no feature words inside, a vitest
test, and the matching Doop component (names in brackets) as the visual reference.

| Component | Purpose | Replaces / source |
|---|---|---|
| `ContextMenu`, `MenuItem`, `MenuSeparator`, `MenuSection` | right-click menu at the pointer and the same rows inside `Menu`; entries as data (`MenuEntry[]`); danger rows last | moves `screens/chat/panels/overlays.tsx` into ui; chat keeps working [ContextMenu, MenuItem, MenuSep, MenuLabel] |
| `Drawer` | right-side panel, resizable, with header and close; used for Conversa and Histórico | unifies `crew-drawer`, `routine-sheet`, `account-sheet` (migration of those three is a follow-up) |
| `Splitter` | keyboard-accessible resize handle | moves from `screens/chat/panels/splitter.tsx` |
| `PersonAvatar`, `AvatarStack` | person circle; stack of agents (`AgentFace`) and people for headers | new [PersonAvatar] |
| `PresenceFlag` | name flag in the participant's hue, shapes `caret`, `cell`, `pointer` | new [CaretFlag] |
| `Toolbar`, `ToolButton`, `ToolSeparator` (dropdowns use the existing `Menu` / `Select`) | editor toolbars (doc, sheet, board), roving focus, `aria-pressed` | new [ToolButton] |
| `VersionHistoryDrawer`, `VersionRow` | history list grouped by day, current/named/selected, footer actions | new (3.5) |
| `Banner` | in-panel notice line with an action ("Você está vendo a versão de…") | new (not a toast; spec 043 F8 notes no toast exists) |
| `ArtifactCard`, `ArtifactRow` | grid card and list row (thumb slot, title, kind, owner, time, access/presence pill) | new [ArtifactCard] |
| `FilterChip` | type chips with counts | new [FilterChip] |
| `EmptyState` scene `artifacts` | empty list, empty trash, no results | adds a scene to `empty-scenes.tsx` |

Not new components (ponytail): the access-level picker is the existing `Select`; diff marks are two CSS classes
(`.diff-ins`, `.diff-del`) in `components.css`; toolbar dropdowns are `Menu`/`Select`.

Feature-specific pieces (stay in the feature, not in ui): share dialog (artifact rules), artifact shell header,
doc toolbar contents, sheet grid, board canvas, change-summary card.

## 5. Workstreams (one agent each)

Every brief must say: kebab-case files; comments in English; UI strings pt-BR/en in the feature's `messages.ts` (or
`@zorel/i18n` for shared ones); tokens only; no AI icons; no focus rings; `bun check -p <tsconfig>` (never tsc);
macOS/Windows/Linux; never name reference products; update `.agent/memory/artifacts.md` + changelog when done.

**Ownership rule**: a workstream edits only its own folders. Shared registration points (`routes.tsx`, `MODULES` in
`turn-tools/open.ts`, `KIND_ADAPTERS`, `EDITORS`, `packages/ui/src/index.ts`, `drizzle.config.ts`,
`packages/contracts/package.json` exports) are created by W0 with every entry already present (pointing at stubs), so
later agents change their stub files, not the shared lines.

### W0 Foundations (first, alone; small)
- Contracts: `artifacts.ts` (kinds, `ArtifactMeta`, access levels, typed errors, HttpApi group), `content-kind.ts`
  (043 table + tests), `live.ts` (awareness, room messages), `doc.ts` / `sheet.ts` / `board.ts` (snapshot and op
  schemas, minimal), `EditableKind`.
- Server: `schema/` folder (move nothing existing; add `schema/artifacts.ts`, `schema/live.ts`; `schema.ts` re-exports),
  `drizzle.config.ts`; stubs: `artifacts/kinds/index.ts` with `KIND_ADAPTERS`, `turn-tools/{artifacts,docs,sheets,boards}.ts`
  with empty `defs`, registered in `MODULES`; `ListChanged` gains `artifacts`.
- Web: `routes.tsx` entry `artifacts/*` (stub screen), `artifacts/editors/registry.ts` with the three stubs,
  `artifacts/shell/` props types; sidebar entry behind the existing nav catalog.
- Packages: empty `doc-core`, `sheet-core`, `board-core` with package.json, tsconfig, test script, and root
  `test` / `check:app` scripts updated.
- Gate: all suites and checks green; nothing visible changes except the empty screen.

### Wave 1 (parallel after W0)

**W1 UI kit** — `packages/ui` only. Section 4 table. Moves ContextMenu and Splitter with their call sites in chat
(behaviour identical, chat tests green). Gate: ui tests, chat tests, screenshots of each component.

**W2 Artifacts core (server)** — `apps/server/src/artifacts/**`, `schema/artifacts.ts`, `packages/client/src/api/artifacts.ts`.
Order: `BlobStore` contract + `DiskBlobStore` + contract tests (044 "3b") → index + access (`canRead`, `writable`) +
access matrix tests → routes (list with filters/search/groups, get, upload streaming with sha256, bytes with Range and
ETag, trash/restore/delete, versions list/get/restore/name/copy) → lazy index from attachments and chat files →
image thumbnails (`Bun.Image`). Deferred (ponytail): the reconciler (orphan objects only waste disk; add with W10 or
when a crash leaves one) and member signed URLs (the web already fetches with the session into a blob URL; add when
a viewer needs `<img src>` streaming). Gate: access matrix, BlobStore contract on disk, Range
table tests, not-found equals not-allowed.

**W3 Viewers (043 phases 1–2)** — `components/viewers/**`, server raw route and sheet read route, `content-kind.ts`
use. Text, markdown, image, media, csv/xlsx read-only grid, unsupported. Used by the chat Files panel **and** by the
artifact shell for non-editable kinds. Gate: 043 tests.

**W4-core Doc core** — `packages/doc-core`: extract the memory editor's schema, extensions and Markdown codec
(`screens/memory/{extensions,markdown,prose}.ts`) into the package; memory imports it (memory tests unchanged); add
`outline`, `ops` (`replace_section`, `insert_after`, `replace_text`, `append`), text diff for versions. Pure, table
tests. No React.

**W6-core Sheet core** — `packages/sheet-core`: workbook model of section 9 (tabs, row and column ids, cells by
`rowId:colId`), A1 display ↔ canonical refs, ops (set, clear, format, insert/delete rows and cols, add/rename/delete
tab, sort, fill), formats (number, currency, percent, date), the formula evaluator of section 9, outline and diff;
csv/xlsx → model through the 043 `SheetSnapshot`. Pure, table tests. Ships first with ~80 common functions; more
functions are a later, separate task.

**W7-core Board core** — `packages/board-core`: 044 Appendix A (scene, geometry, rbush index, commands, outline with
aliases, semantic ops, `zorel-board` v1 JSON with migrations, SVG export). Pure, table tests.

### Wave 2 (parallel; each needs the wave-1 pieces named)

**W5 Live core (spec 045)** — `apps/server/src/live/**`, `schema/live.ts`, socket opener in
`packages/client`, binary frames in `apps/desktop/src-tauri/src/engine_bridge.rs` (section 8). Rooms, persistence and compaction, socket route, `writable` gate and re-check, awareness, agent
virtual clients, version cuts (idle, close, run start/end). Needs W0, W2. Gate: two clients converge; read-only socket
cannot write; access change drops write; a scripted agent run shows presence in two clients; versions tagged with
`run_id`.

**W8 Artefatos screen + shell** — `screens/artifacts/**`, `artifacts/shell/**`. List/grid, groups, search in the header
with Filtros next to the type chips, trash, Novo menu, upload, share dialog, open in side panel / full view, header
(breadcrumb, `AvatarStack`, saved state, Compartilhar, Conversa, "…"), version drawer wired to W2 routes and
`EditorModule.Diff`, banner for old versions, context menus for list, empty area, trash, Novo, header "…", avatar,
access level. Non-editable kinds open W3 viewers. Needs W1, W2, W3. Gate: web tests for states, QA screenshots
against the Doop frames.

**W4 Doc editor** — `artifacts/editors/doc/**`, `artifacts/kinds/doc.ts`, `turn-tools/docs.ts`. Tiptap with
`doc-core` + Collaboration + CollaborationCaret on the W5 room, toolbar (undo/redo, text style, font, size, B/I/U/S,
lists, quote, code, link, image, table), menus (selection, block, image, link, table cell), `Diff`, presence flags.
Needs W1, W4-core, W5 (until W5 lands, build against a local `Y.Doc` so the editor is testable alone).

**W6 Sheet editor** — `artifacts/editors/sheet/**`, `artifacts/kinds/sheet.ts`, `turn-tools/sheets.ts`. Virtualised
grid (Q2), full-bleed, formula bar, selection and editing, headers, sheet tabs, menus (cell, column, row, tab), cell
presence flags, `Diff` (changed cells), import from uploaded csv/xlsx. Needs W1, W6-core, W5 (local `Y.Doc` first).

**W7 Board editor** — `artifacts/editors/board/**`, `artifacts/kinds/board.ts`, `turn-tools/boards.ts`. Presence-first
slice from Appendix A (render notes, text, shapes read-only + pan/zoom + agent cursor and highlight), then the editor
scope listed there. Canvas 2D renderer behind a `Renderer` interface, input layer, toolbar from `Toolbar`, menus
(element, background). Needs W1, W7-core, W5.

### Wave 3

**W9 Agent on the artifact** — `artifacts/shell/chat-panel.tsx`, turn context plumbing in the server (`artifactId`,
version, `SelectionContext`), artifact chat binding (3.6), change card with "Desfazer tudo", "Pedir ao agente" entries
wired from every editor's menus, `turn-tools/artifacts.ts` filled. Needs W5, W8, and at least one editor (W4 first).

**W10 Storage and links** — `S3BlobStore` (contract tests against an S3-compatible fake), admin settings, migration
between backends, public links by capability token. Needs W2.

**W11 Mobile (read-only)** — Artefatos list and viewers on the phone through the same API. Needs W2, W3.

**W12 Integration review** — one agent at the end of each wave: runs every suite, checks the dependency rule and
file sizes, compares screens with the Doop frames, updates spec and memory. Owns no feature code.

## 6. Order at a glance

```
W0 ──► Wave 1: W1 ui · W2 core · W3 viewers · W4-core · W6-core · W7-core      (6 agents in parallel)
        ──► Wave 2: W5 live · W8 screen+shell · W4 doc · W6 sheet · W7 board  (5 agents; editors start on a local Y.Doc)
              ──► Wave 3: W9 agent on artifact · W10 S3/links · W11 mobile
W12 review after each wave
```

First visible result: end of wave 2 with W4 (a live doc with agent presence). Sheets and board follow in the same
wave without blocking docs.

## 6b. Folders (2026-12-07, access model)

Files: `packages/contracts/src/{share,artifact-folders}.ts` (the share schema moved to `share.ts` so folders and artifacts use one),
`apps/server/src/artifacts/{folder-tree,folder-grants,folder-access,folders,folders-repo,share-rows}.ts`, tables `artifact_folders`
(+ workspace/agents levels), `artifact_folder_shares`, column `artifacts.folder_id`. Access resolution is inside `levels.ts`
(`levelFor` = own, owned-by-document, folder chain; max wins): callers never ask about folders. Pure rules are table-tested
(`folder-tree`, `folder-grants`); `folders.test.ts` is the matrix (private folder, shared view/edit, nested, agent rows, restricted,
moving in and out, widening and confirmation, folder moves, `count`). `folder-count.ts` computes the per-folder count of readable direct children in one pass through `levelFor`. UI: `packages/ui` `item-frame.tsx` (`CardFrame`, `RowFrame`, `itemEvents`) is the one frame of ArtifactCard/FolderCard and ArtifactRow/FolderRow; the web listing is `Entry[]` (`rules.ts`: filter, sort, date groups over artifacts and folders together), `folder-facts.tsx` builds folder props and the drop target. The web reuses `ShareEditor` / `ShareFrame` from the artifact share dialog.

## 7. Owner decisions (2026-12-06)

| # | Question | Decision |
|---|---|---|
| Q1 | Formulas in sheets | **Decided (owner approved 2026-12-06)**: our own evaluator in `sheet-core` (section 9). No usable permissive engine fits: the best-known one became commercial, the permissive WASM ones bring a second workbook model, megabytes and no pt-BR names |
| Q2 | Sheet grid | **Decided**: virtualised DOM grid (`role="grid"`), rows and columns windowed |
| Q3 | Which chat answers in "Conversa" | **Decided**: the person chooses. The panel header picks the chat (the artifact's own chat by default when it was made in one; "Nova conversa sobre este artefato"; or any chat the person can read) and the agents in it. See 3.6 |
| Q4 | Sheet tabs | **Decided**: one artifact per workbook; all tabs live in the same live document and the same saved version (section 9) |
| Q5 | Artifacts core now or wait for 038 | **Decided (robust)**: core now. `ArtifactService` is declared in `packages/contracts/src/artifacts.ts` with the shape of 038's `artifacts` port (list, get, create, write version, share, trash) and is the only way the routes, the tools and the live core reach artifacts; when 038 lands, the port is that interface with no change to callers. The access check sits inside the service, not in the routes |
| Q6 | Version cut frequency | **Decided**: after 30 s idle, on close of the last socket, and at the start and end of every agent run. Named versions are kept; retention of the rest stays an open question of spec 044 |
| Q7 | Doc editor: tables, images, underline, font family and size (decided 2026-12-06) | **Decided**: one schema, two modes. `createExtensions(label, { rich: true })` / `parse(md, { rich: true })` / `toTree(doc, true)` are for artifact documents; the memory pages keep the plain mode (output unchanged, their tests untouched). (a) Tables: Tiptap table nodes (one paragraph per cell, first row = header); the node keeps the `source` it was read from, so an untouched table is written byte for byte and an edited one canonically (`tableMarkdown`, pipes escaped, alignment kept, a break in a cell is a space); the Markdown codec stays canonical. (b) Images: inline `image` node, Markdown `![alt](url "title")`; allowed addresses are `https:` or a relative path (the artifact bytes path `/api/artifacts/:id/bytes`), nothing with another scheme (`javascript:`, `data:`, `blob:`, `file:`, `http:`, `//host`); an unsafe address stays source text when read and is dropped when written from the editor; inserted by address or by upload as an artifact (`uploadArtifact`), drawn through the shell's `engine_download` (blob URL). (c) Underline, font family and size are marks of the live document (`underline`, `textStyle`); the Markdown snapshot writes them as `<u>` and `<span style="font-family:X;font-size:Npx">` outside the emphasis markers and the rich reader parses matched pairs back; allow-list only (six families, sizes 8 to 96 px, no other style or attribute: anything else stays source text), so a saved version and a restore round-trip. |
| Q8 | Pages inside a document, links, collapsible sections, and the future reference model (decided 2026-12-06) | **Decided**: (a) One Y.Doc per document: Y.Map `pages` (id -> {title, parent?}), Y.Array `pageOrder`, one XmlFragment per page (`default` for the first, `page-<id>` for the rest); flat on purpose, `parent` is the room for a tree later; ids are stable (`p1`, then short random) and never reused. A document that never had pages reads as one virtual page, losslessly. (b) Saved version: one unnamed page stays canonical Markdown (every old version still reads); more pages (or a named one) is JSON `{format:"zorel-doc",version:1,pages:[{id,title,markdown}]}`, deterministic; `fromSnapshot` sniffs it, diff is per page, restore rebuilds the pages. (c) Agent: `zorel_doc_read` lists pages and the outline (`page` selects), `zorel_doc_edit` ops take `page` and add_page / rename_page / delete_page / reorder_pages, all-or-nothing and version-checked. (d) UI: pages are not a sidebar. The dock's "Pages" button (icon, current page, chevron; a reader gets a dock with just it) opens a floating list upward (pages, "In this document" outline, "+ New page", row actions, context menu, "Pin" in its header). Pinned (per person and kind, localStorage; the header "..." entry toggles it) the same list is drawn as a borderless `rail` in the left margin of the writing surface (sticky, zero height, so the centred column never moves); under about 1000 px of editor width the rail is not drawn and Pin explains why. One component (`PagesNav`), two presentations (`menu`, `rail`). (e) Links: `zorel://artifact/<artifactId>#page=<pageId>&block=<blockId>` (allow-listed scheme, `parseRef`/`formatRef`); headings and collapsible sections carry a stable id (`data-bid`; Markdown keeps it only for linked headings as a trailing `<!--zid:..-->`); click switches page and scrolls and flashes the block, another artifact opens its route, a missing target is muted "broken link"; "@" and the slash item open the picker. (f) Collapsible section: `<details><summary>` in Markdown (allow-list), per-person open state in localStorage, never in the document. (g) **Future reference model (design only)**: `ArtifactRef = {artifactId, page?, block?, version?}` in contracts (unused today) is the one shape any later feature (a chat mention, a sheet cell link, a board card, an agent citation, backlinks) resolves through; a reference never copies content, it names it; resolution = artifact access check, then page then block lookup, with "broken" as a normal answer, and a backlink index (ref -> where it is used) can be derived from versions at write time without changing the shape. |

## 8. Risks

- Binary frames through the Tauri bridge (checked 2026-12-06): `engine_bridge.rs` receives binary frames but hands
  them to the page as a JSON array of numbers (`{ kind: "binary", bytes: [...] }`), and `engine_socket_send` only
  sends text. W5 owns the fix in `apps/desktop/src-tauri/src/engine_bridge.rs`: a binary send command and a compact
  receive path (raw bytes over a Tauri channel, or base64), with a test in the existing bridge test module.
- Extracting the memory editor into `doc-core` touches a working screen: W4-core keeps memory tests unchanged as the gate.
- Board engine size (044 Appendix A risks); the presence-first slice keeps it shippable early.
- Parallel agents and shared files: mitigated by W0 pre-registration and the ownership rule; W12 checks it.

## 9. Sheets: model and formulas (research 2026-12-06)

Researched: the formula engines available as libraries, and how a comparable product with live sheets and agents
built its own (ideas only; nothing copied).

**Engines checked** (npm registry, GitHub, OSV, bundle sizes; 2026-12-06)

| Engine | License | Fit |
|---|---|---|
| HyperFormula | proprietary from 4.0.0 (3.x was GPL-3.0) | no (licence) |
| Univer formula engine | Apache-2.0, but brings its framework (core + plugins); advanced engine is paid | no (weight, coupling) |
| IronCalc (WASM) | MIT or Apache-2.0, 0.9 | no: own workbook model to mirror, ~0.7 MB gz, no pt-BR names |
| Formualizer (WASM) | MIT or Apache-2.0, 0.17 | no: own model, ~4.4 MB gz, 0.x |
| @formulajs/formulajs | MIT, active, 44 KB gz | function bodies only (no parser, no dependency graph); dates come back as JS `Date` |
| fast-formula-parser / hot-formula-parser | MIT, stale / archived (old `eval` CVE) | no |
| SocialCalc | CPAL + others, DOM-bound | no |

The comparable product reached the same answer: its own grid and its own formula engine (about 8k lines with tests),
stating that no permissive engine with spreadsheet syntax exists and GPL ones cannot be used.

**Decided model (Q4) and recommended engine (Q1)**

- **One workbook per artifact**: one live document holds `tabOrder` and `tabs`; each tab has `rows` and `cols` as
  ordered arrays of stable ids and `cells` as a map keyed `rowId:colId`. A cell is one small object `{ v?, f?, s? }`
  (value, formula, style id) replaced whole, so concurrent edits merge per cell (last writer wins on the same cell).
  This **replaces spec 044 D8** (`row:col` numeric keys): with numeric keys, inserting a row must rewrite keys and every
  formula in one transaction, and a concurrent edit lands on the wrong cell.
- **Formulas stored canonical**: English function names, `,` between arguments, `.` for decimals, references by id
  (`SUM({r8k2,c3xa}:{r9b1,c3xa})`). A1 and the person's locale are only display: pt-BR shows and accepts `SOMA`,
  `MÉDIA` (also without accents), `;` and the decimal comma; en shows the canonical names. Inserting a row never
  rewrites formulas; deleting a referenced row gives `#REF!`. Agents always write English with A1 refs; the tool
  converts.
- **Values are computed, never stored in the live document**: the same pure engine runs in the web (display) and on
  the server (agent reads, snapshots, exports). Saved versions and exports carry cached values. Volatile functions
  (`NOW`, `RAND`) are seeded per cell and per version so every client agrees.
- **Engine** (`sheet-core/formula/`): tokenizer, parser to an AST, evaluator with error values (`#REF!`, `#DIV/0!`,
  `#VALUE!`, `#NAME?`, `#N/A`, `#CALC!` for a step budget, cycle → `#REF!`), type coercion, a dependency graph (cell →
  readers, ranges as intervals) with lazy recompute and memoisation, a function table (lookup, never a chain).
  Untrusted input: no `eval` / `new Function`; caps on formula length, nesting depth, range size and steps.
- **Functions**: first ~80 common ones (math, statistics basics, logic, text, date, lookup: SUM, AVERAGE, MIN, MAX,
  COUNT, COUNTA, IF, IFS, AND, OR, ROUND, SUMIF, COUNTIF, VLOOKUP, XLOOKUP, INDEX, MATCH, CONCAT, LEFT, RIGHT, LEN,
  TODAY, DATE...). formulajs (MIT) may supply bodies for later statistical and financial functions behind an adapter
  (errors, serial dates, argument flattening); not added until those functions are wanted.
- **Agent tools** (`turn-tools/sheets.ts`): `zorel_sheet_read { artifact, tab?, range? (A1, "Tab!A1:F9"), formulas?,
  offset? }` returns displayed values (formulas on request); `zorel_sheet_write { artifact, tab, ops[] }` with ops
  `set` (a value or formula; a larger range repeats like the fill handle), `clear`, `format`, `insert_rows`,
  `delete_rows`, `insert_cols`, `delete_cols`, `add_tab`, `rename_tab`, `delete_tab`, `sort`. A batch is all or
  nothing (applied to a copy first) and the result lists formulas that ended in an error. Presence shows the range
  ("escrevendo em B2:D40") and large writes land in steps.
- **Limits** (constants in `sheet-core`, revisit after use): 50 tabs, 20,000 rows, 500 columns, 300,000 cells per
  workbook.
- **Effort** (estimate): engine with ~80 functions and tests, roughly 3 to 4 thousand lines (2 to 3 weeks of focused
  work); growing towards ~200 functions with spreadsheet edge cases is a separate later task.
- **Risks**: spreadsheet compatibility edge cases (dates, blank vs zero, coercion), performance on large ranges (block
  caching later), and owning the engine.


### 9.1 Cell styles (2026-12-06)

- **Style id = canonical text of a validated record.** A cell's `s` is `b;i;u;x;wr;al=center;tc=red;fc=blue;bd=tb;f=currency;d=2`
  (keys in this fixed order; flags are bare keys). Equal styles therefore have one id (the dedupe), ids are stable across
  clients and versions, and the Yjs codec, the saved file, the diff and `fromSnapshot`/`toSnapshot` carry the plain string
  they already carried. There is no separate style table in the workbook (a table would need its own Yjs map, ordering
  and garbage collection for no gain at these sizes); `sheet-core/style.ts` is the single reader/writer (`parseStyle`,
  `styleId`, `patchStyle`, `withBorders`). Anything invalid in an id is dropped on read; the first ids (`f:currency`) still read.
- **Fields**: bold, italic, underline, strike, wrap, align (left|center|right), text and fill colour (an id of the
  palette `gray red orange yellow green teal blue purple pink`; the UI maps each to a design token, sheet.css), borders
  (edges `t r b l`), number format (`general` = none) and decimals 0-10.
- **Op**: `{op:"format", range, ...}` takes any of `format`, `decimals`, `bold`, `italic`, `underline`, `strike`, `wrap`,
  `align`, `textColor`, `fillColor`, `borders` (`all|outer|inner|top|bottom|left|right|none`, computed against the range);
  only the given fields change, `false`/`null` clear. The contract lists (palette, borders) are checked equal to the
  core's by a test. Snapshots add optional `styles` ("row,col" -> id) per tab; the agent's outline marks styled cells
  `{b;fc=red}` (the number format shows in the text) and the tab line says `(N styled)`.
- **Editor**: one write (= one undo step) per tool press over the selection; the fill handle copies styles; a paste of
  text just copied inside the app carries the styles, plain TSV stays values. Left out: merge cells, charts, custom
  colours, number format patterns beyond the six.

**Layout, cell types, rules and files (owner request 2026-12-22).**

- **Layout**: a tab also keeps row heights, hidden rows/columns, dropdown lists and rules, each its own prefix in the tab's
  Yjs map (`sheet-core/yjs.ts`, `MAPS`) so two people changing different ones do not overwrite each other. Ops: `move`,
  `hide`, `unhide`, `resize`, `freeze`, `cell_type`, `add_rule`, `delete_rule`; `format` also takes `valign`. Hiding is
  shared (unlike the filter view below), and at least one row and column stays visible.
- **Cell types** live in the style id: `k=check` or `k=list:<id>`. A dropdown refuses a value outside its options.
- **Rules** (conditional formatting) use the filter's conditions and are painted on read, never written to the cells.
- **Files**: `GET /api/artifacts/:id/export?format=csv|xlsx&tab=&lang=` reads the live document; opening an `.xlsx` as a
  sheet keeps its formulas, not its look. The xlsx written has the look too (ExcelJS): text, fill, borders, alignment, frozen
  panes, rules as formulas, and dropdowns that fit Excel's inline list (no comma in an option, 255 characters in all). A
  checkbox leaves as TRUE/FALSE.
- **Google Sheets**: `POST /api/artifacts/:id/google-sheet` sends that xlsx to the caller's own Drive, which converts it; a copy,
  not a sync. It uses the calendar's Google sign-in (spec 032) with the `drive.file` scope, asked only at the first export
  (409 `connect`). Through Zorel Cloud it needs the relay that knows the `drive` feature, and the Drive API on in its project.
- **Formula picking**: after `=`, a click or drag on the same tab inserts the reference; each reference has one colour in
  the text and on the grid.
- Left out: grouping, protected ranges, named ranges, dragging headers to reorder.

**Column filter and sort view (owner request 2026-12-07).** A small filter button in each column header (on hover; always
shown while that column is filtered or sorted) opens a popover: search "Pesquisar em <coluna>", "Classificação"
(A a Z, Z a A), "Filtro" (conditions by cell kind, ANDed, each removable), "Sugestões" ("Valores duplicados" + row count),
"Valores" (tri-state "Selecionar tudo" + one checkbox per distinct value with its count, virtualised; checked = visible).
Changes apply live; "Limpar" resets the column. The tab bar shows a chip with the number of filtered columns (press clears
them) and the sheet's "…" menu has "Limpar todos os filtros".
- **It is a view, not data** (spec D14): the view `{ filters: { [colId]: { conditions, hidden: valueKeys[], duplicates } }, sort }`
  lives in `localStorage` (`zorel.sheet-view.<artifactId>.<tabId>`), is per person and per tab, never enters the Yjs doc,
  and is keyed by column ids so inserts and deletes keep it correct. Frozen rows are never hidden or moved (they act as
  the header). The destructive sort of the menus keeps its own name, "Ordenar os dados".
- **Pure logic in `packages/sheet-core/src/view.ts`** (table-tested): `valueKey`, `distinctValues` (value, label, count,
  sorted, blanks last), `duplicateRows`, `columnKind` (text | number | date), `CONDITIONS` (kind -> ops, data) with a
  `TESTS` table (text: contains, not contains, equals, begins, ends, empty, not empty; number: = != > >= < <= between;
  date: before, after, between, empty), `passes`, `compareValues` (numbers numerically, then booleans, text natural and
  accent-insensitive, errors; blanks always last), and `visibleRows(tab, read, view, locale, keep)` -> the real row
  indexes in display order or `null` (no view). Values come through `readerOf(engine, tab)`, so a formula cell filters and
  sorts by its result. An incomplete condition (operand missing) lets everything through; an op the kind lacks is ignored.
- **Grid**: `RowMap` (`editors/sheet/row-map.ts`) maps screen rows to real rows (identity when no view). The selection and
  every edit stay in REAL rows; the grid alone turns them into screen positions (row headers show the real number,
  selection and remote cursors draw as the runs that show, comment marks follow their cell, keyboard movement runs on
  screen rows and comes back as real ones). Virtualisation is unchanged (it windows the screen rows). An edit over a
  rectangle (clear, style, format, cut, copy) touches only the shown rows of it; a paste goes line by line into the
  next shown rows; row insert/delete work on shown runs.
- **Known limits**: while a view is on, the fill handle, Ctrl+D/R and the Σ tool say "Limpe os filtros e a ordenação"
  (they assume contiguous rows); in a sort view a multi-row selection is the range of original row numbers between its
  ends; a cell edited so it no longer matches stays hidden at once (no "reapply" step); the column kind is the majority of
  its filled cells; "Seleção" (status chips) column type is NOT in the sheet model and was left out (the data-tables kind
  has the `select` field type).
