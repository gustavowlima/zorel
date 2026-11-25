# mobile
keywords: mobile, phone, zorel menu, tarefas, notificações, canais, tray, channel options, expo, react native, apps/mobile, pairing, browser on phone, take over, lease, work panel, git on phone, sheet, reanimated, secure store, device, face
status: active
updated: 2026-11-25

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
- Navigation (spec 030 D14): no floating menu. The Zorel mark (`MarkButton`, nav.tsx, with the one count) opens the menu page `app/menu.tsx` (Agora / Lugares, a live line per row); a channel's top is icons only: back, mark, options (`ChannelOptionsButton`, amber dot when an approval waits) → `app/channel/[id].tsx`. Both pages use `CollapsingPage` (large mark folds into a pinned bar on scroll). "Recentes" is "Canais" (route stays `/recent`); Pendências is Notificações (route stays `/pending`).
- The one count (`useWaitingCount`, tasks-live.tsx) = my open approvals + questions + tasks in Sua vez; memories to review are listed in Notificações but not counted. Tasks live in `TasksProvider`/`useTasks` (tasks-live.tsx, inside PendingProvider): open + closed (`listOpenTasks`/`listClosedTasks`), reload on ListChanged "tasks", `conclude` sends PATCH closed "done". Day filters are pure in tasks.ts (`closedSince`, `doneInDays`); the one `startOfDay`/`addDays`/`formatDay` (cached Intl formatter) live in agenda.ts.
- Task live state is derived in tasks.ts (`taskState`, priority needsYou > blocked > yourTurn > working > waitingAgent > queued), never stored. `YourTurnRow` (decide.tsx) is the shared Revisar · Concluir row.
- In a channel, open approvals are the stacked tray over the composer (`Tray` in chat/[id].tsx, "1 of N" + arrows via WaitCard `nav`), not timeline items.
- Shared channels on the phone (T034): `useLink().team` = `{ name, me, people }`; LinkProvider loads GET /api/team through the typed `TeamApi` (contracts routes.ts) on the same session/401-retry path (`withSession` in server.ts), next to the agents, again on ListChanged "teams". On a local server `me` is undefined and `people` empty: nothing is filtered or named. `mayDecide` (view.ts): requester, or a routine's approval to channel owners; the rest is the "Aguardando {names}" line, not the tray. Authors show on other people's messages in a shared channel. Novo canal (new-channel.tsx, "+" on Canais): the title is a PATCH after POST /api/chats (NewChat has no title). Tarefas › Hoje lists /api/suggestions; Iniciar uses the agent used last, Ocultar hides.

- Approvals count only what waits on me (2026-11-25): `useWhoDecides(approvals, chats)` (pending.tsx, over `splitMine`/`mayDecide` and `team.me`) is the one split, used by PendingProvider and the conversation's tray; `approvals` and the one count are mine, `others` shows in Notificações only as the muted "Aguardando {names}" line. Local server: all mine.
- `Sheet` takes an optional `leading` text action (header left, title centered): Novo canal uses it for "Cancelar" (Doop kSLXzEKJdz).
- Push: `registerPush` runs at every start when paired (effect in link.tsx keyed on `device?.deviceId`) and listens to `addPushTokenListener`; a token is POSTed only when it differs from the last one sent for that device id (device-store `sameSentPush`/`savePushSent`). Preconditions are the pure `pushBlocker(d, projectId)` (relay.ts, tested).
- Screen reads go through `useLoad(fn, deps, { focus })` (use-load.ts): runs once a device is there, keeps the last data, failures `report` + log + `failed`. `useRoutines()` is the one routines read (menu, Tarefas › Agendados).
- server.ts: every export has an annotated return type; `createChat(d, { agent, projectId?, people? })`; suggestions use `api.suggestions.*`.
- Waiting items in Notificações come from the pure `waitingItems()` (view.ts) and draw through the `WAITING` kind→component map (app/pending.tsx). Agent names: `agentName(agents, id)` (view.ts) everywhere. Links open through `openLink` (open-link.ts). The tray's place is `TrayNav = { at, of, go }` (decide.tsx).

## avoid

- Don't drive control with a still wheel or another stand-in: `take` is the server's verb for it. A wheel only worked because any input starts the lease.
- Don't pass model-facing text through `t()`: the prompts to the agent are English literals (`askAgent(...)` callers in work-git.tsx, work-changes.tsx).
- Don't add a persisted data cache before deciding how the phone behaves offline; it would show stale chats with no rule for them.
- Don't write `serverInfo` expectations without `fingerprint` in pairing.test.ts: the server sends it since 17d94ec.

## suggestions step after pairing (spec 030, 2026-11-25)
- `app/pair.tsx` step "suggest" follows "All set" (its button now opens it instead of Home). "Ativar sugestões" / "Agora não" call `setSuggestionsSetting(device, bool)` (PUT /api/suggestions/setting), log a failure, then open Home. Back returns to "All set". Strings: i18n `suggest.*` (shared with desktop) and `mobile.connect.suggestFirst`.

## agenda and push (spec 031 T120, spec 030 T070, 2026-11-25)
- Agenda: menu row "Agenda" -> `app/agenda.tsx` (week strip Mon-Sun, today split A seguir / Mais tarde / Mais cedo by `splitDay` in agenda.ts; other days one list) from `getAgenda` (GET /api/agenda for the week). Entrar = `openLink` (open-link.ts). No account shows a connect hint; routines list muted, not pressable. A meeting opens `app/agenda/[id].tsx` (back) with the item the list remembered (`rememberItem`/`openedItem`, agenda.ts, module-level by id); after a restart it shows "not found". Strings `mobile.agenda.*`.
- Push: `registerPush` (push.ts) runs from `signIn` after pairing: permission, Expo token (projectId from `extra.eas.projectId`), POST /relay/push-token through `relayCall`. Relay devices only; no project id or no permission = log and skip. `expo-notifications` is in app.json plugins: a native rebuild is required. It loads by `require` so an older dev client still pairs.
