# Implementation Plan: The Zorel Phone App

**Branch**: `feat/mobile-app` (spec folder `021-mobile-app`, was `018-mobile-app`) | **Date**: 2026-11-11 | **Spec**: [spec.md](spec.md) | **Research**: [research.md](research.md)

## Summary

A new workspace app, `apps/mobile` (Expo SDK 58, Expo Router, TypeScript), that reuses `packages/contracts` and
`packages/i18n` and talks to one Zorel server with the protocol spec 014 already built. Five milestones, each testable
on its own; M1–M3 run in Expo Go (no native code of ours), M4–M5 need development builds.

1. **M1 — Pair and list** (US1, US2): pairing screen, device key, sessions, chats list with live state. **Built.**
2. **M2 — A chat, live** (US3): messages, streaming reply, steps, composer, Stop; reconnect on foreground.
3. **M3 — Pending** (US4): open approvals across chats, approve/decline signed by the device key after biometrics.
4. **M4 — Push** (US5): the relay, push registration, a content-free notification that opens Pending.
5. **M5 — Hardware key and release**: Secure Enclave / Keystore module, migration from the software key, EAS builds,
   tree-shaken production bundle, TestFlight / internal testing.

## Technical Context

- **Language/Version**: TypeScript (repo's TS 7), React 19.3, React Native 0.88 on Hermes, New Architecture.
- **Framework**: Expo SDK 58 (`expo@58.0.20`), Expo Router 58 (routes in `apps/mobile/src/app`).
- **Shared code**: `@zorel/contracts` (Schema, HttpApi, ZorelRpc) and `@zorel/i18n` (`t`, formatters), unchanged
  except new `mobile.*` strings in en and pt-BR.
- **Storage**: `expo-secure-store` (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`) for the pairing; the session in memory.
- **Testing**: `bun test apps/mobile` for the protocol (pure TypeScript, against the server's own crypto functions);
  the screens are checked by running them in Expo Go on an iOS simulator against a local server in server mode.
  No Jest / `jest-expo`: the logic worth testing is not in components.
- **Constraints**: no change to `apps/desktop`; no server change needed for M1–M3 (spec 014 built the routes).

## Dependencies (M1) and why each one

| Package | Why it's needed | Not something already here because |
|---|---|---|
| `expo@58.0.20` | The SDK: native runtime, modules, CLI, Metro config | — |
| `react-native@0.88.1` | SDK 58's React Native | — |
| `react@^19.3.0` | Resolves to the 19.3.1 the web already uses: one copy in the workspace | — |
| `expo-router@58.0.28` + `react-native-screens@4.30.1` + `react-native-safe-area-context@5.10.1` + `expo-linking@58.0.15` + `expo-constants@58.0.14` | File-based native stacks; the other four are its required peers | React Native has no navigation of its own |
| `expo-secure-store@58.0.2` | The OS keychain for the pairing and key (FR-003) | AsyncStorage is not encrypted |
| `expo-camera@58.0.14` | Scanning the pairing QR | No QR reader in React Native |
| `expo-crypto@58.0.7` | Random bytes for the key seed and nonces | Hermes has no `crypto.getRandomValues` |
| `@noble/curves@2.4.0` + `@noble/hashes@2.4.0` | P-256 ECDSA and SHA-256 (pairing check, signed sessions) | Hermes has no `crypto.subtle`; `expo-crypto` has no ECDSA (research.md) |
| `effect@4.1.2`, `@zorel/contracts`, `@zorel/i18n` | Same client stack and catalogs as the web | Already in the workspace |
| `@types/react` (dev) | Types | — |

Deliberately not added: `@react-navigation/*` (Expo Router re-exports it), a state library (`@effect/atom-react` is
an option for M2 when a chat has many atoms; M1 has two lists), `expo-localization` (Hermes' `Intl` gives the locale),
`jest-expo`.

## Structure (M1)

```text
apps/mobile/
  app.json                 Expo config: name, scheme, bundle ids, plugins (router, secure store, camera text)
  package.json             pinned versions (above); "main": "expo-router/entry"
  tsconfig.json            extends the repo base; includes contracts and i18n like the web
  src/app/_layout.tsx      theme (light/dark), Stack; gives packages/i18n the phone's locale
  src/app/index.tsx        chats list + live state; "this phone was removed"; unpair
  src/app/pair.tsx         address + code typed (name when it's an invite) or a QR scanned, phone name, claim
  src/pairing.ts           the protocol: address/code/QR validation, GET /api/server, key, claim with the
                           server-signature check, signed sessions; answers decoded with Effect Schema
  src/pairing.test.ts      against the server's real serverRoutes (guard + devices.ts) on a temp database
  src/server.ts            session cache, HttpApiClient (bearer), effect/rpc over RN WebSocket (bearer on handshake)
  src/device-store.ts      expo-secure-store
  src/ui.tsx               main button (solid or plain), centered message
```

## M1 as built (2026-11-11)

- Typecheck: `tsc -p apps/mobile` clean (`lib: ES2023 + DOM` because `packages/i18n` reads `localStorage`/`navigator`
  through `globalThis`).
- Tests: `bun test apps/mobile` — QR validation, claim accepted only with the right server signature and fingerprint,
  sessions signed so the server's `verifyDevice` accepts them, waiting before confirmation.
- Bundle: `expo export --platform ios` → Hermes bytecode, 16 MB; 5.8 MB with Expo tree shaking (M5 turns it on for
  release builds).
- Run: Expo Go (SDK 58) on an iOS 27 simulator, against `bun apps/server/src/main.ts` in server mode on
  `http://127.0.0.1:4417` (see "How to run" below). The tasks.md this pointed to (T009) was never written, so the
  simulator run is not on record.

### Adapted to code-only sign-in (2026-11-14, branch `feat/mobile-app`)

The server changed under M1 on 2026-11-13 (ca0fefc, 2775960; spec Baseline). What broke and what the phone does now:

| Server change | Effect on the M1 phone | Now |
|---|---|---|
| Codes are `XXXX-XXXX-XXXX` (60 bits), typed by hand | every real code and QR refused (it expected 22 base64url characters) | the person types address + code; the code is checked against the server's alphabet and look-alikes (same `codeKey`) |
| An invite needs the person's name (`400 name_needed`, code unspent) | refused as a generic error | asks "Your name" and claims again; asks up front when `GET /api/server` says `needsOwner` |
| Devices are active at once; no confirm route | showed "Waiting for confirmation" forever-ish (polled every 3 s) | opens the chats at once |
| `device_not_active` only means removed | read as "waiting" | "This phone was removed", then pair again |
| Codes come from invites, admins, `zorel-server pair` or another device; QR only from `POST /api/devices/:id/pair` | started from a QR only | typed first, QR optional (pins the fingerprint) |
| `GET /api/server` is open | not used: a wrong address read as "code used or expired" | checked first: "There's no Zorel server at this address" |

Tests (`bun test apps/mobile`, 4 tests) drive the real `serverRoutes` (guard + `devices.ts` + `team-routes.ts`) on a
temp database through `HttpRouter.toWebHandler`: the owner invite with and without a name, a code that works once,
a session bearer the guard accepts (`GET /api/devices`), a device-made QR pinning the real fingerprint, a QR naming
another key, removal → signed out, a non-Zorel address and no network.

## How to run M1

```sh
bun install
# a server in server mode, on this machine (plain HTTP is accepted only on loopback)
ZOREL_SERVER=1 ZOREL_PUBLIC_URL=http://127.0.0.1:4417 ZOREL_LISTEN=127.0.0.1:4417 ZOREL_HOME=/tmp/zorel-dev \
  bun apps/server/src/main.ts            # says it needs its first owner
# the first owner's code (an invite: the phone asks for a name)
ZOREL_PUBLIC_URL=http://127.0.0.1:4417 ZOREL_HOME=/tmp/zorel-dev bun apps/server/src/entry.ts pair
# the app
cd apps/mobile && bunx expo start --ios  # installs Expo Go for SDK 58 on the simulator
```

In the simulator, type `http://127.0.0.1:4417` and the code. More codes: the desktop app's Settings › Team (invites,
"Connect another computer"). A real phone needs the server on HTTPS (spec 017 recipes).

## M2 — A chat, live

- `src/app/chat/[id].tsx`: `chats.messages` for history; `subscribeChat` (snapshot first, then events) folded into
  state with the same reducer shape the web uses (`apps/web/src/client.ts`); move the pure fold into
  `packages/contracts` only if both apps need the same function (decide when writing it; otherwise copy the 40 lines
  and test them here).
- Composer: `send` (text only in M2; attachments later), `interrupt` for Stop.
- Foreground/background: `AppState` change → close the socket in the background, subscribe again on return (the
  snapshot replaces the state). Session renewal re-creates the RPC layer with the new bearer.
- FR-005: requests refuse cross-origin redirects (`redirect: "error"` on fetch where supported; otherwise compare the
  response URL's origin).
- Lists stay fresh with the `changes` stream (605d03c): on `{list: "chats"}` read the chats again (today a chat made
  elsewhere shows only after pull to refresh).
- A request answered `401 signed_out` mid-session (expired or revoked bearer) drops the cached session and signs a new
  one once; `signed_out` from the session route shows "This phone was removed".
- A session refused with `bad_signature` is most often the phone's clock (±2 min): say so (spec edge case).

### M2 as built (2026-11-15, branch `feat/mobile-app`)

Design source: `Shared/zorel/design/celular-m1-m3-spec.md` (menu on the right, icon-only back, lay words).

| Piece | Where | What it does |
|---|---|---|
| Shared fold and steps summary | `packages/contracts/src/chat-state.ts`, `steps.ts` | moved out of `apps/web` (the web imports them now): `reduceChat`, `summarize`, `interleave`, `savedStep`; tested there |
| Tokens | `src/theme.ts` | the desktop palette, the one type scale (11.5 · 12.5 · 14 · 15 · 17 · 26), faces 44/34/26/20, the spec's measures |
| Logo, faces, glyphs | `src/logo.tsx`, `face.tsx`, `icons.tsx` | the original mark drawn with views (pop on show, half turns while busy); faces as the web's; no icon or SVG library |
| One live link | `src/live.ts`, `link.tsx` | one effect/rpc socket per app; `ConnectionHooks` say live/reconnecting; streams resubscribe after a drop; closed in the background, reopened in front; the session renewed 90 s before it ends by reconnecting |
| Requests | `src/server.ts` | a 401 drops the session and retries once; FR-005 via `sameOriginFetch` (`pairing.ts`, tested) |
| Conectar | `src/app/pair.tsx` | QR (main), invite, code by hand; "Connecting securely…", "All set"; errors at the top with the field outlined; 60 s countdown after `too_many`; `bad_signature` → "the phone's clock is off" (`PairingError` `clock`, tested against the real route) |
| Navigation | `src/nav.tsx` | large title left, menu button right (logo, amber dot and count of chats waiting), floating menu (places this version has, the team with its link state, "Disconnect this phone"); back is a round icon named "Back to {place}"; the native stack keeps the edge swipe and Android's Back |
| Recentes | `src/app/index.tsx` | face (ring/amber dot), title, time, state line, preview with `previewAgentId`, unread dot; waiting → working → newest; skeleton, empty, offline, failed; the box starts a chat with the agent used last (`chats.create` with its own model) |
| Conversation | `src/app/chat/[id].tsx`, `steps.tsx`, `composer.tsx`, `who.tsx` | history + `subscribeChat`; live text with a blue cursor; work folded into one pill; "Message {name}"; "Who answers?" (named first with `@handle`); Stop = `interrupt` with the live turn; "Not sent · Try again" (same `clientId`); "Reconnecting…"; "{name} finished replying" for the screen reader |
| First-time tips | `src/tour.tsx` | menu, then the box; once per phone (`expo-secure-store`) |
| Pure parts | `src/view.ts` (+ `view.test.ts`) | order, preview, who answers, `@handle`, outbox echo, merge, endings, the folded line |

**Invite link** (for the desktop's "send the invite", design spec §8 #18): `zorel://pair?url=<address>&code=<code>`
(optional `&fp=<fingerprint>`), read by `parseInviteLink` with the same checks as a typed code. A universal `https`
link needs associated domains (M5).

**Not in M2, on purpose or for lack of a library already installed** (nothing new was installed):
- no blur behind the menu (`expo-blur`), no gradient over the box (`expo-linear-gradient`), no swipe up to close the
  menu (`react-native-gesture-handler`): the menu and notices are opaque `n6`, which reduced transparency asks anyway;
- the menu lists Recentes and the team only: Início (§5.3), Pending (M3), the browser and Settings aren't built; the
  conversation has no `•••` yet (its items belong to those places);
- replies show as plain text (no Markdown renderer); handoff and memory notes aren't shown;
- a request in the conversation has no Decline/Approve (M3, with biometrics); it says to decide on the computer;
- "All set" shows only the "Ask anything" tip (Pending's and the browser's wait for M3).

**Seen:** `tsc -p apps/mobile`, `bun test apps/mobile`, Biome, and `expo export --platform ios` (Metro bundles 1541
modules to Hermes bytecode). **Not seen:** a simulator or a phone (none from the channel); the screens, VoiceOver and
TalkBack, 130%/200% text and a real reconnect still need a run.

## M3 — Pending

- `approvals` RPC (or `GET` when added) for the list; `subscribeStatus` keeps it fresh.
- Approve/Decline: `expo-local-authentication` (biometrics) then `POST /api/devices/:id/approve` signed
  `"<deviceId>.approve.<approvalId>.<outcome>.<timestamp>.<nonce>"` (spec 014), with the session bearer too (the route
  checks both). "Always allow" stays on the computer. The route and its signed text are unchanged since 2026-11-11
  (checked 2026-11-14); the desktop signs the same text (`apps/native/src/net/link.rs` `approve`).
- Done 2026-11-15: `decideApproval` in `src/pairing.ts` signs and sends it ("done", or "gone" when the card was decided
  elsewhere, expired or isn't the person's to see); `pairing.test.ts` covers it against the real route with a fake
  runtime `decide`, including replay, a decision changed after signing, an old timestamp and a missing session.
- ~~Tabs~~: superseded by the approved navigation (menu on the right, no tab bar; design spec `celular-m1-m3-spec.md`).

### Server data for M3 (branch `feat/mobile-app`, 2026-11-15)

Every field is optional in `packages/contracts`: a card or server from before them still decodes; show `summary` then.

| Field | Where | What it holds | How a screen uses it |
|---|---|---|---|
| `Approval.title` | `events.ts` | `Phrase` = `{ key, params? }`, a key of `packages/i18n` (`approval.titles.*`) | `t(key, params)` after "{agent} wants to" / "A {agente} quer". If `t` returns the key itself (an older catalog), fall back to `summary` |
| `Approval.consequence` | `events.ts` | `Phrase` (`approval.consequences.*`); absent on a question | "If you approve: {consequence}." / "Se você aprovar: {consequence}." |
| `Approval.actionLabel` | `events.ts` | `Phrase` (`approval.actions.*`), only when the verb is clear (a connector's publish/send/delete/pay/create/save, run, trust, start, remove, allow) | the approve button; absent: "Aprovar" |
| `Approval.preview` | `events.ts` | the card's text (the question, for a question) through the server's `redact()`: stored secrets, secretlint's provider keys and tokens, "password is …"; ≤ 2000 characters | the well under the title, shown as is (it is the agent's text: never styled as Zorel's words) |
| `Approval.outcome` + `decidedAt` | `events.ts` | `"expired"` and when, only in `expiredApprovals` | "Expirou às {hora} · nada foi feito" |
| `expiredApprovals` RPC | `ZorelRpc` | the cards that ended unanswered in the last 24 h, filtered by what the person sees | merged under the open ones; `approvals` still lists open cards only |
| `Chat.previewAgentId` | `index.ts` | who wrote `preview`: an agent id, or null for the person | "Ana: …" in Recentes |
| `ServerInfo.name` | `routes.ts` | the team's name once an admin set it (`PATCH /api/team`, 1–60 characters, one line) | "Loja Aurora" before the address when connecting |

The words come from `apps/server/src/approval-words.ts`: only the card's kind and what the runtime marks with `about`
(one of Zorel's own tools, the connector and tool as configured, the SSH host, a task's target agent or a routine's
action). Never from a tool's name: an engine names its own tools (ACP passes the agent's title), so an engine's request
is worded by its kind alone (security review S2). The agent's own text never reaches `title`, `consequence` or
`actionLabel` (a test sends a misleading summary through every case, and a command named like a Zorel tool).
A connector's tool words (`publish post`) come from the connector's tool name, untranslated.

### M3 as built (2026-11-15, branch `feat/mobile-app`)

Scope from `Shared/zorel/paridade-celular-desktop.md` (the phone does what the desktop does) and design spec §11.

| Part | Where | What it does |
|---|---|---|
| Pendências | `src/pending.tsx`, `src/decide.tsx`, `src/app/pending.tsx` | open requests and questions of every chat (`approvals` RPC; the Agent creator's proposals left in its chat), expired ones (`expiredApprovals`), proposed memories (`GET /api/memories`, state `pending`), receipts of this session; read again when a chat's "waiting" changes, on `changes {memories}` and after each decision |
| Decision | `src/decide.tsx`, `src/biometric.ts` | the sheet (iOS pageSheet); Approve asks the phone's lock (`expo-local-authentication`: Face ID, fingerprint or passcode) then sends `decideApproval` signed; Decline confirms; lock failed, no lock, offline and "decided elsewhere" each say so; a toast opens the chat |
| Memories | `src/decide.tsx`, `src/notes.tsx` | Keep · Discard and Undo through `PATCH /api/memories/:id`; 401/403/404 from a phone's session show "Decide on the computer" |
| Menu and count | `src/nav.tsx` | Home · Pendências (amber count) · Recentes; the button counts requests, questions and memories |
| Home | `src/app/index.tsx`, `src/chats.tsx` | where the app opens: greeting, badges (pending, working, ready today from `GET /api/today`), one request, working now, two recent, the box, "Start here" with three ideas; Recentes moved to `/recent` |
| Markdown | `src/markdown.ts`, `src/markdown.tsx` | the web's analyser (mdast + GFM) folded into a small model and drawn on the one scale; links and image chips behind "Open {host}?"; code blocks copy (`expo-clipboard`), scroll and fold at 14 lines |
| Notes | `src/notes.tsx`, `view.ts › noteLine` | handoffs and model switches as one line; what an agent kept with Undo; proposals of the chat at its end |
| The box | `src/composer.tsx`, `src/more.tsx` | @ lists the chat's agents then the others; + offers Photo, File (`expo-image-picker`, `expo-document-picker`), Call a teammate, Use a skill, Summarize, New chat in a project; files upload when picked and go by id |

**Waits on the Back-end:**
- **A question's answer from the phone.** The socket's `decide` refuses a device (FR-014) and the signed route
  `POST /api/devices/:id/approve` takes no answer text. The card shows the question and its options and asks to answer
  on the computer. Proposal: the signed route accepts `reason` (≤ 2000), with its hash in the signed text.
- Whether a phone's session may change memories (Keep, Discard, Undo): the cards already fall back.

**Left for M4 (and later):** the conversation's `•••` (people, go to), attachments from Home's and Recentes' box (a
new chat first) and opening a file (`/api/attachments/:id` needs the bearer), the browser, the work panel and the
terminal (M4), steering a running reply and the queue, the model picker ("Automatic").

**Seen:** typecheck, `bun test apps/mobile`, Biome and `expo export --platform ios`. **Not seen:** a simulator or a
phone: Face ID and the passcode fallback, the pickers, uploads, pageSheet swipe, Markdown speed on a low-end Android,
VoiceOver and TalkBack.

## M4 (parity) — The device's security, the browser, Work, the terminal

The parity plan (`Shared/zorel/paridade-celular-desktop.md`) renumbered the phases: its M4 is this one; push, the
hardware key and the store builds below are its M7.

### M4 as built (2026-11-15, branch `feat/mobile-app`)

`feat/device-capabilities` merged locally (up to `864fca2`, QA's D1–D5 fixed, QA's second look pending): the capability
matrix (`packages/contracts/src/capabilities.ts`), signed requests (`src/signing.ts`), the 1-hour session, the socket
cuts, `kind: "phone"` on claim, the invite QR with `fp` and the safety words.

| Part | Where | What it does |
|---|---|---|
| Signed requests | `src/signed.ts`, `src/server.ts` | every request goes through a signing fetch: inside `signedAction` (after the phone's lock) it signs what the matrix says must be signed; outside one it refuses to send it (`NeedsConfirmation`). A 403 `bad_signature` reads as the clock |
| Decide or control | `src/confirm.tsx` | `ConfirmAct` (spec M4–M6 §0.3): title, "If you confirm: …", an optional preview, "{Verb} with Face ID"; lock, clock, permission and offline errors stay in the sheet |
| Socket cuts | `src/cuts.ts`, `src/link.tsx` | 4401, 4403, 4409 from the browser and terminal sockets; the RPC socket is cut without a code, so a drop after being live asks the server again (renewed session reconnects, removed phone shows as removed) |
| Invite without `fp` | `src/app/pair.tsx`, `src/pairing-words.ts` | QA M2-1: the address large and a confirmation before any contact; after joining, the six safety words, kept only when they match |
| Links | `src/markdown.ts`, `src/markdown.tsx` | QA MD1: only http(s) open; other schemes copy only; the host stops at `\`, drops user info, shows other scripts as punycode |
| Browser | `src/browser.ts`, `src/browser-view.tsx`, `src/app/browser/*` | a place and from the chat's `•••`: watch (live JPEG frames, the agent's cursor and words), Take over (sheet, lock, socket reopened signed, control taken at once), tap / drag / pinch / long press, keyboard with keys and Paste, tabs with thumbnails, Hand back; lease end, background and cuts reopen it unsigned |
| Work | `src/work*.ts(x)`, `src/app/work/[chat].tsx` | What changed (by reply, unified diff, Undo signed, "Ask {agent} to resolve" on a conflict), Files (folders, search, reader, "Ask for a change in this file"), Git (state, commit / push / pull request / new branch signed with previews, drafts by the agent, history) |
| Terminal | `src/term.ts`, `src/app/terminal/[chat].tsx`, `src/prefs.ts` | with the dev tools (a switch in the menu until Ajustes, M6): open or continue a shell signed, a line screen (ANSI colours, line editing, clear), key bar with sticky Ctrl, background and 4401 ask the lock again |

**Waits on the Back-end:** whether the browser can go back or forward and is loading, drag frames, `leaseEndsAt` (the
15 s warning); which chat's agent is in its browser (the place shows the conversations' order); listing branches
(switch branch); a commit's files; a raw file route for images in the reader; Git conflicts in `GitStatus` (today
only git's refusal says so); executed commands as a list.

**Left for M5 and later:** the Work icon in the chat's top, full-screen terminal programs (a real emulator), the
terminal turning to landscape (`expo-screen-orientation`), scripts in the terminal's `•••`, worktrees, opening a file on
the team's computer, "Change for everyone" (`ConfirmChange`) with its first users in M5.

**Seen:** `tsc` (root and `apps/mobile`), `bun test apps/mobile`, `bun run test`, `bun run lint`, `expo export` for iOS
and Android. **Not seen:** a simulator or a phone (Face ID, the browser's frames and gestures, the terminal's keyboard,
VoiceOver and TalkBack).

## M4 — Push

- Relay (a new small service, separate deploy, outside this repo's apps or in `apps/relay`): `POST /register`
  (server key, device id, Expo token, language) and `POST /notify` (server-signed `{deviceId, eventId}`), holding the
  Expo access token with Enhanced Security on; receipts checked after 15 min; `DeviceNotRegistered` deletes the token.
- Server: on an approval opening, `notify` for each active device of that person; on revoke, unregister.
- App: development build (`expo-dev-client`), `expo-notifications`, EAS `projectId`; tapping opens Pending.

## M5 — Hardware key and release

- Expo module `zorel-device-key` (Swift CryptoKit `SecureEnclave.P256.Signing`, Kotlin Android Keystore with
  StrongBox when present; approvals bound to biometrics). A paired phone with a software key re-pairs once (new key,
  same flow), the old key is deleted.
- EAS: `eas.json` (development, preview, production), `runtimeVersion: { policy: "fingerprint" }`, EAS Update for
  JS-only fixes, tree shaking on for production.

## Risks

- **Effect on Hermes**: bundling and type-level checks pass; runtime checked on the simulator for HTTP and RPC (M1).
  Any Hermes gap found later is fixed with a targeted polyfill in `_layout.tsx`, not by dropping Effect.
- **Bundle size** without tree shaking (16 MB) slows a cold start; release builds must use tree shaking (M5).
- **Expo Go for SDK 58** availability in the stores (research.md); simulators and `eas go` work meanwhile.
