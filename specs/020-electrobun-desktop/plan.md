# Implementation Plan: Desktop on Electrobun + the React app

**Branch**: `020-electrobun-desktop` | **Date**: 2026-11-16 | **Input**: owner decision (2026-11-16)

## Summary

Ship the desktop app as an **Electrobun v2 shell around the existing React app (`apps/web`)**, replacing both the
Electron shell (`apps/desktop`, ~530 MB idle) and the Rust/GPUI client (`apps/native`), which is abandoned. The React
app becomes the desktop UI and takes on **the design and features built in the native client** (inventory:
[native-to-web.md](../019-native-desktop/parity/native-to-web.md)). The engine (`apps/server`, Bun) is unchanged and
still runs as a child process.

Strangler, as with 019: `apps/native` and `crates/flow-canvas` are deleted only at cutover, with the owner's OK.
Electron was removed on 2026-11-16 (owner's call); its installer (`install.sh`) and signed releases return in Phase 4.

Why: GPUI's API is unstable (a weekly snapshot of one maintainer), its code is verbose (~50k lines for the client) and
its community small; the web app already holds the whole product and React's ecosystem covers what native hand-built
(graph canvas, code editor, terminal, accessible widgets). Electrobun keeps the shell small: system webview by default,
Bun as the main process (the engine's own runtime), typed RPC, an updater with small patches.

## Technical Context

**Shell**: Electrobun `2.0.x` pinned exactly (npm `electrobun@2`, its paired Hutch CLI fetched and verified per
project, no global install). Main process: Bun (the default runtime). Renderer: system webview — WKWebView (macOS),
WebView2 (Windows), WebKitGTK 4.1 (Linux); CEF only where Phase 0 shows the system webview can't carry the app.

**UI**: `apps/web` as it is (React 18/19, Vite, Tailwind, React Aria, tiptap, xterm, @pierre/diffs). New: `@xyflow/react`
(MIT) for the routine Flow view; CodeMirror 6 (already used for JSON args) for the Files editor.

**Engine**: unchanged. The shell starts it (dev: `bun apps/server/src/main.ts`; packaged: the compiled sidecar), hands
the per-launch secret on stdin, and opens `/api/login?t=<secret>`, which trades it for the session cookie (the webview
can't inject a header on every request as Electron does).

**Bridge**: `window.zorelDesktop` keeps its current shape (openAtLogin, notificationSettings, pickFolder, keepAwake,
appIcons, quit, servers, update) so web code doesn't change; it's implemented over Electrobun's typed RPC instead of
Electron's preload. New calls for what native added: places + device pairing (sign, session, code), open/reveal a file,
save/open dialogs.

**Storage**: none new. Places list and window state in the app data folder; device keys in the OS keychain
(`Bun.secrets`), as native did.

**Testing**: web unit tests (bun test) + the engine suite as today; shell RPC handlers unit-tested; a smoke run of the
packaged app per OS; visual checks with agent-desktop on macOS.

**Targets**: macOS 14+ (arm64, x64), Windows 10/11 x64, Linux x64 (WebKitGTK 4.1).

## Electrobun 2.0 APIs to use (docs v2.0.5, researched 2026-11-16)

| Need | API | Notes |
|---|---|---|
| Quit confirm / cleanup | `Electrobun.events.on("before-quit")`, `event.response = { allow: false }`; `Utils.quit()` | Handler is sync: not awaited. Cancel, finish async work, then quit again. `process.exit()` goes through the same cleanup |
| Tray (Windows/Linux) | `new Tray({ image: "views://…", template })`, `tray.setMenu([...])`, `tray.on("tray-clicked")` | Set the menu BEFORE listening (Linux AppIndicator needs it). Needed because `exitOnLastWindowClosed: false` |
| Reopen / last window | window `close` / `will-close` events; `BrowserWindow.getById(id)?.activate()` | Per-window close runs before the last-window logic |
| OS notifications | `Utils.showNotification({ title, subtitle, body, silent })` | Bridge it: the page's HTML5 Notification is not reliable in WKWebView/WebKitGTK. No click event documented, so "click → chat" needs a check |
| Files | `Utils.openFileDialog({ canChooseDirectory, allowedFileTypes, allowsMultipleSelection })`, `Utils.openPath`, `Utils.showItemInFolder`, `Utils.moveToTrash` | Covers pickFolder, open attachment in its app (5.16), reveal in Finder |
| Links | `Utils.openExternal(url)` | With `navigationRules` keeping the window on the engine origin |
| Dialogs | `Utils.showMessageBox({ type, buttons, defaultId, cancelId })` | Blocking native modal: use only where the page can't answer |
| Clipboard | `Utils.clipboardWriteText/ReadText/WriteImage/ReadImage` | Image copy from the image viewer |
| Updates | `Updater.getLocalInfo/checkForUpdate/downloadUpdate/updateInfo/applyUpdate` | Patches with full-download fallback; `applyUpdate` asks before-quit first. The dev channel never sees updates: test with a canary build |
| Deep links (pairing) | `app.urlSchemes: ["zorel"]` + `events.on("open-url")` | macOS only; the app must sit in /Applications. Windows/Linux: pass the code another way |
| Engine sidecar | `build.copy` (project-relative → Resources) + `PATHS.RESOURCES_FOLDER` at runtime | Replaces ZOREL_REPO in packaged builds |
| Signing | `build.mac: { codesign, notarize, createDmg }`, `icons: "*.icon" or .iconset` | Dev builds skip signing |
| Renderer per OS | `build.<os>.bundleCEF` + `defaultRenderer` | Phase 0 fallback: CEF on Linux only if WebKitGTK fails |
| Security | `sandbox: true` + restrictive `navigationRules` for any remote view; validate RPC payloads; no secrets in preloads | The engine page is trusted (same origin); the agents' browser stays out of the shell window |
| Not available | min window size, login item, app icons | Login item via OS (LaunchAgent plist / registry Run key / XDG autostart); min size enforced in the page layout |

## Phase 0 — Prototype and gate (1–2 days) · decides the whole plan

1. Electrobun window over the current `apps/web` served by the engine (dev and packaged), isolated `ZOREL_HOME`.
2. Measure with the same method as 019's research (`footprint`, Activity Monitor equivalents on Windows/Linux):
   idle memory of the shell + webview processes, after 1 h of use, cold start to first paint, installer size.
3. Walk the heavy screens in each webview: chat with streaming, terminal (xterm), diffs, the agents' browser panel,
   memory map canvas, long lists.
4. Tray, notifications, folder picker, updater round trip on a canary channel.

**Gate (all must hold, else stop and report)**:
- UI processes idle ≤ 50% of Electron's (≤ ~265 MB on macOS arm64), no growth trend over 1 h.
- No blocking WebKit/WebKitGTK defect on the screens above (a defect with a CSS/JS fix is not blocking).
- Updater and notifications work on macOS and Windows.

If only Linux fails: CEF on Linux, system webview elsewhere. If macOS/Windows fail: stay on Electron and rethink.

## Phase 1 — Shell parity with Electron (≈1 week)

New app `apps/desktop-next`, moved to `apps/desktop` on 2026-11-16 when the owner removed Electron:
- Engine lifecycle: spawn, secret on stdin, `ZOREL_PARENT_PID`, readiness, crash box with the log path, quit stops it.
- Window: hiddenInset title bar, traffic lights at (22, 15), min 960×600, glass/blur frame on macOS/Windows (13.3).
- Bridge over RPC with today's `zorelDesktop` API; context menu (text only); external links in the browser.
- App menu with Settings ⌘, and New chat ⌘N (13.4); tray on Windows/Linux only (13.5); single instance; open at
  login (hidden); keep awake on AC; dev tools toggle (13.8).
- Quit confirmation with "Don't ask again" (before-quit can cancel); OS notifications with click → chat (13.7).
- Updates: Electrobun updater (canary/stable), feeding the web's UpdateCard through the same bridge events.
- Dev loop: Vite HMR in the window (`dev:hmr`), engine on a fixed dev port as today.

## Phase 2 — Design foundation in the web app (≈1 week) · every later phase builds on it

From native-to-web §12 and §1: motion catalog (12.1), opaque floating standard (12.2), skeletons (12.3), mark loader
(12.4), pointer-following faces (12.5), segmented + quiet variant (12.6), overlay drawer (12.7), scale tokens (12.8),
scene inset (12.9), charts (12.10); the window strip over a floating card with page tabs in the strip, no subtitles,
page enter motion, paused notice, full-window layer (1.1–1.10). Keep the web's light theme, back/forward, offline
banner (Keep rows).

## Phase 3 — Features carried from native (≈3–4 weeks, in this order)

1. **Memory/Pending cleanup** (S): no Memories tab, no approval setting, no empty owner card (learning is kept at
   once with Undo, already on the engine).
2. **Routines** (L): New routine as a draft in the steps editor; delivery in the editor's last card; "Where it runs"
   (own / a chat / new each time); per-field errors, ids by name, path picker, extra channels, webhook address;
   **Flow view with @xyflow/react** (positions are the engine's x/y; connect = rewire, Delete = remove).
3. **Chat** (M each): live thinking, "Use another model" after a failure, Stop per live reply, composer tools under
   the box + the + menu, per-agent session drawer.
4. **Splash and first run** (M): the turning mark into the opening, faces landing on orbits, ready ripples.
5. **Sidebar** (L): live drag reorder, reorderable places, place picker in the foot, New project from a repository.
6. **Agents, agent page, project** (M) and **Home, Inbox, Usage, palette** (S each), per the inventory.
7. **Places and device pairing** (L, shell + web): one window swapping places with live connections, ⌘1…9; pairing
   by one-time code (P-256 key in the keychain, signed sessions renewed, signed approvals/answers, Forget); **Team and
   Phone settings** (people, invites, devices, QR pairing).
8. **Files editor with save** (L): CodeMirror 6 on the existing PUT endpoint.

## Phase 4 — Packaging, release and cutover (≈1 week)

Developer ID signing + notarization (macOS), Authenticode (Windows), AppImage/Flatpak (Linux); the compiled engine
sidecar, drizzle, playwright-core and the ONNX runtime bundled as today; release job builds Electrobun artefacts;
`install.sh` updated; an Electron build's updater moves users to the Electrobun build. Then, with the owner's OK:
delete `apps/native`, `crates/flow-canvas`, Electron `apps/desktop` and their scripts/CI; rewrite ARCHITECTURE D11/D20;
update `.agent/memory/desktop.md`.

## Risks

| Risk | Mitigation |
|---|---|
| Electrobun 2.x is young (UI layer experimental, docs inconsistent, Linux Flatpak "initial") | Pin exactly; use only the core (window, RPC, menus, tray, updater); Phase 0 gate; Electron stays until cutover |
| WebKit differences (macOS/Linux) vs Chromium the web was tested on | Phase 0 walk-through; fix with CSS/JS; CEF per OS as fallback |
| WebKitGTK performance on heavy screens | Measure in Phase 0; CEF on Linux if needed |
| Memory above the gate | Stop at Phase 0 (the plan exists to save memory as well as maintenance) |
| Porting native design touches every page | Phase 2 first, page by page behind the same tokens; visual checks per page |
| Places/pairing crypto in a new runtime | Port native's tested rules (net/link.rs) to WebCrypto in the shell; reuse the engine's verification tests |

## Out of scope

Rewriting the UI in another framework (SolidJS was weighed and set aside: 2.0 still RC, Kobalte 2 alpha, full rewrite
cost); changes to the engine beyond what these features already need; the mobile app (spec 021).

## Open questions for the owner

1. **Light theme**: the web app has one; native was dark-only ("no light theme yet"). Keep the web's light theme?
2. **Places**: adopt native's single window that swaps places (plan's assumption) instead of Electron's window per
   server?
3. **Phase 0 gate numbers**: is "≤ 50% of Electron's idle memory" the right bar?
