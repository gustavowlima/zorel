# Backend for the phone's work panel: what is missing

Date: 2026-11-17. Origin: the phone prototype on the design canvas (`Navegador` and `Painel` frames), checked against
`packages/contracts` and `apps/server`. This extends the "Waits on the Back-end" list in `plan.md`.

Status legend: **implemented** = contract, server, test and the phone's use landed; **partial** = something is still
missing and the reason is written next to it.

| # | Item | Status |
|---|---|---|
| 1 | Browser viewport: the phone's size | implemented (while the holder chose it) |
| 2 | Explicit "Assumir" and the control timer | implemented |
| 3 | Browser navigation state | implemented |
| 4 | Which file and line the agent is editing | implemented for ACP and Claude; Codex gives no line |
| 5 | Git gaps: branches, checkout, commit files, conflicts | implemented |
| 6 | Smaller items: commands list, raw pictures, terminals | implemented (terminals already existed) |

## 1. Browser viewport: the phone's size (implemented)

- Contract: `PanelFrame` `{ t: "viewport", size: "phone" | "desktop" }`; `PanelMessage` `state` has
  `viewport: "phone" | "desktop"` (`packages/contracts/src/browser.ts`).
- Server: `Browsers.takeViewport` / `releaseViewport` (`apps/server/src/browser.ts`). Only the holder of control may take the phone's size
  (`Take control first.` otherwise), and the size is held on the lease (`holder.phone`), so a renewal keeps it. The size is applied to every tab with `page.setViewportSize`, and a tab opened
  while the phone's size is on gets it too (`adopt`).
- Back to the computer's size when control ends, whether it was handed back or the lease ran out (`setControl`). So the
  agent always acts at 1280×800, the size its coordinates are mapped with.
- Previews are captured at the page's current size (`page.viewportSize()`), not the fixed one.
- Phone: "Ver como celular" / "Ver como computador" in the control's "Mais" sheet (`browser-view.tsx`).
- Checked: a real Chrome changes `innerWidth` to 390 and back to 1280 with `setViewportSize`. The server's logic is
  tested with a stand-in page (`browser.test.ts`, "viewport: a phone's size only for the holder of control").

## 2. Explicit "Assumir" and the control timer (implemented)

- `PanelFrame` `{ t: "take" }` starts control without input. The phone sends it once the signed socket opens.
- `PanelMessage` `state` has `leaseEndsAt: number | null`. The phone shows "N:NN até {agente} retomar" from it
  (`leaseLeft` in `browser.ts`, tested). The clock ticks once a second, only while the phone is in control.

## 3. Browser navigation state (implemented)

- `BrowserTab` has `canGoBack`, `canGoForward` (CDP `Page.getNavigationHistory`) and `loading` (per tab, from
  `Page.frameStartedLoading` / `frameStoppedLoading`; a state message only when a tab flips idle↔loading).
- The phone's back and forward are off when the server says there is no page that way; a spinner shows while loading.

## 4. Which file and line the agent is editing (implemented, with one gap)

- `WorkStep` has `files` (already there) and `line: number`, optional (`WorkStep` in `packages/contracts/src/index.ts`, re-exported by
  `events.ts`). Stored in the `steps` table (`line integer`, migration
  `20261117233334_step_line`); `toStep` leaves it out when unknown, rather than sending `null`.
- Filled by:
  - ACP: the first tool location that has a `line` (`lineOfLocations`, `apps/server/src/engines/acp.ts`).
  - Claude SDK: an `Edit`'s line is where its old text starts in the file as it is before the edit (`editLine`,
    `apps/server/src/engines/claude-sdk.ts`). Logged and left out when the file can't be read.
  - Codex: no line. Its file changes carry paths only; reading a line out of its diff text is not verified.
- Phone: a live edit step reads "Edit a.ts · line 42" (`liveTitle` in `view.ts`, tested).
- Tests: `db.test.ts` (a line round-trips, an absent one is absent), `claude-sdk.test.ts` (`editLine`),
  `acp.test.ts` (`lineOfLocations`).

## 5. Git gaps (implemented)

- Branches: `GET /api/chats/:id/git/branches` returns `{ name, current }[]`.
- Checkout: `POST /api/chats/:id/git/checkout` with `{ name }`. Capability `decide`. Git refuses when uncommitted
  changes would be lost, and that refusal reaches the phone as git's own message.
- Files of a commit: `GET /api/chats/:id/git/commits/:sha/files` returns `{ path, status }[]`.
- Conflicts: `GitStatus.conflicts: string[]`.
- Phone: Work › Git lists branches and switches (signed, with the lock), lists a commit's files when tapped, and shows
  the conflicts in a card with "Ask {agent} to resolve".
- Test: `git.test.ts` runs them in a real repository.

## 6. Smaller items (implemented)

- Commands the agents ran: `GET /api/chats/:id/runs` returns the chat's `run` steps, oldest first (the `runs` RPC that
  existed had no client and was removed). The phone's terminal screen lists them under the shells ("Comandos que os agentes rodaram").
  Test: `main.test.ts` (a new chat has none; a missing chat is 404).
- Pictures in the chat's folder: `GET /api/chats/:id/file/raw?path=` sends a raster picture's own bytes (png, jpg,
  gif, webp), with `nosniff` and the attachments' sandbox policy. SVG and any other type are refused with 415 (an SVG
  can run script); a path out of the folder, a missing file or no session is 404 or refused. The phone's Work › Files
  reader shows them zoomable, with the bearer in the image request's own headers (`pictureSource`).
  Test: `main.test.ts` ("a chat's pictures").
- Terminal session list per chat: already existed (`GET /api/chats/:id/terminals`), used by the phone's terminal screen.

## Acceptance

- Each item comes with a contract change in `packages/contracts`, a server test (`bun test apps/server`), and the
  regenerated `packages/contracts/schema/wire.json`.
- The phone consumes only `packages/contracts` (FR-007 in `spec.md`), so no hand-written types.
- Browser behaviour that needs a live page (lease timing, navigation flags, the viewport on a real page) is checked by
  hand or by the stand-in tests above; the test suite itself starts no browser.
