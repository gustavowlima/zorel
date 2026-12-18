# Research: the Zorel phone app (Expo)

2026-11-11. What the current Expo platform offers for spec 021 (first numbered 018), checked against the npm registry and Expo's own
docs on this date. Rule for versions: only releases at least two weeks old (published on or before 2026-10-28).
Builds on `docs/research/server-mobile.md` (the user's decisions of 2026-11-10) and spec 014 M4 (device pairing,
already on the server).

## Versions (npm registry, 2026-11-11)

| Package | `latest` tag | Chosen | Published | Why this one |
|---|---|---|---|---|
| `expo` | 58.0.24 (today) | **58.0.20** | 2026-10-27 | SDK 58 is current (`latest`); 58.0.22+ are under two weeks old |
| `react-native` | 0.88.1 | **0.88.1** | 2026-10-27 | SDK 58's `bundledNativeModules.json` says 0.88.0; 0.88.1 is its patch |
| `react` | 19.3.1 | **19.3.1** (`^19.3.0`) | 2026-10-14 | SDK 58 says 19.3.0; the web app already resolves 19.3.1, so one copy is shared. RN 0.88's renderer has no exact-version check (`ReactFabric-prod.js` only reports `19.3.0`) |
| `expo-router` | 58.0.31 | **58.0.28** | 2026-10-28 | SDK 58 range `~58.0.27` |
| `expo-secure-store` | 58.0.3 | **58.0.2** | 2026-10-01 | SDK 58 range |
| `expo-camera` | 58.0.14 | **58.0.14** | 2026-10-28 | QR scanning (`CameraView` + `barcodeScannerSettings`) |
| `expo-crypto` | 58.0.8 | **58.0.7** | 2026-10-16 | Random bytes (Hermes has no `crypto.getRandomValues`) |
| `react-native-screens` / `safe-area-context` | — | 4.30.1 / 5.10.1 | 10-28 / 09-29 | Expo Router peers, SDK 58 ranges |
| `@noble/curves` + `@noble/hashes` | 2.4.0 | **2.4.0** | 2026-08-27 | P-256 ECDSA and SHA-256 in pure JS (audited, MIT) |
| `expo-notifications` | 58.1.9 | 58.1.7 (M4) | 2026-10-28 | Not installed in M1 |
| `react-native-passkeys` | 0.4.2 | not used | 2026-08-05 | See passkeys below |
| `eas-cli` | 27.7.2 | — | — | Build/submit/update, used from M5 |

