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
  src/app/index.tsx        chats list + live state; waiting-for-confirmation; unpair
  src/app/pair.tsx         QR scan or pasted text, phone name, claim
  src/pairing.ts           the protocol: QR validation, key, claim with the server-signature check, signed sessions
  src/pairing.test.ts      against the server's serverIdentity/verifyDevice (apps/server/src/devices.ts)
  src/server.ts            session cache, HttpApiClient (bearer), effect/rpc over RN WebSocket (bearer on handshake)
  src/device-store.ts      expo-secure-store
  src/ui.tsx               solid main button, centered message
```

## M1 as built (2026-11-11)

- Typecheck: `tsc -p apps/mobile` clean (`lib: ES2023 + DOM` because `packages/i18n` reads `localStorage`/`navigator`
  through `globalThis`).
- Tests: `bun test apps/mobile` — QR validation, claim accepted only with the right server signature and fingerprint,
  sessions signed so the server's `verifyDevice` accepts them, waiting before confirmation.
- Bundle: `expo export --platform ios` → Hermes bytecode, 16 MB; 5.8 MB with Expo tree shaking (M5 turns it on for
  release builds).
- Run: Expo Go (SDK 58) on an iOS 27 simulator, against `bun apps/server/src/main.ts` in server mode on
  `http://127.0.0.1:4417` (see "How to run" below). Result recorded in tasks.md T009.

## How to run M1

```sh
bun install
# a server in server mode, on this machine (plain HTTP is accepted only on loopback)
ZOREL_SERVER=1 ZOREL_PUBLIC_URL=http://127.0.0.1:4417 ZOREL_LISTEN=127.0.0.1:4417 ZOREL_HOME=/tmp/zorel-dev \
  bun apps/server/src/main.ts            # prints the one-time setup link: create the owner
# the app
cd apps/mobile && bunx expo start --ios  # installs Expo Go for SDK 58 on the simulator
```

In the web app: Settings › Team › Phones › Pair a phone. The simulator has no camera: take the pairing text from
`POST /api/devices/pair` (the `qr` field) and paste it (until the web offers "Copy pairing text", spec decision 4).
Then Confirm the phone in the web. A real phone needs the server on HTTPS (spec 017 recipes).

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

## M3 — Pending

- `approvals` RPC (or `GET` when added) for the list; `subscribeStatus` keeps it fresh.
- Approve/Decline: `expo-local-authentication` (biometrics) then `POST /api/devices/:id/approve` signed
  `"<deviceId>.approve.<approvalId>.<outcome>.<timestamp>.<nonce>"` (spec 014). "Always allow" stays on the computer.
- Tabs: Chats and Pending (`NativeTabs`, stable in SDK 58).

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
