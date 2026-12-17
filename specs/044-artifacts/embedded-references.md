# Embedded references between artifacts (proposal)

Status: proposal, 2026-12-07. Nothing built yet. Goal: put a section of a doc inside a board (and a board frame inside a doc) as a
**reference with a live preview**, not a copy. Same engine/workspace first; other servers later, behind the same interface.

## 1. What the reference product does (and what we take from it)

A spec document lives on the canvas next to the designs; a diagram board is pasted into a spec section and stays linked. Embeds
follow the sharing of the source: someone without access sees a locked card, not the content. We take: reference not copy, preview
follows the source, access follows the source, open-the-source one click away.

## 2. Principles

1. **A reference stores an address, never content.** The board JSON / doc Y.Doc keeps `ref`; the content is fetched per viewer.
2. **The source decides access, per viewer, on the server that owns it.** The embedding artifact's permissions never grant access to the source.
3. **A failed resolve is a normal state**, drawn as a card: `denied`, `not_found`, `unreachable`, `unsupported_origin`, `stale`.
4. **One resolver interface**, so "another server" is a new implementation, not a new feature.
5. **No recursion**: a preview never renders embeds inside itself (depth 1), so cycles cannot happen.

## 3. Address (extends the existing internal link)

`zorel://artifact/<id>#page=<pageId>&block=<blockId>` already exists for docs. Extended and made canonical:

```
ArtifactRef = {
  origin?: string        // server origin; absent = this server. Only absent/this origin is accepted for now.
  artifact: string       // artifact id
  target?: { kind: "page" | "section" | "block" | "frame" | "range"; id: string; to?: string }
  mode: "card" | "live"  // card: static title + thumbnail; live: refreshes with the source
  v?: number             // pinned version; absent = follows the latest
}
```

Doc targets: `page`, `section` (a heading and what follows until the next heading of the same or higher level), `block`.
Board targets: `frame` (a frame and what is inside it). A whole artifact is a ref with no target.

## 4. Where it lives in the models

- **Board** (`board-core`): new element type `embed` with `ref`, x/y/w/h, optional `title` cache. It is a normal element: move, resize,
  lock, group, connectors can attach to it. v1 files stay valid (new optional type; readers that do not know it skip it, like images).
- **Doc** (`doc-core`): new block node `embed` with the same `ref`; renders as a card/preview block, like an image block with a caption.
- **Server**: a table `artifact_refs(from_artifact, to_artifact, target, created_at)` kept by the engine when a doc/board is saved
  (derived index: backlinks, "used in" on the source, impact of trashing/moving, permission warnings when sharing the embedder).

## 5. Resolver (server) and preview (client)

```
POST /api/refs/resolve        body: ArtifactRef[]     (batch, max 50)
-> [{ ref, state: "ok" | "denied" | "not_found" | "unreachable" | "unsupported_origin",
      title?, kind?, version?, etag?, preview?: { url, w, h }, updatedAt? }]
GET  /api/artifacts/:id/preview?target=…&w=…&v=…      image (WebP/SVG), 304 on etag
```

- Access check is the same one the artifact routes use (`access-matrix`); `denied` returns **no title and no thumbnail** (no leak).
- Preview rendering reuses what exists: board `toSvg` of the frame subset; doc → HTML/PNG snapshot of the section (server-side render of
  the Y.Doc range through `doc-core`). Cached by `(artifact, version, target, w)`; invalidated when the source saves.
- **Live mode is the default** (owner decision 2026-12-07: an embed is connected, so it must always be up to date). The client learns of
  a new version from the engine's existing `changes` stream: `ListChanged { list: "artifacts", id, version }` (no content; the
  existing live room is NOT joined, one room per embed would not scale). On the event it re-resolves the refs of that id through
  `POST /api/refs/resolve`, which does the access check, so nothing leaks. `mode: "card"` is the explicit "frozen" choice (Keep updated
  off in the picker): it never follows the source (only focus and the Refresh button ask again). Every embed also has a manual Refresh.
- The embedder stores `title`/`kind` as a cache only to draw a skeleton before the resolve returns; it is never authoritative.

## 6. Permissions and errors (user-visible)

| state | card shows | actions |
|---|---|---|
| ok | preview, title, kind icon, "updated X ago" | Open source, Copy link, Change target, Unlink |
| denied | lock icon, "You do not have access" (no title) | Request access (if the source allows), Unlink |
| not_found | "Source was deleted or moved" (trash: "in trash") | Unlink |
| unreachable / unsupported_origin | "Could not reach that server" / "Only this workspace for now" | Retry, Unlink |
| stale | last preview, dimmed, "may be outdated" | Retry |