Sources: `npm view <pkg> dist-tags time`; `expo@58.0.20/bundledNativeModules.json` (the SDK's own version table).

## Expo SDK 58

- Released 2026-10-15 with React Native 0.88 (from 0.86; includes 0.87). Targets the iOS 27 SDK and the scene-based
  life cycle. Node 22.13+/24.3+/26+ for the tooling. — expo.dev/changelog/sdk-58
- **New Architecture** is the only architecture since SDK 55 (RN 0.82 was the first RN release that runs only on it);
  `newArchEnabled: false` has no effect. — docs.expo.dev/guides/new-architecture
- **Expo Router** (SDK 58): data loaders, native tabs, toolbars and the standard navigation integration are now
  stable; screen error boundaries; `withLayoutContext` deprecated for `integrateWithRouter`. Routes may live in
  `src/app` (the CLI says "Using src/app as the root directory"). `headerLargeTitleEnabled` is the SDK 56+ option.
  Import navigation pieces from `expo-router` (or `expo-router/react-navigation`), never `@react-navigation/*`.
- **@expo/ui** (SwiftUI on iOS, Jetpack Compose on Android): the universal layer runs in Expo Go since SDK 56; SDK 58
  adds `NavigationStack`, `Toolbar`, `NavigationSplitView`, and `List`/`LazyColumn` now virtualize rows. Breaking:
  top-aligned `<Host>` on iOS. Not used in M1 (plain React Native views are enough for a list and a form); a candidate
  for the approval sheet and settings later. — expo.dev/changelog/sdk-58
- **expo-notifications** (58): foreground notifications now **show by default** unless the handler says otherwise;
  iOS `threadIdentifier` grouping; Android `alarmClock`. — expo.dev/changelog/sdk-58
- **expo-secure-store** (58): adds `requireConfirmation` on Android for authenticated reads/writes.
- **Networking**: no app-level WebSocket changes; RN DevTools can inspect WebSockets; `URL`/`URLSearchParams`
  rewritten (Expo ships `whatwg-url-minimum`). — expo.dev/changelog/sdk-58
- **Expo Go for SDK 58**: the changelog (2026-10-15) said store builds would follow "within a few weeks"; until then
  the Expo CLI installs it on iOS simulators and Android emulators, and `eas go` serves iOS devices. Verified here:
  `expo start --ios` fetched Expo Go for SDK 58 onto an iOS 27 simulator.

## Effect 4 on Hermes (the blocking question)

Checked by running, not only reading:

1. `expo export --platform ios` bundles the app (Expo Router + `effect` 4.1.2 + `@zorel/contracts` + `@zorel/i18n`) and
   compiles it to Hermes bytecode with no error (1524 modules).
2. Static scan of `effect/dist` for globals Hermes may lack: `Symbol.asyncDispose` is used only as a computed key or
   behind `hasProperty` (harmless when undefined); `AbortSignal.any` only on fetch upload progress (not used);
   `FinalizationRegistry`/`WeakRef` are feature-checked (`Atom.family`, `HttpClient`).
3. On the simulator (Expo Go, Hermes): the app reaches a real server in server mode, lists chats through
   `HttpApiClient` and holds `subscribeStatus` open through `effect/rpc` over `Socket.layerWebSocket` — see
   plan.md › "M1 as built" for the run and its log lines.

What is needed beyond the web client:

- **Headers on the WebSocket handshake.** Effect's `layerWebSocketConstructorGlobal` throws on header options
  (browsers can't send them). React Native's `WebSocket(url, protocols, { headers })` can, so the app provides its own
  `Socket.WebSocketConstructor` (8 lines) and passes the device's bearer there. The server already accepts a bearer on
  `/rpc` (spec 014: `Actor.device`).
- **Random bytes**: Hermes has no WebCrypto; `expo-crypto`'s `getRandomBytes` seeds the key and nonces.
- **ECDSA P-256**: Hermes has no `crypto.subtle`, and `expo-crypto` 58 has only digests, random values and AES (its
  `build/` exports no sign/verify). `@noble/curves` signs in the format WebCrypto verifies (raw r||s) — tested against
  the server's own `verifyDevice` and `serverIdentity` (apps/mobile/src/pairing.test.ts).
- **Bundle size**: Metro doesn't tree-shake by default and `effect`'s barrels pull the whole library: the production
  Hermes bundle is 16 MB. With Expo's tree shaking (`EXPO_UNSTABLE_METRO_OPTIMIZE_GRAPH=1
  EXPO_UNSTABLE_TREE_SHAKING=1`, production only) the same app is **5.8 MB**. Measured with `expo export`.

## Bun workspace

The repo uses bun's isolated linker (`node_modules/.bun`). Expo SDK 58 resolves it with no Metro config ("Expo
Autolinking module resolution enabled"). bun makes two peer-variants of `expo@58.0.20` (a cycle with `@expo/cli`),
but the bundle contains one (checked in the source map). `react` resolves to the same `react@19.3.1` folder for web
and mobile.

## Device key

| Option | Hardware-backed | Runs in Expo Go | Maturity | Verdict |
|---|---|---|---|---|
| `@noble/curves` key in `expo-secure-store` (Keychain / Keystore-encrypted, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`) | No (encrypted at rest by the OS, not extractable from backups) | Yes | High (audited, widely used) | **M1** |
| A small Expo module of ours: CryptoKit `SecureEnclave.P256` + Android Keystore (StrongBox when present), biometric-bound for approvals | Yes | No (development build) | Ours; ~150 lines each side (Expo Modules API) | **M5** |
| Community packages (`expo-secure-signing` 0.3 "beta, not for production", `expo-hardware-key` 0.1, `@animo-id/expo-secure-environment` alpha) | Yes | No | Low | Not used |

Apple: the Secure Enclave holds only P-256 keys (developer.apple.com/documentation/cryptokit/secureenclave/p256), so
the server's P-256 choice (spec 014) stays.

## Passkeys

`react-native-passkeys` 0.4.2 (MIT) uses the OS passkey APIs, which require the app's associated domains
(`webcredentials:<domain>` + an AASA file on iOS; `assetlinks.json` with `get_login_creds` on Android) compiled into
the store build — impossible for each person's own server domain. This confirms the 2026-11-10 decision: the passkey
ceremony runs in the system browser (`expo-web-browser` `openAuthSessionAsync`, ASWebAuthenticationSession / Custom
Tabs) against the server's origin, exchanged for a device session with PKCE (RFC 8252). Not needed for pairing: a
pairing code comes from a person already signed in on another screen. — github.com/peterferguson/react-native-passkeys

## Push

- Without "Enhanced Security for Push Notifications", anyone holding an Expo push token can send to it; with it,
  every send needs the project's access token (error `UNAUTHORIZED` otherwise). Payload ≤ 4 KiB. iOS high priority
  by default; Android normal priority doesn't wake a sleeping device — use high for approvals. Check receipts ~15 min
  after sending; `DeviceNotRegistered` means stop sending to that token. — docs.expo.dev/push-notifications/sending-notifications
- Remote push needs a development build (unavailable in Expo Go on Android since SDK 53); `getExpoPushTokenAsync`
  needs the EAS `projectId`. Data-only/background delivery is not guaranteed by the OS. —
  docs.expo.dev/versions/latest/sdk/notifications
- Fit with the user's decision (a relay of ours, no content): the relay keeps the access token; each Zorel server
  registers with its own key and sends `{ deviceId, eventId }`; the relay sends a fixed, content-free notification
  ("Something in Zorel needs you", in the person's language chosen at registration) with `data: { server, eventId }`;
  the app opens, signs in with its device key and fetches the approval itself.

## Background

A suspended iOS app loses its WebSocket; there is no persistent background socket for this kind of app.
`expo-background-task` runs at the OS's discretion (minutes to hours). So: live streams only in the foreground,
reconnect + snapshot on return (the server already sends a snapshot first), and push for anything that needs the
person while the app is closed.

## EAS

- Development builds (`expo-dev-client`) are required from the first native-only piece (push, the hardware key).
- EAS Update ships JS-only changes to installed builds; `runtimeVersion: { policy: "fingerprint" }` keeps an update
  from reaching a build with different native code. Store builds via `eas build` + `eas submit`. Not used in M1–M3.
