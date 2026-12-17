# 044 Artifacts: agent briefs

One brief per workstream of `plan.md`. Paste a brief as the agent's task. Run W0 alone first; then the agents of a wave
in parallel; W12 after each wave.

## 0. Rules every agent follows (include with every brief)

- Read first: `AGENTS.md`, `.agent/memory/index.md` (+ `artifacts.md`, `desktop-tauri.md`, `design-system.md` as the
  keywords match), `specs/044-artifacts/plan.md` sections 1–5 and 9, and the spec sections your brief names.
- Design rules: plan section 2b (single responsibility, extension by lookup tables, contract tests for every
  implementation, small interfaces, dependencies on contracts). Files under ~400 lines, one component per file.
- Edit only the paths your brief owns. Shared registration points were created by W0; change your own stub files, not
  the shared lines. If you need a shared change, stop and report it.
- Files and folders kebab-case; comments in English; UI strings pt-BR and en in the feature's `messages.ts` (shared
  words in `@zorel/i18n`); tokens only (`packages/ui/src/tokens.css`); no AI icons; no focus rings; empty states use
  `EmptyState`; never name reference products in code, comments, specs or memory.
- Server: Effect services with typed errors; never a stack trace to a client; every artifact read and write goes
  through `ArtifactService` (access inside it). Contracts are Effect Schema in `packages/contracts`.
