# mobile
keywords: mobile, phone, expo, react native, apps/mobile, pairing, browser on phone, take over, lease, work panel, git on phone, sheet, reanimated, secure store, device, face
status: active
updated: 2026-11-17

## current

- Release (2026-11-18, prepared, not run): a tag `mobile-v<app.json version>` runs .github/workflows/mobile.yml. Android: EAS production build (apps/mobile/eas.json, APK), the tag checked (scripts/mobile-release.ts), and the APK plus releases.mobile.json published to R2 under `mobile/` (the R2 secrets and bucket are the desktop's; the address is the variable ZOREL_MOBILE_URL). iOS: EAS production build, TestFlight once `submit.production.ios.ascAppId` is set. Needs the secret EXPO_TOKEN and `eas init` (the project id in app.json). Not run: no secrets set, not committed.
- The phone reads only `@zorel/contracts` types (`@zorel/contracts`, `@zorel/contracts/browser`); no wire type is written by hand (FR-007 in specs/021-mobile-app/spec.md). After a contract change: `bun run schema`, then `bun check -p apps/mobile/tsconfig.json` (Bun's own type checker, not tsc).
- Browser takeover: the phone's lock (ConfirmAct) comes first, then the socket reopens signed. Once the state says `mayControl`, the phone sends `{ t: "take" }` (browser-view.tsx). Handing back, going to the background or a cut reopens it unsigned, so control never outlives the confirmation.
- The countdown is `leaseLeft` (browser.ts) on a 1-second clock that runs only while the phone is in control (`useNow`).
- Reaching the phone (decided 2026-11-18, not built): the desktop server opens an outbound connection to our relay and the phone connects through it, with no env var, no open port and no typed address. Design and the open owner decisions (end-to-end encryption, who runs the relay) in specs/021-mobile-app/relay.md. Until it is built, the phone reaches only a loopback server or server mode with HTTPS.
- The browser's back and forward are off unless the server's `canGoBack` / `canGoForward` say there is a page that way; a spinner shows while `loading` (AddressBar).
- Work › Git: each write is a "decide" action, shown as a sheet with its preview, then the lock. Switching branch picks from `gitBranches`. A commit's files are read-only. `status.conflicts` drives the conflicts card; git's own refusal still shows apart.
- The git action sheets are one table keyed by the action (`sheets` in work-git.tsx: commit, push, PR, new branch). Switching branch and a commit's files have their own components (`SwitchBranchSheet`, `CommitFilesSheet`) that load what they show while mounted; they keep their state out of GitPane. A new action adds a key, not a link in a ternary chain (the owner's rule).
- Text sent to the agent is English (`askAgent(...)`). `t()` is for interface text only (the owner's rule: prompts in English).
- The browser's state type is `Extract<typeof PanelMessage.Type, { t: "state" }>` (browser.ts): derived from the contract, never copied. The picture types come from `@zorel/contracts/files` (`pictureTypeOf`), shared with the server.
- No data cache. Chats and messages live in memory (ChatsProvider); expo-secure-store holds only the pairing, preferences, the tour and the browser-tip flags. Offline storage (expo-sqlite, MMKV) waits for a decision: the phone is online-only today.

- The page's size for the person is the server's `viewport` state: "Ver como celular" in the control's More sheet sends `{t:"viewport"}`; it is only offered in control, and the server puts the computer's size back on release.
- Pictures in Work › Files are fetched by `pictureSource` (URL + bearer in the image's own headers), never as text: the file route answers raster types only, so `isPicture` decides before the text reader.
- The terminal screen lists the chat's commands under the shells (`listRuns`); a live edit step reads "Edit a.ts · line 42" when the engine gave a line (`liveTitle`).

## avoid

- Don't drive control with a still wheel or another stand-in: `take` is the server's verb for it. A wheel only worked because any input starts the lease.
- Don't pass model-facing text through `t()`: the prompts to the agent are English literals (`askAgent(...)` callers in work-git.tsx, work-changes.tsx).
- Don't add a persisted data cache before deciding how the phone behaves offline; it would show stale chats with no rule for them.
- Don't write `serverInfo` expectations without `fingerprint` in pairing.test.ts: the server sends it since 17d94ec.