Sharing warning: when the embedder is shared with someone who cannot read a source, the share dialog lists those embeds ("2 embedded
items will show as locked for Ana").

## 7. Other servers (phase 3, design only)

- `origin` identifies the server; the resolver picks a **ResolverTransport** by origin: `local` (in-process) or `remote` (HTTPS to that
  server's `/api/refs/resolve`, authenticated with a per-user delegated token, never the embedder's service key).
- Each server answers for its own artifacts and applies its own access rules; the embedding server only caches previews it was
  allowed to fetch, keyed by viewer scope, with a short TTL.
- Allow-list of trusted origins per workspace; everything else resolves to `unsupported_origin`.

## 8. Agent tools (parity)

`zorel_board_add` / `zorel_doc_*` get an `embed` op: `{ ref }` (validated by the resolver: an agent cannot embed what its user cannot
read). The outline shows `embed → <title> (<kind>) [state]` so an agent can see what is embedded without opening it.

## 9. Phases

1. **Same server, card mode**: `ref` in board/doc, resolve endpoint, preview endpoint (board frame → SVG, doc section → image), states, open-source.
2. **Live mode + backlinks**: change event (`ListChanged` with `id` + `version`), etag re-resolve, `artifact_refs` index, "Used in" on the source, share warning.
3. **Other servers**: remote transport, delegated tokens, allow-list, cache scoping.

## 10. Open questions

- Doc section preview as image vs live-rendered read-only editor (image first: cheaper, no editor instance per embed).
- Whether a pinned version (`v`) is needed in phase 1 (cheap to store, so allowed in the type now).
- Embeds inside embeds: shown as a plain card with a link, never expanded (decided: depth 1).

## 11. Web shared status (2026-12-07)

Built in `apps/web/src/artifacts/shared/embed/` (barrel `index.ts`) and `packages/client/src/api/refs.ts` (`engine.refs.resolve(refs)`, `engine.refs.usedIn(id)`; the client index also re-exports `ArtifactRef`, `previewPath`, `MAX_RESOLVE`, `REF_STATES`, `RefState`, `ResolvedRef`, `UsedIn`).

- `ref-address.ts` (pure): `refOfLink(text, mode?)` (reuses doc-core `parseRef` for `zorel://`, plus `#/artifacts/<id>?page|block|section|frame|item=`; `item` reads as a frame), `refKey` (origin|artifact|target|v, **mode excluded**), `sameRef` (key + mode), `linkOfRef`, `routeOfRef`, `targetLabel`, `agoOf(at)` (Intl relative time).
- `use-resolved-refs.ts`: `createRefStore(resolve, {visible})` (batching: refs asked in the same microtask tick = one call, 50 max per call; cache by key with etag, same etag keeps the same object; refetch on window focus; `mode: "live"` refs also every 30 s while visible; a failed first load = `unreachable` with `retry()`, a failed revalidation keeps the last answer; a cached answer is confirmed quietly on remount). Hook: `useResolvedRef(ref, store = defaultRefStore()) -> { state: "loading" | RefState, resolved?, retry }`.
- `embed-card.tsx`: `EmbedCard` (resolves its own ref; props `{ reference, editable, onUnlink?, onOpen?, size?: "sm" | "md", children? }`, `reference` because `ref` is React's own prop), `EmbedCardView` (already-resolved: `{ reference, state, resolved?, editable, size?, onUnlink?, onOpen?, onRetry? }`), compound `EmbedCard.Root/Preview/Title/Meta/Actions`. Preview image goes through `platform.call("engine_download", { path: preview.url })` like the list thumbs. Open source defaults to `location.hash = "#/artifacts/<id>?<kind>=<target>"`; Copy link writes `linkOfRef`.
- `embed-picker.tsx`: `EmbedPicker { isOpen, onClose, onPick(ref), exclude? }`; search via `useArtifacts`, documents offer whole / pages / sections (`embed-targets.ts`, section id = `<pageId>/<sectionId>`), "Paste a link", "Keep updated" = `mode: "live"`.
- Messages en + pt-BR in `messages.ts`.

Open: the app route does not yet read `?page=&block=&section=&frame=` on arrival (Open source lands on the artifact); board frames are not listed in the picker (whole board only); section id format `<pageId>/<sectionId>` must match what the server resolver accepts; the push event replaces the 30 s interval in phase 2.

## Server status (2026-12-07)

Built (phase 1 server, phase 2 backlinks); `apps/server/src/artifacts/refs/`, one file per job:

- `service.ts`: `RefResolver` tag (`resolve`, `preview`, `usedIn`) and `RefResolverLive` (over `ArtifactReader` + `Store`); wired in `artifacts/routes.ts`.
- `resolver.ts`: batch (first `MAX_RESOLVE`, order kept, per-ref isolation: a defect is `unreachable` for that ref only). Any `origin` -> `unsupported_origin`, no I/O.
- `preview.ts`: access check on EVERY call via `reader.get` (the artifact routes' own check), then a bounded LRU keyed by (artifact, version, target, title, width). A saved version over 8 MiB is not read (card instead).
- `render.ts`: dictionary by kind. Board: `toSvg` of the whole board, or `copyBoard` of a frame (and what is in it) as the web export does. Document: `docToSvg` of a page / section / block. Other kinds: a titled card (a card has no parts, so a target is `not_found`). Width clamped 96..1200 (default 480).
- `refs-index.ts`: `refsOf(kind, bytes)` (dictionary; board `{ type: "embed", ref }` elements, doc nodes `{ type: "embed", attrs: { ref } }`), `refRows`, `indexRefs`. Called by `artifact-service.ts` on `writeVersion` and after `restoreVersion` / `copyVersion`; a failure is logged, never fails the save.
- `used-in.ts`, `routes.ts`, `lru.ts`; table `artifact_refs(from_artifact, to_artifact, target_kind, target_id, created_at)` (cascade on the embedder; migration `artifact_refs`).
- `packages/doc-core/src/doc-svg.ts`: `docTargetBlocks(model, target)` and `docToSvg(blocks, width)` (pure, deterministic, max height 640).

Endpoints (all signed-in; rate limited per person: 120/min resolve, 600/min preview):

- `POST /api/refs/resolve`, body `ResolveBody` `{ refs: ArtifactRef[] (<=50) }`, answer `ResolveAnswer` `{ refs: ResolvedRef[] }`, same order. Bad body -> 400.
  - `ok`: `title, kind, version, etag, updatedAt, preview { url, w, h }` (url = `previewPath(id, target, 480, v)`).
  - `denied` (source exists, is not trashed, viewer cannot read): `{ ref, state }` only.
  - `not_found`: missing, pinned version absent, target absent, or trashed and not readable by the viewer; trashed and readable adds `inTrash: true`.
- `GET /api/artifacts/:id/preview?w=&target=kind:id&v=`: `image/svg+xml`, `ETag: "<24 hex>-<w>"`, `If-None-Match` -> 304, `Cache-Control: private, no-cache`. Denied, missing, trashed, absent version or target: bare 404. Malformed `target` / `v`: 400.
- `GET /api/artifacts/:id/used-in` -> `UsedIn[]` (`{ artifact, title, kind }`): only embedders the viewer reads (not trashed, not itself), and only when the viewer reads the source (else bare 404).

Open items:

- Shapes of `embed` in board JSON / doc tree are being added by other work: only the two tiny extractors in `refs-index.ts` and the draw of an embed element inside `toSvg` / `docToSvg` (today a doc embed prints `[embedded item]`; board-core must draw its own embed as a plain card to keep depth 1) need aligning.
- A document `section` id is positional per page (`s1`) and repeats across pages, so a section target is `<pageId>/<sectionId>` (page ids never contain `/`); `docTargetBlocks` looks only on that page, so resolve, preview and the stored `artifact_refs.target_id` (kept as-is) all agree. A bare `<sectionId>` still resolves on the first page that has it. Tests: `doc-svg.test.ts`, `refs/render.test.ts`.
- Phase 2 left: the share warning listing embeds a person would see locked, and `range` targets.
- Web: the share dialog and "Used in" panel can call `used-in` now; `ResolvedRef.etag` is not sent as `If-None-Match` by the resolve (the preview url carries no etag: the browser revalidates by the response ETag).
- Remote origins (phase 3), `unreachable` is only the defect fallback today.

## Live follow (2026-12-07)

- Default mode is `"live"`: picker "Keep updated" ON (off = frozen `"card"`), `refOfLink` default, board paste, `zorel_board_embed` and the doc `embed` op when `mode` is absent. `card` keeps meaning "do not auto-refresh".
- Push: `artifact-service.ts` publishes `{ list: "artifacts", id, version }` on `changes` for writeVersion (also the live-room persistence path), restore, copy, rename, trash, untrash, remove and share changes. The payload has no content.
- The saved version lags the live room by `IDLE_MS` in `live/service.ts` (a trailing debounce, reset by every update). It was 30 s, now 3 s, so the preview follows an edit about 3 s after the person stops typing. Cost: a version row per pause of 3 s in history (full snapshot each).
- Client: `createRefStore(resolve, now, push)` subscribes ONCE to the shared `changes` stream (`state/resource.ts` `subscribe`), only while an embed is mounted; events for an id are coalesced 100 ms and only mounted `live` refs of that artifact are asked again (a call in flight gets one more ask afterwards). The 30 s poll runs only while the push is not trusted (a resolve failed; trusted again after the next success). `store.refresh(ref)` and the Refresh button (board selection bar `refreshEmbed`, `EmbedCard` actions) ask again at once; the board `EmbedStore` also drops the cached picture of that ref.
- Cost: no socket per embed. One edit = one `changes` item (a few bytes) to every client plus, per client showing a live embed of it, one batched `resolve` (a small JSON) and, when the etag changed, one preview fetch (cached by artifact, version, target, width on the server).
