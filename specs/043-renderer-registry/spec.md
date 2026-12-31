# 043 Renderer registry (how Zorel shows content)

Status: draft, 2026-12-06. Not implemented. Owner ask (pt-BR): "validar o que precisamos melhorar e refinar" in how
Zorel renders content: reply bodies, code blocks, tables, files in the chat's Files panel, attachments, agent browser,
diffs, terminal. Built on a validation of our real code (Appendix C) and external research (ideas only, nothing taken
from any other product's code). Builds on 038 (the `artifacts` port).

## Goal

One small, owned way to decide *what a piece of content is* and *which viewer shows it*, shared by the chat (code
blocks in replies) and the Files panel / attachments. Phase 1 adds read-only previews (pictures, media, rendered
Markdown, csv/xlsx) and the read side of the "living document" contract; later phases add highlighting, pdf, diagrams.

## Rules

- Content kind is decided by a pure lookup table in `packages/contracts` (extension / mime / fence language → kind +
  limits). No chains of conditions; one table, one test file.
- Viewers are chosen by a second lookup table in `apps/web` (`kind → viewer`). Heavy viewers are lazy (`React.lazy`)
  behind `Suspense` with the shared `Loading` / `Failed` (apps/web/src/components/loaded.tsx) and `EmptyState`
  (packages/ui). Light viewers (text, markdown, image) load eagerly.
- Streaming: a viewer only ever receives a **closed** block (`splitBlocks` in screens/chat/model/blocks.ts already
  gives this). The open tail is always plain Markdown / plain code.
- Server owns the bytes: files are read by **real path** inside the chat's folder (symlinks resolved, then checked),
  with a size cap per kind. The page never gets a path outside the folder and never a stack trace.
- No raw HTML in Markdown (kept). HTML is only ever shown inside a sandboxed `srcdoc` iframe **without**
  `allow-same-origin`, with a CSP meta `default-src 'none'`; theme passed in as CSS variables. Not in phase 1.
- Remote resources (pictures, fonts, scripts) stay off by default; a picture in a reply shows its alt text (current rule).
- Owned document models: Zorel Docs = Markdown source + sidecar; Zorel Sheets = our own model. Viewers read an
  artifact version through `ArtifactStore`; nothing mutates in phase 1. Not used: Univer Pro, Handsontable,
  HyperFormula, AG Grid Enterprise, SuperDoc (AGPL), Liveblocks server.
- Cross-platform: macOS (WKWebView), Windows (WebView2), Linux (WebKitGTK). Every path parser has tests for `/`, `\`,
  drive letters and UNC.
- Restrained UI, tokens only, kebab-case files, no AI icons. Comments in English; UI strings in pt-BR/en via
  `packages/i18n`.

## What exists (validated 2026-12-06)

| Area | Today | Where |
|---|---|---|
| Reply Markdown | react-markdown + remark-gfm, no raw HTML, blocks memoised, only tail re-read | screens/chat/markdown.tsx:162-180, model/blocks.ts:16-45 |
| Links | only `http(s):`/`mailto:` open (`SAFE_LINK`), `#/chat/<id>` → task chip, rest = text | markdown.tsx:33,72-91 |
| Pictures in replies | alt text only | markdown.tsx:153 |
| Code block | language label + copy; no highlight, no wrap toggle | markdown.tsx:95-120 |
| Tables | `.chat-table` wrapper with `overflow-x: auto` | markdown.tsx:154-158, chat.css:169-171 |
| Attachments | raster pictures as thumb + dialog viewer (blob URL via Tauri `engine_download`), other files = chip that opens the OS app | rows/attachments.tsx, screens/chat/attachments.ts |
| Files panel | text editor (textarea) only; binary or > 1 MB = cannot show; Open in app | panels/files.tsx:7,424-488 |
| Server read | `readText` 1 MB cap, NUL sniff in first 8000 bytes; `rawPath` 10 MB for raster pictures (phone) with CSP `sandbox` | fs-ops.ts:85-103, file-routes.ts:44-70 |
| Picture types | `PICTURE_TYPES` table (png/jpg/gif/webp) | packages/contracts/src/files.ts:3 |
| Path guard | `inside(root, path)`: lexical `resolve` + `relative` check | fs-ops.ts:10-15 |
| Terminal path links | xterm link provider, `/`-only regex | screens/terminal/links.ts:15 |
| Diffs | own diff + Changes panel (ahead of what we need) | panels/diff.ts, panels/changes.tsx |
| Transcript | virtualised (LegendList) | transcript.tsx |
| Desktop CSP | `"csp": null` | apps/desktop/src-tauri/tauri.conf.json:25 |

## Design

### 1. `content-kind` (packages/contracts/src/content-kind.ts, pure)

Grows out of `files.ts` (`PICTURE_TYPES` moves in; `pictureTypeOf` stays as a thin alias so the phone keeps working).

```ts
type ContentKind = "text" | "code" | "markdown" | "image" | "audio" | "video" | "pdf" | "csv" | "sheet" | "html" | "mermaid" | "math" | "unsupported"
interface KindRule { kind: ContentKind; mime: string; maxBytes: number }
const BY_EXTENSION: Readonly<Record<string, KindRule>>   // ".md" → markdown, ".xlsx" → sheet, ".ts" → code ...
const BY_MIME: Readonly<Record<string, ContentKind>>      // fallback when the extension is unknown
const BY_FENCE: Readonly<Record<string, ContentKind>>     // "mermaid" → mermaid, "math"/"latex" → math, "csv" → csv, "html" → html
kindOfFile(name: string, mime?: string, size?: number): { kind; rule; tooLarge: boolean }
kindOfFence(language: string | undefined): ContentKind     // unknown → "code"
```

- Extension wins over mime (a server mime may lie); unknown extension → mime → `text` if the server said text, else
  `unsupported`. Name split on both `/` and `\` (Windows paths), dotfiles have no extension (as `pictureTypeOf`).
- `svg` is `unsupported` for inline viewing (can run script) until a sandboxed viewer exists; Open in app still works.
- Used by: server (which raw types it serves, caps), web Files panel and attachments, mobile.

### 2. `viewer-registry` (apps/web/src/components/viewers/viewer-registry.ts)

```ts
const VIEWERS: Readonly<Record<ContentKind, ViewerEntry | undefined>> = {
  text: { view: TextViewer }, code: { view: TextViewer }, markdown: { view: MarkdownViewer }, image: { view: ImageViewer },
  audio: { view: MediaViewer }, video: { view: MediaViewer }, csv: { view: lazy(() => import("./sheet-viewer")) },
  sheet: { view: lazy(() => import("./sheet-viewer")) }, pdf: undefined /* phase 4 */, ...
}
```

`<ContentView source={...} kind={...} />` looks the entry up; no entry → `EmptyState` ("Can't show this here" +
Open in app). Lazy entries sit in `Suspense fallback={<Loading/>}` and an error boundary rendering `<Failed onRetry/>`;
a failed dynamic import is retried on the next mount (the module promise is not kept on failure).

Two entry points share the table:
- chat code block: `kindOfFence(language)` → a preview viewer only for `closed` blocks, behind a Preview / Code toggle
  (Code is the default until the viewer is proven; phases 5-6).
- Files panel and attachment dialog: `kindOfFile(name, mime, size)`.

### 3. Server reads

- New `realInside(root, path)` in fs-ops.ts: `realpathSync(root)` and `realpathSync(target)` (or of its parent for a
  file that does not exist yet), then the same `relative` check. Every reader/writer (`readText`, `rawPath`,
  `writeText`, open/reveal, fs ops) uses it. Fixes Finding F1.
- `GET /api/chats/:id/file/raw` serves every kind whose rule allows raw bytes (image, audio, video, pdf), type from the
  table, cap from the table, headers as today (`nosniff`, CSP `sandbox; default-src 'none'`). Range requests for media.
- `GET /api/chats/:id/file/sheet?path=` (phase 2): parses csv/xlsx **on the server** into our `SheetSnapshot`
  (below) with caps; the webview never loads a spreadsheet parser. Errors map to `BadRequest` / a typed
  `PreviewFailed`; details only in the server log.
- Desktop and phone both use these routes. The Tauri asset protocol stays off (no dynamic fs scope to keep in sync with
  chat folders; one guard on the server instead).

### 4. Living document read contract (phase 2, read-only)

```ts
interface ArtifactStore {
  // A versioned, read-only view of a document the chat owns; `version` changes when the source changes.
  read(ref: ArtifactRef): Effect<ArtifactSnapshot, ArtifactNotFound | ArtifactTooLarge>
}
type ArtifactRef = { chatId: string; path: string }
type ArtifactSnapshot =
  | { kind: "sheet"; version: string; sheets: SheetSnapshot[] }
  | { kind: "doc"; version: string; markdown: string; sidecar: unknown | null }
interface SheetSnapshot { name: string; rows: (string | number | boolean | null)[][]; truncated: { rows: boolean; cols: boolean }; formats?: ... }
```

Phase 2 implements a file-backed `ArtifactStore` (version = size + mtime hash). Writing, CRDT and collaboration are
later specs behind the same interface. Values are shown formatted (dates and numbers by the cell's format, through the
parser's formatter), formulas show their cached value; no formula engine.

### 5. Data limits (named constants in content-kind.ts)

| Kind | Cap | Over the cap |
|---|---|---|
| text / code / markdown | 1 MB read (today's `MAX_VIEW_BYTES`) | EmptyState + Open in app |
| highlighting | off above 200 KB or any line > 5,000 chars | plain text, small "Highlighting off: file is large" line |
| image | 20 MB raw, raster only | chip / Open in app |
| audio / video | 200 MB, streamed with Range | Open in app |
| pdf | 50 MB | Open in app |
| csv / xlsx | 20 MB file, 2,000 rows x 100 cols shown, 10 sheets | "Showing first N rows" line |
| chat code-fence preview | 100 KB source | Code view only |
| mermaid source | 50 KB (also `maxTextSize`) | Code view only |
| reply text | collapse above 20,000 chars to the first ~3,000 + Show all | — |

### 6. i18n

New keys in `packages/i18n` (en + pt-BR): `viewer.*` (cannotShow, tooLarge, truncatedRows {shown}{total},
highlightOff, preview, code, wrap, openInApp, loadFailed), `sheet.*` (sheetTabs, emptySheet). Reuse `common.copy`,
`common.copied`, `common.loading`, `common.loadFailed`.

### 7. Security model

| Surface | Control |
|---|---|
| Agent Markdown | no raw HTML (no rehype-raw); react-markdown's default URL filter + our `SAFE_LINK`; `javascript:`, `file:`, `data:`, `tel:` render as text |
| Local file links (phase 5) | parsed client-side, opened only through the server (`realInside`), never as `file:` URLs |
| Files and attachments | server reads by real path, caps per kind, `nosniff`, CSP `sandbox` on raw bytes, SVG never inline |
| Spreadsheets | parsed on the server with caps (cells, sheets, bytes, zip entries); parser pinned to a version without known advisories |
| Diagrams / math (phase 6) | mermaid `securityLevel: "strict"` rendered to an SVG string shown as `<img src="data:image/svg+xml...">` (no live SVG, no script); KaTeX `trust: false`, `maxExpand` default, `strict: "warn"` |
| HTML previews (phase 6, owner question) | `iframe srcdoc`, `sandbox="allow-scripts"` at most (never `allow-same-origin`), meta CSP `default-src 'none'; style-src 'unsafe-inline'; img-src data:`, links go through the shell opener with `SAFE_LINK`; requires a desktop CSP first (Finding F2) |
| PDF (phase 4) | pdf.js with `isEvalSupported: false`, version ≥ 6.2.108 |

### 8. Accessibility

- Scrollable code blocks and tables are focusable (`tabIndex={0}`, `role="region"`, `aria-label` with the language or
  "Table") so keyboard users can scroll them (Finding F4).
- Copy result announced in a polite live region, not only by changing the button's label.
- Preview / Code toggle and Wrap are real toggle buttons (`aria-pressed`). Sheet grid uses `role="grid"` with row/col
  headers; media keep native controls; pictures use the file name as alt.

## Tests per layer

- contracts: `content-kind.test.ts` table tests (every extension, mime fallback, fence names, case, dotfiles,
  `\` and `/` names, caps → `tooLarge`). `bun test`.
- server: `realInside` with a symlink pointing outside the folder (must throw) and inside (allowed), on all OSes
  (Windows: junction + drive-letter case); raw route per kind (type, 415 for svg, 404 outside, cap); sheet route with
  fixtures (csv with quoted newlines + BOM, xlsx with dates, merged cells, 3 sheets, an oversized file, a zip bomb-like
  file). `bun test`.
- web: viewer fixtures per kind (vitest + testing-library): lookup table → right viewer, Suspense fallback, Failed on a
  rejected import, EmptyState for unsupported; code block never previews an open block; a11y attributes.
- path parser (phase 5): one shared `paths-in-text` parser for terminal and replies, tests for POSIX, `~`, `C:\`,
  `C:/`, UNC `\\server\share`, `file://` URLs, trailing `:line:col`.
- Gates every phase: `bun check -p <tsconfig>` (never tsc) for each touched package, `bun test`, vitest in apps/web.

## Plan (ordered; each phase sized for one agent)

0. **Fixes first** (server + web, small): F1 `realInside` everywhere (fs-ops.ts) with symlink tests; F3 reference
   links / footnotes across blocks; F4 focusable scroll regions; F9 fence close rule. Gate: tests above for those.
   **Done 2026-12-06**: F1 (inside() checks text + real path; entry ops act on the link; reads/writes open the real
   path once with O_NOFOLLOW/O_NONBLOCK and use the descriptor; SECRET_PATHS refused), F3, F4, F9. F8 left: no shared
   toast/notice component exists yet.
1. **Kinds + Files panel previews**: `content-kind.ts` + tests; raw route generalised (image, audio, video); readFile
   returns `kind`; `viewer-registry` with text (current editor), markdown (rendered / raw toggle), image, media,
   unsupported/too-large EmptyState; attachment dialog uses the same registry; web `isImage` replaced by the table
   (F5). Gate: contract + server + viewer tests.
2. **Sheets read-only + ArtifactStore read**: file-backed `ArtifactStore`, server sheet route (SheetJS CE 0.20.3 from
   cdn.sheetjs.com for xlsx, csv via the same library's csv reader so one parser handles both), virtualised read-only
   grid with sheet tabs and "first N rows". Gate: fixtures incl. oversized and malformed files.
3. **Highlighting**: Shiki fine-grained core + JavaScript regex engine, grammars lazy per language, one singleton,
   run-id cancellation, caps; used by chat code blocks (closed blocks only) and the text viewer (read view); wrap
   toggle. Gate: bundle check (no grammar in the main chunk), WebKitGTK smoke test, fallback to plain text on failure.
4. **PDF**: pdf.js (lazy, worker bundled locally, `isEvalSupported: false`), page list virtualised. Gate: fixture pdf
   on all three webviews.
5. **Chat refinements**: local file links in replies → open in the Files panel (shared path parser with the terminal,
   fixes F6), long-reply collapse, hide a half-typed `**`/`_`/`` ` `` at the streaming tail, Blob URL release (F7).
6. **Code-fence previews**: mermaid first (lazy, strict, as image), then KaTeX (inline + ```math), then — only if the
   owner agrees — sandboxed HTML preview after setting a desktop CSP (F2).

## Defaults chosen (owner may flip)

| # | Default | Flip |
|---|---|---|
| D1 | Spreadsheets parsed on the server, webview gets an owned snapshot | parse in a web worker |
| D2 | Raw bytes via the server route; Tauri asset protocol stays off | asset protocol with a per-chat scope |
| D3 | Shiki (JS engine) for highlighting | highlight.js (smaller, less accurate) |
| D4 | pdf.js for PDFs on every OS | native iframe on macOS/Windows, pdf.js only on Linux |
| D5 | csv through SheetJS (one parser) | papaparse 5.7.1 (MIT) |
| D6 | Code view is the default in fence previews; Preview is one click | Preview first |
| D7 | Caps as in the limits table | — |
| D8 | ExcelJS not added (export is a later spec) | add ExcelJS for styled export |

## Risks

- Shiki's JS regex engine relies on modern RegExp features; older WebKitGTK builds may reject some grammars → per-
  grammar failure falls back to plain text; smoke test on Linux (not verified here).
- SheetJS CE is distributed from its own CDN, not npm (npm `xlsx` 0.18.5 has unfixed advisories): pin the tarball URL
  and its integrity hash in package.json; Renovate will not see updates, so a memory note must say who checks.
- Large media through the server route: needs Range support to avoid loading 200 MB into memory.
- Setting a desktop CSP (F2) can break existing features (engine URLs, inline styles); do it as its own step with QA.

## Appendix A. Library decisions (checked 2026-12-06: npm registry, OSV, Context7 for Shiki and Mermaid)

| Need | Pick | Version | License | Last release | Advisories (OSV) | Reason |
|---|---|---|---|---|---|---|
| Highlight | shiki (+ @shikijs/langs, @shikijs/themes) | 4.6.0 | MIT | 2026-11-02 | none | fine-grained `shiki/core` + `createJavaScriptRegexEngine` (no WASM), grammars as dynamic imports (Context7, best-performance guide) |
| Highlight (alt) | highlight.js | 11.12.0 | BSD-3-Clause | 2026-08-12 | old (≤10.4.1, fixed) | smaller, weaker grammars |
| Math | katex | 0.19.1 | MIT | 2026-10-23 | GHSA-238p-pmpm-9mq7 fixed 0.18.2 (others older, fixed) | use ≥0.19.1, `trust: false` |
| Diagrams | mermaid | 12.4.1 | MIT | 2026-12-01 | latest GHSA-rhh3-jpg6-66xh (radar DoS) fixed 11.16.1; GHSA-xcj9-5m2h-648r fixed 10.9.6 | `securityLevel: "strict"` (default) sanitises the SVG with DOMPurify internally; `startOnLoad: false`, `mermaid.render` → string; heavy, lazy only |
| Spreadsheet | SheetJS CE from cdn.sheetjs.com | 0.20.3 (tarball reachable, HTTP 200) | Apache-2.0 | not verified (CDN has no registry metadata) | npm `xlsx` 0.18.5: GHSA-4r6h-8v6p-xvw6 (prototype pollution) and GHSA-5pgg-2g8v-p4x9 (ReDoS) unfixed on npm; fixed in CDN builds | never install npm `xlsx`; whether a CDN release newer than 0.20.3 exists was not verified |
| Spreadsheet (alt) | exceljs | 4.4.0 | MIT | 2023-10-19 | old XSS (fixed 1.6.0) | no release for 3 years: not for reading; maybe export later |
| CSV (alt) | papaparse | 5.7.1 | MIT | 2026-11-11 | old ReDoS fixed 5.2.0 | only if D5 flips |
| Sanitiser | dompurify | 3.5.1 | MPL-2.0 OR Apache-2.0 | 2026-12-02 | many, latest fixed 3.4.9; GHSA-x4vx-rjvf-j5p4 (IN_PLACE mode) no fixed version listed | not needed now (no raw HTML path); if ever used: ≥3.5.1, never `IN_PLACE` |
| PDF | pdfjs-dist | 6.5.438 | Apache-2.0 | 2026-11-01 | GHSA-hq66-cqwq-w95j fixed 6.2.108 | same behaviour on all webviews; WebKitGTK has no built-in PDF viewer (from knowledge, not tested here); WebView2/WKWebView native embedding differs per OS |
| Media / images | none (native `<img>`, `<audio>`, `<video>`) | — | — | — | — | served by our route |

Not verified: Shiki JS engine on WebKitGTK; native PDF embedding behaviour per webview; newest SheetJS CDN release.

## Appendix B. Verdict on the research ideas

| Idea | Verdict | Evidence |
|---|---|---|
| 1 Shared pure kind table | Now (phase 1) | seed exists (contracts/files.ts:3) but web has its own regex (attachments.ts:9) and they disagree (F5) |
| 2 Files panel viewer switch | Now (phase 1) | panel is a textarea only; pictures/pdf/any binary = cannot show (files.tsx:7,113) |
| 3 Code-fence previews (closed only) | Later (phase 6) | no user pain reported; `splitBlocks` already gives closed blocks |
| 4 Lazy heavy viewers | Now, with the registry | no heavy renderer yet; rule needed before the first one lands |
| 5 Named caps + truncated line | Now | caps scattered (fs-ops.ts:86,97), no visible "too large" reason in the panel |
| 6 HTML preview sandbox | Built 2026-12-31 (web, phone) | runs in `page-frame.html` with its own policy, no network at all; the desktop app keeps the script-less preview |
| 7 Async highlight with caps | Later (phase 3) | ponytail note files.tsx:7; chat code plain (markdown.tsx:95) |
| 8 Remote images opt-in | Owner question | alt-only is a deliberate rule (markdown.tsx:4,153) |
| 9 Local file links → panel | Later (phase 5) | links only http/mailto (markdown.tsx:33); terminal parser `/`-only (F6) |
| 10 xlsx/csv read-only on owned model | Now (phase 2) | planned product phase 1; nothing exists |
| Hide half-typed emphasis at tail | Later (phase 5) | cosmetic flicker, tail only |
| Long-reply collapse | Later (phase 5) | virtualised list limits cost; readability only |
| Mermaid as image | Later (phase 6) | part of 3 |
| Wrap toggle | Later (phase 3) | `overflow-x: auto` works today (chat.css:168) |
| Chart fence | Not needed | low value vs cost |
| Agent HTML page with app bridge | Not needed | large attack surface |
| Many UI-block types | Not needed | asked-card covers today's needs; restrained UI |

## Appendix C. Findings (confirmed in code; candidates for fixes)

- **F1 (high, security)** fs-ops.ts:10-15 `inside()` is lexical (`resolve` + `relative`), no `realpath`. A symlink in
  the chat folder pointing outside (an agent can create one with a shell command) is followed by `readText`
  (fs-ops.ts:87-93, Files panel), `rawPath` (:98-103, phone picture route) and **`writeText` (:107-114), which writes
  through the link to a file outside the folder**. Also the open/reveal ops. Fix: `realInside` (Design §3).
- **F2 (medium, defence in depth)** apps/desktop/src-tauri/tauri.conf.json:25 `"csp": null`: the desktop webview has
  no CSP. Today Markdown never renders raw HTML, so no known exploit, but any future HTML/SVG path would run with full
  page and IPC access.
- **F3 (low, visible)** markdown.tsx:162-180 + blocks.ts: each block is parsed alone, so reference-style links
  (`[x][1]` … `[1]: https://…` in a later block) and GFM footnotes show as literal text.
- **F4 (low, a11y)** chat.css:168-169 / markdown.tsx:117,155: horizontally scrollable code blocks and tables are not
  focusable, so keyboard users cannot scroll them (WCAG 2.1.1).
- **F5 (low)** screens/chat/attachments.ts:9 `isImage` allows bmp/avif; contracts/files.ts:3 does not: two lists for
  the same question.
- **F6 (low, cross-platform)** screens/terminal/links.ts:15 path regex only knows `/`: Windows paths (`C:\x\y.ts`,
  `src\a.ts`) printed in the terminal are not clickable.
- **F7 (low, memory)** screens/chat/attachments.ts:12-24 blob URLs are cached forever and never revoked; a long session
  with many pictures keeps them all in memory.
- **F8 (low)** markdown.tsx:91-94 a failed copy only logs to the console; the person gets no feedback.
- **F9 (low)** blocks.ts:6,22 a fence closes on any line starting with the same 3 marker chars, including one with an
  info string (```` ```python ````) or a longer opener (```` ```` ````), so a fence shown inside a fence splits the block.
- Audited OK: no rehype-raw; `javascript:`/`file:`/`data:`/`tel:` links render as text (markdown.tsx:85); `img` never
  loads its source; raw picture route refuses SVG and sends `nosniff` + sandbox CSP (file-routes.ts:44-70); Windows
  drive-change escapes are caught by `isAbsolute(rel)` (fs-ops.ts:13).

## Owner decisions (2026-12-06: the owner said "aplique o recomendado")

1. Remote pictures in replies: alt text stays the default (no request leaves the machine); each picture gets an explicit
   per-picture "Load picture from <host>" button (privacy: tracking pixels). Loading is the person's act, one picture at
   a time, never remembered. Phase 5 (links and pictures) owns it; the alt-only rule in markdown.tsx stays until then.
2. HTML previews of agent code: YES, as the last step of phase 6, only after the desktop CSP (F2) is set and QA'd as its
   own step; sandboxed srcdoc iframe, never allow-same-origin, strict meta CSP, links through the shell opener.
3. Mermaid and math: YES, phase 6 (mermaid first, then KaTeX), lazy, strict, as in the security table.

## Adoption notes (review of a second reference implementation, 2026-12-06; ideas reimplemented, no code copied)

Ordered by phase; each phase agent reads this section. None of it needs a NOTICE entry because no code is copied.

- Phase 0 (F1): real paths with `realpathSync.native` (on-disk casing), open once with `O_NOFOLLOW`/`O_NONBLOCK` and `fstat`
  the descriptor (regular file only), operate on the descriptor, reuse `SECRET_PATHS` from engines/fs-scope.ts.
- Phase 1: the raw-bytes route handles Range requests (206), 416 for unsatisfiable ranges, HEAD and empty files, always
  sends `nosniff` + CSP `sandbox`, reads from the already verified descriptor; text/markdown viewer keeps a rendered/raw
  toggle and a cancel flag so a slow read cannot paint over a newer file. SVG is never shown as an image kind by
  extension alone: only as `<img>` through the raw route, never inline.
- Phase 2: before handing a zip-based file (xlsx) to the parser, read the zip central directory and refuse when the
  entry count, uncompressed size or compression ratio exceed caps (zip-bomb guard); cap rows AND columns; strip a BOM
  from csv; virtualize rows.
- Phase 5: local-file links in replies: a remark plugin turns absolute paths, `~`, `C:\`, UNC and `path:line:col` into
  links with a private scheme resolved by the server; a bare file name inherits the folder named just before it; the
  server resolves by real path, always refuses secret folders, and the link carries a signature bound to the file
  identity (device + inode, or the platform equivalent) so a swapped target is refused; right-click: reveal in the file
  manager (local) or download (remote server). Optional: a lightbox for pictures cited in one message (zoom, arrows, Esc).
  The path parser must be shared with the terminal's link detection (F6) and tested on all three OS path styles.
- Phase 6: HTML preview sandbox in both places at once (response header and iframe attribute), with our stricter meta CSP
  (`default-src 'none'`); the desktop CSP (F2) is set first.
- Not adopted: a throttled full re-parse of the message on every streaming tick (ours is per closed block), PDF through
  the engine's built-in viewer (absent in WebKitGTK: pdf.js stays), spreadsheets or docx shown as plain text, a duplicated
  extension table, a chained switch for viewers.
- Possible later: "copy reply as Markdown" shown only when the reply is finished; docx text extraction behind the same
  zip guard (separate spec).