- Web: components get Promises from `@zorel/client`; never import `effect` or `@tauri-apps/*` in a component.
- Works on macOS, Windows and Linux; path code keeps `/`, `\`, drive-letter and UNC tests.
- Gates: `bun check -p <tsconfig>` for each touched package (never tsc), `bun test` for touched packages, `bunx vitest
  run` in `apps/web` when web changed. Add a dependency only with a one-line reason in your report.
- Visual reference: Doop canvas `QCZDK_vZug`, page "Artefatos" (list, doc, sheet, board, doc + Conversa, doc +
  Histórico, "Menu · …" frames). The code's design system wins where they differ.
- When done: update `.agent/memory/artifacts.md` (and its changelog line), say what was done, what was left out, and
  which gate commands passed. Do not commit unless asked.

## W0 Foundations (alone, first)

Goal: every seam exists so later agents work in parallel without touching shared files.
Owns: `packages/contracts/src/{artifacts,content-kind,live,doc,sheet,board}.ts` (+ tests, package.json exports);
`apps/server/src/schema/` (new folder: `artifacts.ts`, `live.ts`; `schema.ts` re-exports; `drizzle.config.ts`), a
generated migration for the new tables; `apps/server/src/artifacts/kinds/index.ts` (`KIND_ADAPTERS` with stub
adapters), `apps/server/src/artifacts/service.ts` (the `ArtifactReader` / `ArtifactWriter` tags, no implementation);
`apps/server/src/turn-tools/{artifacts,docs,sheets,boards}.ts` with empty `defs`, added to `MODULES`; `ListChanged`
gains `artifacts`; `apps/web/src/routes.tsx` entry `artifacts/*` and a stub screen; sidebar entry;
`apps/web/src/artifacts/editors/registry.ts` (`EDITORS` with three stub modules) and `apps/web/src/artifacts/shell/types.ts`;
empty packages `packages/{doc-core,sheet-core,board-core}` (package.json, tsconfig, one passing test) and the root
`test` / `check:app` scripts.
Contracts to write (minimal, grow later): plan sections 3.1–3.6 and 9 (kinds, `ArtifactMeta`, access levels,
typed errors `artifact.view_only|sharing_forbidden|access_invalid|not_found|too_large`, HttpApi group with the routes
of W2 declared, awareness shape, `KindOp` per kind, `SelectionContext`, `MenuEntry`); `content-kind.ts` from spec 043
§1 with its table tests.
Gate: all suites and checks green; the app shows an empty Artefatos screen; no other visible change.

## W1 UI kit (wave 1)

Goal: the shared components of plan section 4.
Owns: `packages/ui/src/components/*` (new files), `packages/ui/src/index.ts` exports, `components.css` (diff
classes), and the two call sites you move: `apps/web/src/screens/chat/panels/overlays.tsx` (ContextMenu) and
`panels/splitter.tsx` (Splitter) now import from `@zorel/ui` with identical behaviour.
Build: `ContextMenu` + `MenuItem` / `MenuSeparator` / `MenuSection` (entries as `MenuEntry[]`, opens at the pointer,
keyboard, danger last), `Drawer` (right side, resizable via `Splitter`, header + close), `Splitter`, `PersonAvatar`,
`AvatarStack` (AgentFace + PersonAvatar), `PresenceFlag` (`caret | cell | pointer`, hue), `Toolbar` / `ToolButton` /
`ToolSeparator` (roving focus, `aria-pressed`), `VersionHistoryDrawer` + `VersionRow` (plain rows, groups by day,
current / named / selected, footer actions, a `diff` slot), `Banner`, `ArtifactCard`, `ArtifactRow`, `FilterChip`, an
`artifacts` EmptyState scene. Do not migrate the existing screen drawers (follow-up).
Gate: a vitest per component (render, keyboard, a11y names), chat tests unchanged and green, screenshots of each
component on a scratch page compared with the Doop components.

## W2 Artifacts core, server (wave 1)

Goal: index, storage, access, versions and routes. Read spec 044 Model, Storage, Serving bytes, Access and sharing.
Owns: `apps/server/src/artifacts/**` (except `kinds/`), `apps/server/src/schema/artifacts.ts` (fill columns),
routes registration file for artifacts, `packages/client/src/api/artifacts.ts`.
Order: (1) `BlobStore` contract + `DiskBlobStore` (temp file, sha256 while writing, atomic rename, `0o700/0o600`,
keys server-made) + `blob-store.contract.ts`; (2) `ArtifactService` implementation (reader/writer) with `canRead` and
`writable` inside, not-found equals not-allowed; access matrix tests (creator, admin, member, viewer, agent in/out of
the chat, agents none); (3) routes: list (search, kind, owner, chat/project, date groups, trash), get, create, upload
(streaming, size cap, sha256), bytes (Range table tests, ETag, `nosniff`, CSP sandbox), trash / restore / delete,
versions list / get / restore / name / copy, share (rows, levels, audit); (4) lazy index from attachments and chat
files (by real path); (5) image thumbnails with `Bun.Image` (spec D12).
Deferred: reconciler, member signed URLs, S3 (W10).
Gate: contract tests on disk, access matrix, Range parser table, upload with a wrong size refused, Windows rename test.

## W3 Viewers (wave 1, spec 043 phases 1–2)

Goal: read-only viewers shared by the chat Files panel and the artifact shell for non-editable kinds.
Owns: `apps/web/src/components/viewers/**`, server raw route and sheet read route (043 §3), the Files panel and
attachment dialog call sites that switch to the registry.
Build exactly 043 phases 1 and 2 (content kinds from W0's `content-kind.ts`; viewers: text, markdown, image, media,
csv/xlsx read-only grid via SheetJS CE on the server, unsupported / too large).
Gate: 043 tests (contracts, server, viewers), zip-bomb guard fixture, Files panel unchanged for text.

## W4-core Doc core (wave 1)

Goal: one document model for the memory editor, artifact docs and the server.
Owns: `packages/doc-core/**`; the memory screen imports that you redirect (`apps/web/src/screens/memory/{extensions,markdown,prose,editor}.ts`
move into the package; memory keeps a thin import).
Build: ProseMirror schema and the Tiptap extensions without React, the canonical Markdown codec (unchanged output),
`outline(doc, query)` (headings with section ids, capped), ops `replace_section | insert_after | replace_text |
append` applied to a ProseMirror document, and a text diff for versions.
Gate: memory tests unchanged and green; table tests for codec round-trips, outline and each op.

## W6-core Sheet core (wave 1)

Goal: workbook model and formula engine of plan section 9.
Owns: `packages/sheet-core/**`.
Build: workbook (tabs, ordered row/col ids, cells `rowId:colId` → `{ v?, f?, s? }`), A1 display ↔ canonical refs,
locale layer (pt-BR names with and without accents, `;`, decimal comma; en canonical), ops (set with fill repeat,
clear, format, insert/delete rows and cols, add/rename/delete tab, sort), formats, the engine (tokenizer, parser, AST,
evaluator, error values, coercion, dependency graph with lazy recompute, function table with ~80 functions, caps,
seeded volatiles, no `eval`), outline and cell diff, limits constants, csv/xlsx snapshot → workbook.
Gate: table tests per function (en and pt-BR), refs survive row/col inserts, delete gives `#REF!`, cycles, caps, a
1,000-row recompute under a stated budget.

## W7-core Board core (wave 1)

Goal: spec 044 Appendix A, pure part.
Owns: `packages/board-core/**`.
Build: scene model, geometry, `rbush` spatial index (hit test, culling, marquee), commands as undo units, outline with
short aliases, semantic ops (`add near|inside|below`, `update`, `connect`, `move`, `arrange grid|tree|flow|columns`,
`delete`), placement that avoids overlaps, `zorel-board` v1 JSON (deterministic) with migration hooks, SVG export.
Gate: table tests for each op, outline snapshot tests, JSON round-trip byte-stable, 5,000-element hit test budget.

## W5 Live core (wave 2, spec 045)

Goal: live rooms that every editable kind uses. Needs W0, W2.
Owns: `apps/server/src/live/**`, `apps/server/src/schema/live.ts`, the live socket opener in `packages/client`,
binary frames in `apps/desktop/src-tauri/src/engine_bridge.rs` (plan section 8).
Build: `GET /api/live/:artifactId` binary socket (`y-protocols` sync + awareness), rooms loaded from SQLite updates +
compacted state and unloaded when empty, `writable` on connect and re-checked on access change, awareness shape from
contracts, agent virtual clients (presence set before a change, cleared after), version cuts through
`KIND_ADAPTERS[kind].toSnapshot` (30 s idle, last socket close, agent run start and end with `run_id`).
Gate: two clients converge; a read-only socket cannot write; an access change drops write; a scripted agent run shows
presence in two clients; versions carry `run_id`; Tauri binary send/receive test.

## W8 Artefatos screen and artifact shell (wave 2)

Goal: the screen and the frame around every editor. Needs W1, W2, W3.
Owns: `apps/web/src/screens/artifacts/**`, `apps/web/src/artifacts/shell/**`.
Build: list/grid (`ArtifactCard` / `ArtifactRow`, virtualised), date groups, search in the header, Filtros next to the
type chips, trash, Novo menu, upload, share dialog (rows and levels per spec 044), open in the side panel and full view;
shell header (breadcrumb, `AvatarStack`, saved state shown once, Compartilhar, Conversa, "…"), `VersionHistoryDrawer`
with the editor's `Diff`, `Banner` for an old version, menus for list item, empty area, trash item, Novo, header "…",
agent avatar, access level. Non-editable kinds open W3 viewers; editable kinds load from `EDITORS`.
Gate: web tests for loading / empty / filtered / failed, share dialog save and cancel, keyboard; QA screenshots next to
the Doop frames.

## W4 Doc editor (wave 2)

Goal: the live document editor. Needs W1, W4-core; W5 for live (start on a local `Y.Doc`).
Owns: `apps/web/src/artifacts/editors/doc/**`, `apps/server/src/artifacts/kinds/doc.ts`, `apps/server/src/turn-tools/docs.ts`.
Build: Tiptap on `doc-core` + Collaboration + CollaborationCaret, toolbar (undo/redo, text style, font, size, B/I/U/S,
lists, quote, code, link, image, table), menus (selection with "Pedir ao agente", block, image, link, table cell),
`Diff`, presence flags; doc `KindAdapter` (empty, toSnapshot = Markdown, outline, apply ops); tools
`zorel_doc_read` / `zorel_doc_edit` (version-checked, presence first, small steps).
Gate: `kind-adapter.contract.ts` and `editor-module.contract.ts` pass; two-client caret test once W5 is in.

## W6 Sheet editor (wave 2)

Goal: the live sheet editor. Needs W1, W6-core; W5 for live (start on a local `Y.Doc`).
Owns: `apps/web/src/artifacts/editors/sheet/**`, `apps/server/src/artifacts/kinds/sheet.ts`, `apps/server/src/turn-tools/sheets.ts`.
Build: virtualised DOM grid (`role="grid"`, rows and columns windowed), full-bleed, formula bar, selection, editing,
fill, headers, tabs bar, menus (cell, column header, row header, tab), cell presence flags, `Diff` (changed cells),
open an uploaded csv/xlsx as a new sheet; sheet `KindAdapter`; tools `zorel_sheet_read` / `zorel_sheet_write` (plan
section 9: A1 in, canonical stored, all-or-nothing batch, errors listed).
Gate: contract suites; 2,000 x 100 scroll smooth in all three webviews (record the numbers); keyboard navigation.

## W7 Board editor (wave 2)

Goal: the board, presence first. Needs W1, W7-core, W5.
Owns: `apps/web/src/artifacts/editors/board/**`, `apps/server/src/artifacts/kinds/board.ts`, `apps/server/src/turn-tools/boards.ts`.
Build: slice 1 from spec 044 Appendix A (render notes, text, shapes read-only + pan/zoom + agent cursor and highlight +
person cursors; `zorel_board_read` / `_add` / `_update`); then the editor scope listed there. Canvas 2D behind a
`Renderer` interface, input layer apart from rendering, toolbar from `Toolbar`, menus (element, background); board
`KindAdapter` with SVG `preview`.
Gate: contract suites; slice 1 gate from Appendix A; frame-time numbers for 1k / 5k elements.

## W9 Agent on the artifact (wave 3)

Goal: Conversa panel and agent edits with undo. Needs W5, W8 and the doc editor.
Owns: `apps/web/src/artifacts/shell/chat-panel.tsx` (+ hooks), server turn-context plumbing for `artifactId`, version
and `SelectionContext`, the artifact-chat link (plan 3.6: the person chooses the chat), `apps/server/src/turn-tools/artifacts.ts`.
Build: panel embedding `ChatScreen({ chatId, embedded })`, chat picker in the panel header, context chips in the
composer bar, change card ("N mudanças · Desfazer tudo") from the run's versions, "Pedir ao agente" wired from every
editor's menus, `zorel_artifact_list/read/create/share` (widening asks approval).
Gate: an agent run edits a doc live, the card lists the changes, "Desfazer tudo" restores the start version.

## W10 Storage and links (wave 3)

Owns: `apps/server/src/artifacts/blob-store/s3.ts`, admin settings section, backend migration job, public links.
Build per spec 044 External S3 and Public link; the reconciler; member signed URLs if a viewer needs them.
Gate: `blob-store.contract.ts` passes on an S3-compatible fake; a migration failing midway leaves the old backend.

## W11 Mobile, read-only (wave 3)

Owns: `apps/mobile/src/artifacts*`. List and viewers on the phone through the same API. Gate: mobile tests.

## W12 Integration review (after each wave)

Owns no feature code. Run every suite and check; check the dependency rule (plan section 2), file sizes, the ownership
rule (no agent edited another's paths), contract suites registered for every implementation; compare screens with the
Doop frames; update `plan.md` status lines and `.agent/memory/artifacts.md`. Report findings; fix only trivial ones.
